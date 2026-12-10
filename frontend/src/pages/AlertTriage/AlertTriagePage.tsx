import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  PlusCircle,
  Truck,
  UserCheck,
  X,
} from 'lucide-react';
import { PageHeader } from '../../components/ui/PageHeader';
import { StatusDot } from '../../components/ui/StatusDot';
import { SkeletonCard } from '../../components/ui/Skeleton';
import { EventProvenanceChips } from '../../components/inbox/EventProvenanceChips';
import { useAuth } from '../../contexts/AuthContext';
import { MlDataState } from '../../hooks/useMlData';
import { usePrefersReducedMotion } from '../../hooks/useMotion';
import { createIncident, fetchIncidents } from '../../services/incidentService';
import {
  fetchEventAssignees,
  fetchEvents,
  patchEvent,
} from '../../services/eventsService';
import { ApiError } from '../../services/apiClient';
import type { EventAssignee, InboxEvent } from '../../types/events';
import { EmergencyIncident } from '../../types/incident';
import { toPercent } from '../../utils/mlFormatting';

interface AlertTriagePageProps {
  mlData: MlDataState;
  incidentsVersion: number;
  onIncidentCreated: () => void;
  onOpenDispatch: (incident: EmergencyIncident) => void;
  onAskFieldStaff?: (alertId: string) => void;
}

const LABEL_RANK: Record<string, number> = {
  verified: 0,
  uncertain: 1,
  likely_false: 2,
};

