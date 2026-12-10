import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Droplets,
  Flame,
  Map as MapIcon,
  RefreshCw,
  Trees,
} from 'lucide-react';
import type {
  EventFamily,
  EventPriority,
  EventState,
  InboxEvent,
} from '../../types/events';
import { fetchEvents, getLastCachedEvents } from '../../services/eventsService';
import { ApiError } from '../../services/apiClient';
import { useAuth } from '../../contexts/AuthContext';
import { useFieldI18n } from '../../i18n/useFieldI18n';
import { PageHeader } from '../../components/ui/PageHeader';
import { StatusDot, StatusTone } from '../../components/ui/StatusDot';
import { SkeletonCard, SkeletonTable } from '../../components/ui/Skeleton';
import { EventDetailDrawer } from '../../components/inbox/EventDetailDrawer';
import { DataSourcesPanel } from '../../components/inbox/DataSourcesPanel';
import { EventProvenanceChips } from '../../components/inbox/EventProvenanceChips';
import { RESERVES } from '../../utils/mlFormatting';
import { getTopStressDriver } from '../../utils/stressFormatting';
import type { StressComponents } from '../../types/events';

const InboxMap = lazy(() =>
  import('../../components/inbox/InboxMap').then((m) => ({ default: m.InboxMap }))
);

const PAGE_SIZE = 20;

const STATE_TONE: Record<EventState, StatusTone> = {
  NEW: 'fire',
  ASSIGNED: 'warning',
  VERIFYING: 'water',
  RESOLVED: 'forest',
  FALSE_ALARM: 'neutral',
  MERGED: 'neutral',
  EXPIRED: 'neutral',
};

const PRIORITY_STYLE: Record<EventPriority, { bg: string; color: string; border: string }> = {
  P1: { bg: 'var(--rose-tint)', color: 'var(--rose-danger)', border: 'var(--rose-danger)' },
  P2: { bg: 'var(--amber-tint)', color: 'var(--amber-warning)', border: 'var(--amber-warning)' },
  P3: { bg: 'var(--cyan-tint)', color: 'var(--cyan-ai)', border: 'var(--cyan-ai)' },
  P4: { bg: 'var(--bg-subtle)', color: 'var(--text-muted)', border: 'var(--border-glass)' },
};