function formatObservedDate(iso: string): string {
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

function boardColFor(status: EmergencyIncident['status']): 'ACTIVE' | 'DISPATCHED' | 'CONTAINED' {
  if (status === 'ACTIVE') return 'ACTIVE';
  if (status === 'DISPATCHED') return 'DISPATCHED';
  return 'CONTAINED';
}

export const AlertTriagePage: React.FC<AlertTriagePageProps> = ({
  mlData,
  incidentsVersion,
  onIncidentCreated,
  onOpenDispatch,
}) => {
  const { user } = useAuth();
  const reducedMotion = usePrefersReducedMotion();

  const [openEvents, setOpenEvents] = useState<InboxEvent[]>([]);
  const [seasonFireEvents, setSeasonFireEvents] = useState<InboxEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState<boolean>(true);
  const [eventsError, setEventsError] = useState<string | null>(null);

  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => new Set());
  const [creatingId, setCreatingId] = useState<string | null>(null);
  const [createdNotice, setCreatedNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [incidents, setIncidents] = useState<EmergencyIncident[]>([]);
  const [highlightedIncidents, setHighlightedIncidents] = useState<Set<string>>(() => new Set());

  // Inline assign control state ("Ask field staff to check")
  const [assigningEventId, setAssigningEventId] = useState<string | null>(null);
  const [assignees, setAssignees] = useState<EventAssignee[]>([]);
  const [selectedAssigneeId, setSelectedAssigneeId] = useState<string>('');
  const [assignBusy, setAssignBusy] = useState<boolean>(false);

  const cardRefs = useRef<Record<string, HTMLElement | null>>({});
  const prevBoardColRef = useRef<Record<string, 'ACTIVE' | 'DISPATCHED' | 'CONTAINED'>>({});
  const boardInitializedRef = useRef(false);

  const seasonSince = useMemo(() => {
    const yr = mlData.alertYear === 'all' ? '2019' : String(mlData.alertYear);
    return `${yr}-01-01`;
  }, [mlData.alertYear]);

  const loadFireEvents = useCallback(async () => {
    setEventsLoading(true);
    setEventsError(null);
    try {
      const [openRes, seasonRes] = await Promise.all([
        fetchEvents({ family: 'FIRE', state: 'open', limit: 200 }),
        fetchEvents({ family: 'FIRE', since: seasonSince, limit: 500 }),
      ]);
      setOpenEvents(openRes.items);
      setSeasonFireEvents(seasonRes.items);
    } catch (err) {
      setEventsError(
        err instanceof ApiError
          ? err.detail
          : err instanceof Error
          ? err.message
          : 'Unable to load fire events.'
      );
    } finally {
      setEventsLoading(false);
    }
  }, [seasonSince]);

  useEffect(() => {
    void loadFireEvents();
  }, [loadFireEvents]);

  useEffect(() => {
    fetchIncidents()
      .then((nextList) => {
        if (boardInitializedRef.current) {
          const movedOrNew = new Set<string>();
          for (const inc of nextList) {
            const prevCol = prevBoardColRef.current[inc.id];
            const nextCol = boardColFor(inc.status);
            if (!prevCol || prevCol !== nextCol) {
              movedOrNew.add(inc.id);
            }
          }
          if (movedOrNew.size > 0) {
            setHighlightedIncidents(movedOrNew);
            window.setTimeout(() => setHighlightedIncidents(new Set()), 1100);
          }
        }
        const nextMap: Record<string, 'ACTIVE' | 'DISPATCHED' | 'CONTAINED'> = {};
        for (const inc of nextList) {
          nextMap[inc.id] = boardColFor(inc.status);
        }
        prevBoardColRef.current = nextMap;
        boardInitializedRef.current = true;
        setIncidents(nextList);
      })
      .catch(() => undefined);
  }, [incidentsVersion]);

  const sortedEvents = useMemo(() => {
    return [...openEvents]
      .filter((e) => !dismissedIds.has(e.id))
      .sort((a, b) => {
        const ra = LABEL_RANK[a.label ?? ''] ?? 3;
        const rb = LABEL_RANK[b.label ?? ''] ?? 3;
        if (ra !== rb) return ra - rb;
        return (b.confidence ?? 0) - (a.confidence ?? 0);
      })
      .slice(0, 30);
  }, [openEvents, dismissedIds]);

  const seasonAlertsTotal = useMemo(
    () => seasonFireEvents.reduce((sum, ev) => sum + 1 + (ev.mergedCount || 0), 0),
    [seasonFireEvents]
  );

  const seasonVerifiedTotal = useMemo(
    () =>
      seasonFireEvents.reduce(
        (sum, ev) => sum + (ev.details?.labelCounts?.verified ?? 0),
        0
      ),
    [seasonFireEvents]
  );

  const animateCardOut = (eventId: string, onDone: () => void) => {
    const el = cardRefs.current[eventId];
    if (!el || reducedMotion || typeof el.animate !== 'function') {
      onDone();
      return;
    }
    const startHeight = el.getBoundingClientRect().height;
    el.style.overflow = 'hidden';
    const anim = el.animate(
      [
        { transform: 'translateX(0)', opacity: 1, height: `${startHeight}px` },
        {
          transform: 'translateX(-24px)',
          opacity: 0,
          height: '0px',
          paddingTop: '0px',
          paddingBottom: '0px',
          marginBottom: '0px',
        },
      ],
      { duration: 250, easing: 'ease-out', fill: 'forwards' }
    );
    anim.onfinish = onDone;
  };

  const handleDismiss = (eventId: string) => {
    animateCardOut(eventId, () => {
      setDismissedIds((prev) => {
        const next = new Set(prev);
        next.add(eventId);
        return next;
      });
    });
  };

  const handleOpenAssign = async (ev: InboxEvent) => {
    if (assigningEventId === ev.id) {
      setAssigningEventId(null);
      return;
    }
    setAssigningEventId(ev.id);
    setSelectedAssigneeId(ev.assigneeId ?? '');
    setActionError(null);
    try {
      const list = await fetchEventAssignees(ev.id);
      setAssignees(list);
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.detail
          : err instanceof Error
          ? err.message
          : 'Unable to load assignees.'
      );
    }
  };

  const handleConfirmAssign = async (eventId: string) => {
    if (!selectedAssigneeId) return;
    setAssignBusy(true);
    setActionError(null);
    setCreatedNotice(null);
    try {
      await patchEvent(eventId, { assigneeId: selectedAssigneeId });
      setAssigningEventId(null);
      setCreatedNotice(`Assigned event ${eventId} to field staff.`);
      await loadFireEvents();
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.detail
          : err instanceof Error
          ? err.message
          : 'Unable to assign event.'
      );
    } finally {
      setAssignBusy(false);
    }
  };

  const handleCreateIncident = async (ev: InboxEvent) => {
    setCreatingId(ev.id);
    setActionError(null);
    setCreatedNotice(null);
    const rangeSegment = ev.rangeName || user?.rangeName || 'Core Range';
    const sector = `${ev.reserve} TR - ${rangeSegment} - Forest Alert`;
    const conf = ev.confidence ?? 0.5;
    const alertId =
      typeof ev.details?.alertId === 'string' ? ev.details.alertId : ev.id;
    try {
      const created = await createIncident({
        codeName: `${ev.reserve.slice(0, 4).toUpperCase()}-${ev.id.slice(-4)}`,
        title: `Satellite Fire Alert (${ev.sourceId}) in ${rangeSegment}`,
        severity: conf >= 0.75 ? 'CRITICAL' : conf >= 0.5 ? 'WARNING' : 'MODERATE',
        location: {
          lat: ev.lat,
          lng: ev.lng,
          sector,
          altitudeMeters: 900,
        },
        weather: {
          tempCelsius: 35,
          humidityPercent: 18,
          windSpeedKmh: 20,
          windDirection: 'NE',
          droughtIndex: 680,
        },
        affectedAreaHectares: 15,
        alertId,
      });
      setCreatedNotice(`Created incident ${created.codeName} (${created.id})`);
      animateCardOut(ev.id, () => {
        setDismissedIds((prev) => {
          const next = new Set(prev);
          next.add(ev.id);
          return next;
        });
        onIncidentCreated();
      });
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.detail
          : err instanceof Error
          ? err.message
          : 'Unable to create incident.'
      );
    } finally {
      setCreatingId(null);
    }
  };

  const activeCol = incidents.filter((i) => i.status === 'ACTIVE');
  const dispatchedCol = incidents.filter((i) => i.status === 'DISPATCHED');
  const containedCol = incidents.filter((i) => i.status === 'CONTAINED' || i.status === 'RESOLVED');

  return (
    <div className="vd-page">
      <PageHeader
        title="Alert Triage & Dispatch Board"
        subtitle="Open fire events ranked by confidence. Create an incident, assign field staff to check, or dismiss locally."
        actions={
          <StatusDot
            label={`${seasonAlertsTotal} alerts this season (${seasonVerifiedTotal} verified)`}
            tone="fire"
          />
        }
      />

      {createdNotice && (
        <div role="status" className="vd-surface" style={{ padding: '10px 14px', borderColor: 'var(--emerald-primary)', background: 'var(--emerald-tint)', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem', fontWeight: 600, color: 'var(--emerald-primary)' }}>
          <CheckCircle2 size={16} strokeWidth={1.75} aria-hidden="true" />
          <span>{createdNotice}</span>
        </div>
      )}

      {(actionError || eventsError) && (
        <div role="alert" className="vd-surface" style={{ padding: '10px 14px', borderColor: 'var(--rose-danger)', background: 'var(--rose-tint)', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem', fontWeight: 600 }}>
          <AlertTriangle size={16} strokeWidth={1.75} color="var(--rose-danger)" aria-hidden="true" />
          <span>{actionError || eventsError}</span>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '24px', alignItems: 'start' }}>
        {/* Left: Open Fire Event Triage Cards */}
        <section style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <h3 style={{ fontSize: '0.96rem', fontWeight: 700, margin: 0 }}>
            Open Fire Events ({sortedEvents.length})
          </h3>

          {eventsLoading ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <SkeletonCard lines={4} minHeight={132} />
              <SkeletonCard lines={4} minHeight={132} />
              <SkeletonCard lines={4} minHeight={132} />
            </div>
          ) : sortedEvents.length === 0 ? (
            <div className="vd-surface" style={{ padding: '20px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
              <span>No open fire events pending triage.</span>
              {dismissedIds.size > 0 && (
                <button type="button" onClick={() => setDismissedIds(new Set())} className="vd-btn vd-btn-secondary">
                  Restore dismissed
                </button>
              )}
            </div>
          ) : (
            sortedEvents.map((ev) => {
              const label = ev.label ?? 'uncertain';
              const tone = label === 'verified' ? 'fire' : label === 'uncertain' ? 'warning' : 'neutral';
              const borderColor =
                label === 'verified'
                  ? 'var(--fire-dot)'
                  : label === 'uncertain'
                  ? 'var(--amber-warning)'
                  : 'var(--neutral-grey)';
              const reasons = Array.isArray(ev.details?.reasons)
                ? (ev.details.reasons as string[])
                : [];
              const isAssignOpen = assigningEventId === ev.id;

              return (
                <article
                  key={ev.id}
                  ref={(el) => {
                    cardRefs.current[ev.id] = el;
                  }}
                  className="vd-surface"
                  style={{
                    padding: '16px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                    borderLeft: `3px solid ${borderColor}`,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <strong className="vd-mono" style={{ fontSize: '0.84rem' }}>
                        {ev.priority} · {ev.id}
                      </strong>
                      <StatusDot label={label.replace('_', ' ')} tone={tone} />
                      {ev.mergedCount > 0 && (
                        <span
                          className="vd-mono"
                          style={{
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
                    </div>
                    <span className="vd-mono" style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      {formatObservedDate(ev.observedAt)} · {ev.reserve}
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '0.86rem', fontWeight: 600 }}>
                      {ev.title}
                    </span>
                    <EventProvenanceChips
                      sourceId={ev.sourceId}
                      modelVersion={ev.modelVersion}
                      confidence={ev.confidence}
                      confidenceLow={ev.confidenceLow}
                      confidenceHigh={ev.confidenceHigh}
                      scored={ev.details?.scored}
                    />
                  </div>

                  {ev.confidence != null && (
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                      Confidence:{' '}
                      <strong style={{ color: borderColor, fontVariantNumeric: 'tabular-nums' }}>
                        {toPercent(ev.confidence)}
                      </strong>{' '}
                      {ev.confidenceLow != null && ev.confidenceHigh != null && (
                        <span className="vd-mono" style={{ fontSize: '0.76rem' }}>
                          [{toPercent(ev.confidenceLow)}–{toPercent(ev.confidenceHigh)}]
                        </span>
                      )}
                      {ev.assigneeName ? ` · Assigned to ${ev.assigneeName}` : ''}
                    </div>
                  )}

                  {reasons.length > 0 && (
                    <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                      {reasons.slice(0, 3).map((reason, idx) => (
                        <li key={idx}>{reason}</li>
                      ))}
                    </ul>
                  )}

                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', paddingTop: '4px' }}>
                    <button
                      type="button"
                      disabled={creatingId === ev.id}
                      onClick={() => handleCreateIncident(ev)}
                      className="vd-btn vd-btn-primary"
                    >
                      <PlusCircle size={16} strokeWidth={1.75} aria-hidden="true" />
                      <span>{creatingId === ev.id ? 'Creating...' : 'Create incident'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleOpenAssign(ev)}
                      className="vd-btn vd-btn-secondary"
                    >
                      <ClipboardCheck size={16} strokeWidth={1.75} aria-hidden="true" />
                      <span>Ask field staff to check</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDismiss(ev.id)}
                      className="vd-btn vd-btn-secondary"
                    >
                      <X size={16} strokeWidth={1.75} aria-hidden="true" />
                      <span>Dismiss</span>
                    </button>
                  </div>

                  {isAssignOpen && (
                    <div
                      style={{
                        marginTop: '6px',
                        paddingTop: '10px',
                        borderTop: '1px solid var(--border-glass)',
                        display: 'flex',
                        gap: '8px',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                      }}
                    >
                      <select
                        aria-label={`Assign ${ev.id} to field staff`}
                        className="vd-input"
                        value={selectedAssigneeId}
                        onChange={(e) => setSelectedAssigneeId(e.target.value)}
                        style={{ flex: '1 1 180px', minWidth: 0, maxWidth: '100%', height: '36px' }}
                      >
                        <option value="">Select staff in {ev.reserve}...</option>
                        {assignees.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.displayName} ({u.role === 'FIELD_STAFF' ? 'Beat' : 'RFO'}
                            {u.beatId ? ` · ${u.beatId}` : u.rangeName ? ` · ${u.rangeName}` : ''})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="vd-btn vd-btn-primary"
                        disabled={!selectedAssigneeId || assignBusy}
                        onClick={() => void handleConfirmAssign(ev.id)}
                      >
                        <UserCheck size={15} strokeWidth={1.75} />
                        <span>{assignBusy ? 'Assigning…' : 'Assign'}</span>
                      </button>
                    </div>
                  )}
                </article>
              );
            })
          )}
        </section>

        {/* Right: 3-Column Dispatch Board */}
        <section style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <h3 style={{ fontSize: '0.96rem', fontWeight: 700, margin: 0 }}>
            Dispatch Board ({incidents.length})
          </h3>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '12px' }}>
            {[
              { title: 'Active', items: activeCol, tone: 'fire' as const },
              { title: 'Dispatched', items: dispatchedCol, tone: 'warning' as const },
              { title: 'Contained', items: containedCol, tone: 'forest' as const },
            ].map((col) => (
              <div
                key={col.title}
                className="vd-surface"
                style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-glass)', paddingBottom: '8px' }}>
                  <StatusDot label={col.title} tone={col.tone} />
                  <span className="vd-mono" style={{ fontSize: '0.78rem', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                    {col.items.length}
                  </span>
                </div>

                {col.items.length === 0 ? (
                  <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-muted)' }}>No incidents in this column.</p>
                ) : (
                  col.items.map((inc) => (
                    <div
                      key={inc.id}
                      className={highlightedIncidents.has(inc.id) ? 'vd-row-flash' : undefined}
                      style={{
                        padding: '10px',
                        borderRadius: 'var(--radius-sm)',
                        background: 'var(--bg-card)',
                        border: '1px solid var(--border-glass)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                      }}
                    >
                      <strong className="vd-mono" style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                        {inc.codeName}
                      </strong>
                      <div style={{ fontSize: '0.82rem', fontWeight: 600 }}>{inc.title}</div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                        {inc.location.sector}
                      </div>
                      {inc.status === 'ACTIVE' && (
                        <button
                          type="button"
                          onClick={() => onOpenDispatch(inc)}
                          className="vd-btn vd-btn-primary"
                          style={{ minHeight: '32px', padding: '0 10px', fontSize: '0.78rem' }}
                        >
                          <Truck size={14} strokeWidth={1.75} aria-hidden="true" />
                          <span>Dispatch</span>
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