function formatObservedAt(iso: string): string {
  const datePart = iso.slice(0, 10);
  const parsed = new Date(`${datePart}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(parsed);
}

function useIsMobileViewport(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 960 : false
  );

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 960);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return isMobile;
}

interface InboxPageProps {
  initialEventId?: string | null;
}

export const InboxPage: React.FC<InboxPageProps> = ({ initialEventId = null }) => {
  const { user } = useAuth();
  const { t } = useFieldI18n();
  const isMobile = useIsMobileViewport();
  const hideReserveFilter = Boolean(user?.reserve);

  const [family, setFamily] = useState<EventFamily | ''>('');
  const [stateFilter, setStateFilter] = useState<EventState | 'open' | ''>('open');
  const [priority, setPriority] = useState<EventPriority | ''>('');
  const [reserve, setReserve] = useState<string>('');
  const [since, setSince] = useState<string>('');
  const [offset, setOffset] = useState<number>(0);

  const [events, setEvents] = useState<InboxEvent[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(initialEventId);
  const [mobileShowMap, setMobileShowMap] = useState<boolean>(false);
  const [refreshSeq, setRefreshSeq] = useState<number>(0);
  const [offlineUpdatedAt, setOfflineUpdatedAt] = useState<string | null>(null);
  const [isSampleData, setIsSampleData] = useState<boolean>(false);

  useEffect(() => {
    if (initialEventId) {
      setSelectedEventId(initialEventId);
    }
  }, [initialEventId]);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchEvents({
        family,
        state: stateFilter,
        priority,
        reserve: hideReserveFilter ? undefined : reserve,
        since,
        limit: PAGE_SIZE,
        offset,
      });
      setEvents(res.items);
      setTotal(res.total);
      setIsSampleData(Boolean(res.isSampleData));
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const cached = await getLastCachedEvents();
        setOfflineUpdatedAt(cached?.savedAt ?? new Date().toISOString());
      } else {
        setOfflineUpdatedAt(null);
      }
    } catch (err) {
      setIsSampleData(false);
      setOfflineUpdatedAt(null);
      const msg =
        err instanceof ApiError
          ? err.detail
          : err instanceof Error
          ? err.message
          : 'Unable to load inbox events.';
      setError(msg);
      setEvents([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [family, stateFilter, priority, reserve, hideReserveFilter, since, offset]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents, refreshSeq]);

  const handleFilterChange = (setter: (v: never) => void, value: never) => {
    setter(value);
    setOffset(0);
  };

  const rangeStart = total === 0 ? 0 : offset + 1;
  const rangeEnd = Math.min(offset + events.length, total);
  const canPrev = offset > 0;
  const canNext = offset + PAGE_SIZE < total;

  const showMapPanel = !isMobile || mobileShowMap;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <PageHeader
        title="Inbox"
        subtitle="Prioritized fire and water events routed by reserve, confidence, and field status."
        actions={
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {isMobile && (
              <button
                type="button"
                className="vd-btn vd-btn-secondary"
                onClick={() => setMobileShowMap((v) => !v)}
              >
                <MapIcon size={16} strokeWidth={1.75} />
                {mobileShowMap ? 'Hide map' : 'Show map'}
              </button>
            )}
            <button
              type="button"
              className="vd-btn vd-btn-secondary"
              onClick={() => setRefreshSeq((n) => n + 1)}
              disabled={loading}
            >
              <RefreshCw size={16} strokeWidth={1.75} />
              Refresh
            </button>
          </div>
        }
      />

      {/* Filter Bar */}
      <section
        aria-label="Inbox filters"
        style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--border-glass)',
          borderRadius: 'var(--radius-md)',
          padding: '12px 14px',
          display: 'flex',
          flexWrap: 'wrap',
          gap: '10px',
          alignItems: 'center',
        }}
      >
        <select
          aria-label="Filter by family"
          value={family}
          onChange={(e) => handleFilterChange(setFamily as (v: never) => void, e.target.value as never)}
          className="vd-input"
          style={{ width: '130px', height: '36px' }}
        >
          <option value="">All families</option>
          <option value="FIRE">Fire</option>
          <option value="WATER">Water</option>
          <option value="FOREST">Clearing</option>
        </select>

        <select
          aria-label="Filter by state"
          value={stateFilter}
          onChange={(e) =>
            handleFilterChange(setStateFilter as (v: never) => void, e.target.value as never)
          }
          className="vd-input"
          style={{ width: '140px', height: '36px' }}
        >
          <option value="open">Open</option>
          <option value="">All states</option>
          <option value="NEW">New</option>
          <option value="ASSIGNED">Assigned</option>
          <option value="VERIFYING">Verifying</option>
          <option value="RESOLVED">Resolved</option>
          <option value="FALSE_ALARM">False alarm</option>
          <option value="MERGED">Merged</option>
          <option value="EXPIRED">Expired</option>
        </select>

        <select
          aria-label="Filter by priority"
          value={priority}
          onChange={(e) =>
            handleFilterChange(setPriority as (v: never) => void, e.target.value as never)
          }
          className="vd-input"
          style={{ width: '130px', height: '36px' }}
        >
          <option value="">All priorities</option>
          <option value="P1">P1 (Critical)</option>
          <option value="P2">P2 (High)</option>
          <option value="P3">P3 (Medium)</option>
          <option value="P4">P4 (Low)</option>
        </select>

        {!hideReserveFilter && (
          <select
            aria-label="Filter by reserve"
            value={reserve}
            onChange={(e) =>
              handleFilterChange(setReserve as (v: never) => void, e.target.value as never)
            }
            className="vd-input"
            style={{ width: '170px', height: '36px' }}
          >
            <option value="">All reserves</option>
            {RESERVES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        )}

        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '0.8rem',
            color: 'var(--text-muted)',
          }}
        >
          <span>Since</span>
          <input
            type="date"
            aria-label="Filter since date"
            value={since}
            onChange={(e) =>
              handleFilterChange(setSince as (v: never) => void, e.target.value as never)
            }
            className="vd-input"
            style={{ width: '145px', height: '36px' }}
          />
        </label>

        {(family || stateFilter !== 'open' || priority || reserve || since) && (
          <button
            type="button"
            className="vd-btn vd-btn-secondary"
            style={{ height: '36px' }}
            onClick={() => {
              setFamily('');
              setStateFilter('open');
              setPriority('');
              setReserve('');
              setSince('');
              setOffset(0);
            }}
          >
            Clear filters
          </button>
        )}

        <div
          style={{
            marginLeft: 'auto',
            fontSize: '0.8rem',
            color: 'var(--text-muted)',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {total} {total === 1 ? 'event' : 'events'}
        </div>
      </section>

      {isSampleData && (
        <div
          role="status"
          style={{
            padding: '6px 12px',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--amber-warning)',
            background: 'var(--amber-tint)',
            color: 'var(--amber-warning)',
            fontSize: '0.8rem',
            fontWeight: 700,
          }}
        >
          Sample data
        </div>
      )}

      {offlineUpdatedAt && (
        <div
          role="status"
          style={{
            padding: '8px 12px',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--amber-warning)',
            background: 'var(--amber-tint)',
            color: 'var(--amber-warning)',
            fontSize: '0.82rem',
            fontWeight: 600,
          }}
        >
          {t('offlineLastUpdated')}{' '}
          {new Date(offlineUpdatedAt).toLocaleTimeString('en-IN', {
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          })}
        </div>
      )}

      {error && (
        <div
          role="alert"
          style={{
            padding: '12px 14px',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--rose-danger)',
            background: 'var(--rose-tint)',
            color: 'var(--rose-danger)',
            fontSize: '0.85rem',
          }}
        >
          {error}
        </div>
      )}

      {/* Split view: List (left) + Map (right on desktop, toggleable on mobile) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: isMobile ? '1fr' : 'minmax(0, 1.15fr) minmax(0, 0.85fr)',
          gap: '16px',
          alignItems: 'start',
        }}
      >
        {/* Event List */}
        <section
          aria-label="Event list"
          style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-glass)',
            borderRadius: 'var(--radius-md)',
            overflow: 'hidden',
          }}
        >
          {loading ? (
            <div style={{ padding: '16px' }}>
              <SkeletonTable rows={6} />
            </div>
          ) : events.length === 0 ? (
            <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)' }}>
              <p style={{ margin: '0 0 8px', fontSize: '0.9rem' }}>
                No events match the current filters.
              </p>
              <p style={{ margin: 0, fontSize: '0.8rem' }}>
                Adjust filters or refresh to check for new satellite or water alerts.
              </p>
            </div>
          ) : (
            <ul
              style={{
                listStyle: 'none',
                margin: 0,
                padding: 0,
              }}
            >
              {events.map((ev) => {
                const isSelected = ev.id === selectedEventId;
                return (
                  <li
                    key={ev.id}
                    style={{
                      borderBottom: '1px solid var(--border-glass)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedEventId((prev) => (prev === ev.id ? null : ev.id))
                      }
                      aria-pressed={isSelected}
                      style={{
                        width: '100%',
                        textAlign: 'left',
                        background: isSelected ? 'var(--emerald-tint)' : 'transparent',
                        border: 'none',
                        borderLeft: isSelected
                          ? '3px solid var(--emerald-primary)'
                          : '3px solid transparent',
                        padding: '12px 14px',
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                        transition: 'var(--transition-fast)',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                          flexWrap: 'wrap',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            minWidth: 0,
                            flex: 1,
                          }}
                        >
                          <span
                            style={{
                              padding: '2px 6px',
                              borderRadius: '4px',
                              fontSize: '0.7rem',
                              fontWeight: 700,
                              fontFamily: 'var(--font-mono)',
                              background: PRIORITY_STYLE[ev.priority].bg,
                              color: PRIORITY_STYLE[ev.priority].color,
                              border: `1px solid ${PRIORITY_STYLE[ev.priority].border}`,
                              flexShrink: 0,
                            }}
                          >
                            {ev.priority}
                          </span>
                          <span
                            aria-label={
                              ev.family === 'FIRE'
                                ? 'Fire event'
                                : ev.family === 'FOREST'
                                ? 'Clearing alert'
                                : 'Water event'
                            }
                            style={{
                              color:
                                ev.family === 'FIRE'
                                  ? 'var(--fire-dot)'
                                  : ev.family === 'FOREST'
                                  ? '#7C3AED'
                                  : 'var(--water-dot)',
                              display: 'inline-flex',
                              flexShrink: 0,
                            }}
                          >
                            {ev.family === 'FIRE' ? (
                              <Flame size={16} strokeWidth={1.75} />
                            ) : ev.family === 'FOREST' ? (
                              <Trees size={16} strokeWidth={1.75} />
                            ) : (
                              <Droplets size={16} strokeWidth={1.75} />
                            )}
                          </span>
                          <span
                            style={{
                              fontSize: '0.88rem',
                              fontWeight: 600,
                              color: 'var(--text-main)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {ev.title}
                          </span>
                        </div>

                        <StatusDot label={ev.state} tone={STATE_TONE[ev.state]} />
                      </div>

                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: '10px',
                          fontSize: '0.76rem',
                          color: 'var(--text-muted)',
                        }}
                      >
                        <span>{ev.reserve}</span>
                        {ev.family === 'FOREST' && (
                          <>
                            {typeof ev.details?.areaHa === 'number' && (
                              <>
                                <span>·</span>
                                <span className="vd-mono">{ev.details.areaHa} ha</span>
                              </>
                            )}
                            {ev.details?.gladAgrees === true && (
                              <span
                                style={{
                                  fontSize: '0.7rem',
                                  fontWeight: 600,
                                  padding: '1px 6px',
                                  borderRadius: '4px',
                                  background: 'var(--emerald-tint)',
                                  color: 'var(--emerald-primary)',
                                }}
                              >
                                Landsat GLAD agrees
                              </span>
                            )}
                            {(ev.label == null || ev.label === 'unverified') && (
                              <span
                                style={{
                                  fontSize: '0.7rem',
                                  fontWeight: 600,
                                  padding: '1px 6px',
                                  borderRadius: '4px',
                                  background: 'var(--bg-subtle)',
                                  color: 'var(--text-muted)',
                                }}
                              >
                                Unverified
                              </span>
                            )}
                            {ev.priorityReason && (
                              <>
                                <span>·</span>
                                <span>{ev.priorityReason}</span>
                              </>
                            )}
                          </>
                        )}
                        {ev.type === 'dry_season_stress' && (
                          <>
                            <span>·</span>
                            <span className="vd-mono">
                              {typeof ev.details?.cellId === 'string'
                                ? ev.details.cellId
                                : ev.cellId ?? ev.id}
                            </span>
                            <span>·</span>
                            <span>
                              {getTopStressDriver(
                                ev.details?.components as Partial<StressComponents> | undefined
                              )}
                            </span>
                          </>
                        )}
                        <span>·</span>
                        <span>{formatObservedAt(ev.observedAt)}</span>
                        <span>·</span>
                        <span>{ev.assigneeName ? ev.assigneeName : 'Unassigned'}</span>
                        {ev.mergedCount > 0 && (
                          <span
                            style={{
                              fontFamily: 'var(--font-mono)',
                              fontSize: '0.72rem',
                              padding: '1px 6px',
                              borderRadius: '4px',
                              background: 'var(--bg-subtle)',
                              color: 'var(--text-main)',
                            }}
                          >
                            +{ev.mergedCount} merged
                          </span>
                        )}
                        <EventProvenanceChips
                          sourceId={ev.sourceId}
                          modelVersion={ev.modelVersion}
                          confidence={ev.confidence}
                          confidenceLow={ev.confidenceLow}
                          confidenceHigh={ev.confidenceHigh}
                          scored={ev.family === 'FIRE' ? ev.details?.scored : undefined}
                        />
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {/* Pagination Footer */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '10px 14px',
              borderTop: '1px solid var(--border-glass)',
              background: 'var(--bg-surface)',
              fontSize: '0.78rem',
              color: 'var(--text-muted)',
            }}
          >
            <span style={{ fontVariantNumeric: 'tabular-nums' }}>
              Showing {rangeStart}–{rangeEnd} of {total}
            </span>
            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                type="button"
                className="vd-btn vd-btn-secondary"
                style={{ height: '30px', padding: '0 10px' }}
                disabled={!canPrev || loading}
                onClick={() => setOffset((o) => Math.max(0, o - PAGE_SIZE))}
              >
                <ChevronLeft size={14} strokeWidth={1.75} />
                Prev
              </button>
              <button
                type="button"
                className="vd-btn vd-btn-secondary"
                style={{ height: '30px', padding: '0 10px' }}
                disabled={!canNext || loading}
                onClick={() => setOffset((o) => o + PAGE_SIZE)}
              >
                Next
                <ChevronRight size={14} strokeWidth={1.75} />
              </button>
            </div>
          </div>
        </section>

        {/* Right column: Map (and Detail Drawer below it when selected) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
          {showMapPanel && (
            <Suspense fallback={<SkeletonCard />}>
              <InboxMap
                events={events}
                selectedEventId={selectedEventId}
                onSelectEvent={(id) => setSelectedEventId(id)}
                height={isMobile ? '340px' : '420px'}
              />
            </Suspense>
          )}

          {selectedEventId && (
            <EventDetailDrawer
              eventId={selectedEventId}
              onClose={() => setSelectedEventId(null)}
              onEventUpdated={() => setRefreshSeq((n) => n + 1)}
            />
          )}
        </div>
      </div>

      {/* Data Sources Panel */}
      <DataSourcesPanel refreshKey={refreshSeq} />
    </div>
  );
};
