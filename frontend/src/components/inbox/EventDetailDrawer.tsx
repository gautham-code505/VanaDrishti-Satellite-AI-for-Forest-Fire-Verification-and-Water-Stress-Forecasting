import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Droplets,
  Flame,
  Navigation,
  ShieldAlert,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import type {
  EventAssignee,
  EventPriority,
  EventState,
  EventVerdictValue,
  InboxEventDetail,
} from '../../types/events';
import {
  fetchEventAssignees,
  fetchEventDetail,
  patchEvent,
  postEventVerdict,
} from '../../services/eventsService';
import { ApiError, NetworkOfflineError } from '../../services/apiClient';
import {
  enqueueVerdict,
  enqueueVerifying,
} from '../../services/offlineOutbox';
import { useAuth } from '../../contexts/AuthContext';
import { useFieldI18n } from '../../i18n/useFieldI18n';
import { StatusDot, StatusTone } from '../ui/StatusDot';
import { SkeletonCard } from '../ui/Skeleton';
import { EventProvenanceChips } from './EventProvenanceChips';
import { FieldAttachmentCapture } from './FieldAttachmentCapture';
import { EventAttachmentsList } from './EventAttachmentsList';
import {
  formatCiDays,
  formatDaysToDry,
  formatLat,
  formatLng,
  toPercent,
} from '../../utils/mlFormatting';
import {
  getTopStressDriver,
  STRESS_COMPONENT_LABELS,
} from '../../utils/stressFormatting';
import type { StressComponents, StressForecast } from '../../types/events';

interface EventDetailDrawerProps {
  eventId: string | null;
  onClose: () => void;
  onEventUpdated: () => void;
}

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

const CLOSED_STATE_LABEL: Partial<Record<EventState, string>> = {
  RESOLVED: 'Resolved · no further action',
  FALSE_ALARM: 'False alarm · no further action',
  MERGED: 'Merged · no further action',
  EXPIRED: 'Expired · no further action',
};

function formatObservedDate(iso: string | null | undefined): string {
  if (!iso) return '—';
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

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export const EventDetailDrawer: React.FC<EventDetailDrawerProps> = ({
  eventId,
  onClose,
  onEventUpdated,
}) => {
  const { user, role } = useAuth();
  const { t } = useFieldI18n();
  const [detail, setDetail] = useState<InboxEventDetail | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Assignee & priority override state (RFO / Director)
  const [assignees, setAssignees] = useState<EventAssignee[]>([]);
  const [selectedAssigneeId, setSelectedAssigneeId] = useState<string>('');
  const [overridePriority, setOverridePriority] = useState<EventPriority>('P1');
  const [priorityReason, setPriorityReason] = useState<string>('');

  // Field staff verdict state
  const [verdictNote, setVerdictNote] = useState<string>('');
  const [lastVerdictClientId, setLastVerdictClientId] = useState<string | null>(null);
  const pendingVerdictRef = useRef<{
    verdict: EventVerdictValue;
    clientId: string;
  } | null>(null);

  const canManage = role === 'RANGE_OFFICER' || role === 'FIELD_DIRECTOR';
  const isFieldStaff = role === 'FIELD_STAFF';

  const loadDetail = useCallback(async (id: string) => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await fetchEventDetail(id);
      setDetail(data);
      setSelectedAssigneeId(data.assigneeId ?? '');
      setOverridePriority(data.priority);
      setPriorityReason('');
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.detail
          : err instanceof Error
          ? err.message
          : 'Unable to load event details.';
      setLoadError(msg);
      setDetail(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setActionError(null);
    setActionSuccess(null);
    setVerdictNote('');
    pendingVerdictRef.current = null;

    if (!eventId) {
      setDetail(null);
      return;
    }
    void loadDetail(eventId);
  }, [eventId, loadDetail]);

  // Load eligible assignees for RFO / Director on open events
  useEffect(() => {
    if (!canManage || !detail || detail.state in CLOSED_STATE_LABEL) return;
    let cancelled = false;

    fetchEventAssignees(detail.id)
      .then((list) => {
        if (!cancelled) setAssignees(list);
      })
      .catch(() => {
        if (!cancelled) setAssignees([]);
      });

    return () => {
      cancelled = true;
    };
  }, [canManage, detail]);

  if (!eventId) return null;

  const extractError = (err: unknown, fallback: string): string => {
    if (err instanceof ApiError) return err.detail;
    if (err instanceof Error) return err.message;
    return fallback;
  };

  const handleAssign = async () => {
    if (!detail || !selectedAssigneeId) return;
    setBusyAction('assign');
    setActionError(null);
    setActionSuccess(null);
    try {
      await patchEvent(detail.id, { assigneeId: selectedAssigneeId });
      setActionSuccess('Assignee updated.');
      await loadDetail(detail.id);
      onEventUpdated();
    } catch (err) {
      setActionError(extractError(err, 'Unable to assign event.'));
    } finally {
      setBusyAction(null);
    }
  };

  const handleUnassign = async () => {
    if (!detail) return;
    setBusyAction('unassign');
    setActionError(null);
    setActionSuccess(null);
    try {
      await patchEvent(detail.id, { assigneeId: null });
      setActionSuccess('Event unassigned.');
      await loadDetail(detail.id);
      onEventUpdated();
    } catch (err) {
      setActionError(extractError(err, 'Unable to unassign event.'));
    } finally {
      setBusyAction(null);
    }
  };

  const handlePriorityOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    const trimmed = priorityReason.trim();
    if (!trimmed) {
      setActionError('A reason is required to override priority.');
      return;
    }
    setBusyAction('priority');
    setActionError(null);
    setActionSuccess(null);
    try {
      await patchEvent(detail.id, {
        priority: overridePriority,
        priorityReason: trimmed,
      });
      setActionSuccess(`Priority updated to ${overridePriority}.`);
      await loadDetail(detail.id);
      onEventUpdated();
    } catch (err) {
      setActionError(extractError(err, 'Unable to update priority.'));
    } finally {
      setBusyAction(null);
    }
  };

  const handleOnMyWay = async () => {
    if (!detail) return;
    setBusyAction('verifying');
    setActionError(null);
    setActionSuccess(null);
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await enqueueVerifying(detail.id);
        setActionSuccess(t('queuedOffline'));
        return;
      }
      await patchEvent(detail.id, { state: 'VERIFYING' });
      setActionSuccess(t('verifying'));
      await loadDetail(detail.id);
      onEventUpdated();
    } catch (err) {
      if (err instanceof NetworkOfflineError) {
        await enqueueVerifying(detail.id);
        setActionSuccess(t('queuedOffline'));
      } else {
        setActionError(extractError(err, 'Unable to update state.'));
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleSubmitVerdict = async (verdict: EventVerdictValue) => {
    if (!detail) return;
    setBusyAction(`verdict-${verdict}`);
    setActionError(null);
    setActionSuccess(null);

    const existing = pendingVerdictRef.current;
    const clientId =
      existing && existing.verdict === verdict
        ? existing.clientId
        : crypto.randomUUID();
    pendingVerdictRef.current = { verdict, clientId };

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await enqueueVerdict(detail.id, verdict, verdictNote.trim(), clientId);
        pendingVerdictRef.current = null;
        setLastVerdictClientId(clientId);
        setVerdictNote('');
        setActionSuccess(t('queuedOffline'));
        return;
      }
      await postEventVerdict(detail.id, {
        verdict,
        note: verdictNote.trim(),
        clientId,
        offlineCreatedAt: null,
      });
      pendingVerdictRef.current = null;
      setLastVerdictClientId(clientId);
      setVerdictNote('');
      setActionSuccess(`${t('reportSent')} (${verdict})`);
      await loadDetail(detail.id);
      onEventUpdated();
    } catch (err) {
      if (err instanceof NetworkOfflineError) {
        await enqueueVerdict(detail.id, verdict, verdictNote.trim(), clientId);
        pendingVerdictRef.current = null;
        setLastVerdictClientId(clientId);
        setVerdictNote('');
        setActionSuccess(t('queuedOffline'));
      } else {
        setActionError(extractError(err, 'Unable to submit verdict. You can retry safely.'));
      }
    } finally {
      setBusyAction(null);
    }
  };

  const detailsObj = (detail?.details ?? {}) as Record<string, unknown>;
  const fireReasons = Array.isArray(detailsObj.reasons)
    ? (detailsObj.reasons as string[])
    : [];

  const closedNotice = detail ? CLOSED_STATE_LABEL[detail.state] : undefined;

  return (
    <aside
      aria-label="Event detail"
      style={{
        background: 'var(--bg-card)',
        border: '1px solid var(--border-glass)',
        borderRadius: 'var(--radius-md)',
        padding: '18px',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        minWidth: 0,
        maxWidth: '100%',
        boxSizing: 'border-box',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '12px',
          borderBottom: '1px solid var(--border-glass)',
          paddingBottom: '12px',
        }}
      >
        <div style={{ minWidth: 0 }}>
          {detail ? (
            <>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '8px',
                  marginBottom: '6px',
                }}
              >
                <span
                  style={{
                    padding: '2px 7px',
                    borderRadius: '4px',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    fontFamily: 'var(--font-mono)',
                    background: PRIORITY_STYLE[detail.priority].bg,
                    color: PRIORITY_STYLE[detail.priority].color,
                    border: `1px solid ${PRIORITY_STYLE[detail.priority].border}`,
                  }}
                >
                  {detail.priority}
                </span>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '0.74rem',
                    fontWeight: 600,
                    color:
                      detail.family === 'FIRE'
                        ? 'var(--fire-dot)'
                        : 'var(--water-dot)',
                  }}
                >
                  {detail.family === 'FIRE' ? (
                    <Flame size={14} strokeWidth={1.75} />
                  ) : detail.type === 'dry_season_stress' ? (
              (() => {
                const comps = (detailsObj.components ?? {}) as Partial<StressComponents>;
                const forecast = (detailsObj.forecast ?? null) as StressForecast | null;
                const cellId =
                  typeof detailsObj.cellId === 'string'
                    ? detailsObj.cellId
                    : detail.cellId ?? detail.id;
                const period =
                  typeof detailsObj.period === 'string' ? detailsObj.period : '—';
                const driver = getTopStressDriver(comps);
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '0.82rem' }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px' }}>
                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>1 km Cell</div>
                        <div className="vd-mono" style={{ fontWeight: 600 }}>{cellId}</div>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Period</div>
                        <div className="vd-mono" style={{ fontWeight: 600 }}>{period}</div>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Main driver</div>
                        <div style={{ fontWeight: 600 }}>{driver}</div>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px' }}>
                      {(['ndmi', 'rain', 'lst', 'water'] as const).map((key) => {
                        const val = comps[key] ?? null;
                        return (
                          <div key={key}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem' }}>
                              <span>{STRESS_COMPONENT_LABELS[key]}</span>
                              <span className="vd-mono" style={{ color: 'var(--text-muted)' }}>
                                {val === null || val === undefined
                                  ? 'no open water'
                                  : `${Math.round(val * 100)}%`}
                              </span>
                            </div>
                            {val !== null && val !== undefined && (
                              <div style={{ height: '5px', borderRadius: '3px', background: 'var(--bg-subtle)', overflow: 'hidden', marginTop: '3px' }}>
                                <div style={{ height: '100%', width: `${Math.round(val * 100)}%`, background: 'var(--amber-warning)' }} />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {forecast !== null && (
                      <div style={{ paddingTop: '6px', borderTop: '1px solid var(--border-glass)', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        Next period forecast: Water loss{' '}
                        <strong className="vd-mono">{Math.round(forecast.waterLossNext * 100)}%</strong> · Fire chance{' '}
                        <strong className="vd-mono">{Math.round(forecast.fireProbNext * 100)}%</strong>
                      </div>
                    )}
                  </div>
                );
              })()
            ) : (
                    <Droplets size={14} strokeWidth={1.75} />
                  )}
                  {detail.family}
                </span>
                <StatusDot label={detail.state} tone={STATE_TONE[detail.state]} />
                {detail.mergedCount > 0 && (
                  <span
                    style={{
                      fontSize: '0.72rem',
                      fontFamily: 'var(--font-mono)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    +{detail.mergedCount} merged
                  </span>
                )}
                <EventProvenanceChips
                  sourceId={detail.sourceId}
                  modelVersion={detail.modelVersion}
                  confidence={detail.confidence}
                  confidenceLow={detail.confidenceLow}
                  confidenceHigh={detail.confidenceHigh}
                  scored={detail.family === 'FIRE' ? detail.details?.scored : undefined}
                />
                {detail.isOfflineCopy && (
                  <span
                    style={{
                      fontSize: '0.68rem',
                      fontWeight: 700,
                      padding: '1px 6px',
                      borderRadius: '4px',
                      border: '1px solid var(--amber-warning)',
                      background: 'var(--amber-tint)',
                      color: 'var(--amber-warning)',
                    }}
                  >
                    Offline copy
                  </span>
                )}
                {detail.isSampleData && (
                  <span
                    style={{
                      fontSize: '0.68rem',
                      fontWeight: 700,
                      padding: '1px 6px',
                      borderRadius: '4px',
                      border: '1px solid var(--amber-warning)',
                      background: 'var(--amber-tint)',
                      color: 'var(--amber-warning)',
                    }}
                  >
                    Sample data
                  </span>
                )}
              </div>
              <h3
                style={{
                  margin: 0,
                  fontFamily: 'var(--font-serif)',
                  fontSize: '1.15rem',
                  color: 'var(--text-main)',
                }}
              >
                {detail.title}
              </h3>
              <p
                style={{
                  margin: '4px 0 0',
                  fontSize: '0.8rem',
                  color: 'var(--text-muted)',
                }}
              >
                {detail.reserve}
                {detail.rangeName ? ` · ${detail.rangeName}` : ''}
                {detail.beatId ? ` · ${detail.beatId}` : ''} · Observed{' '}
                {formatObservedDate(detail.observedAt)}
              </p>
            </>
          ) : (
            <h3 style={{ margin: 0, fontSize: '1rem', color: 'var(--text-main)' }}>
              Event Detail
            </h3>
          )}
        </div>

        <button
          type="button"
          className="vd-btn vd-btn-secondary"
          onClick={onClose}
          aria-label="Close event detail"
          style={{ padding: '0 8px', height: '32px', flexShrink: 0 }}
        >
          <X size={16} strokeWidth={1.75} />
        </button>
      </div>

      {loading ? (
        <SkeletonCard />
      ) : loadError ? (
        <div
          role="alert"
          style={{
            padding: '10px 12px',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--rose-danger)',
            background: 'var(--rose-tint)',
            color: 'var(--rose-danger)',
            fontSize: '0.84rem',
          }}
        >
          {loadError}
        </div>
      ) : detail ? (
        <>
          {actionError && (
            <div
              role="alert"
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--rose-danger)',
                background: 'var(--rose-tint)',
                color: 'var(--rose-danger)',
                fontSize: '0.83rem',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <ShieldAlert size={16} strokeWidth={1.75} style={{ flexShrink: 0 }} />
              <span>{actionError}</span>
            </div>
          )}

          {actionSuccess && (
            <div
              role="status"
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--emerald-primary)',
                background: 'var(--emerald-tint)',
                color: 'var(--emerald-primary)',
                fontSize: '0.83rem',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <CheckCircle2 size={16} strokeWidth={1.75} style={{ flexShrink: 0 }} />
              <span>{actionSuccess}</span>
            </div>
          )}

          {/* Confidence & Priority Reason */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: '10px',
            }}
          >
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-glass)',
                background: 'var(--bg-surface)',
              }}
            >
              <div
                style={{
                  fontSize: '0.7rem',
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                  color: 'var(--text-muted)',
                  marginBottom: '4px',
                }}
              >
                Confidence
              </div>
              <div
                style={{
                  fontSize: '1.05rem',
                  fontWeight: 700,
                  fontVariantNumeric: 'tabular-nums',
                  color: 'var(--text-main)',
                }}
              >
                {detail.family === 'FIRE' && detail.details?.scored === false ? (
                  <span style={{ color: 'var(--amber-warning)' }}>Scoring…</span>
                ) : detail.type === 'dry_season_stress' ? (
              (() => {
                const comps = (detailsObj.components ?? {}) as Partial<StressComponents>;
                const forecast = (detailsObj.forecast ?? null) as StressForecast | null;
                const cellId =
                  typeof detailsObj.cellId === 'string'
                    ? detailsObj.cellId
                    : detail.cellId ?? detail.id;
                const period =
                  typeof detailsObj.period === 'string' ? detailsObj.period : '—';
                const driver = getTopStressDriver(comps);
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '0.82rem' }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px' }}>
                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>1 km Cell</div>
                        <div className="vd-mono" style={{ fontWeight: 600 }}>{cellId}</div>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Period</div>
                        <div className="vd-mono" style={{ fontWeight: 600 }}>{period}</div>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Main driver</div>
                        <div style={{ fontWeight: 600 }}>{driver}</div>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px' }}>
                      {(['ndmi', 'rain', 'lst', 'water'] as const).map((key) => {
                        const val = comps[key] ?? null;
                        return (
                          <div key={key}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem' }}>
                              <span>{STRESS_COMPONENT_LABELS[key]}</span>
                              <span className="vd-mono" style={{ color: 'var(--text-muted)' }}>
                                {val === null || val === undefined
                                  ? 'no open water'
                                  : `${Math.round(val * 100)}%`}
                              </span>
                            </div>
                            {val !== null && val !== undefined && (
                              <div style={{ height: '5px', borderRadius: '3px', background: 'var(--bg-subtle)', overflow: 'hidden', marginTop: '3px' }}>
                                <div style={{ height: '100%', width: `${Math.round(val * 100)}%`, background: 'var(--amber-warning)' }} />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {forecast !== null && (
                      <div style={{ paddingTop: '6px', borderTop: '1px solid var(--border-glass)', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        Next period forecast: Water loss{' '}
                        <strong className="vd-mono">{Math.round(forecast.waterLossNext * 100)}%</strong> · Fire chance{' '}
                        <strong className="vd-mono">{Math.round(forecast.fireProbNext * 100)}%</strong>
                      </div>
                    )}
                  </div>
                );
              })()
            ) : (
                  <>
                    {detail.confidence != null ? toPercent(detail.confidence) : '—'}{' '}
                    {detail.confidenceLow != null && detail.confidenceHigh != null && (
                      <span
                        style={{
                          fontSize: '0.78rem',
                          fontWeight: 500,
                          color: 'var(--text-muted)',
                          fontFamily: 'var(--font-mono)',
                        }}
                      >
                        [{toPercent(detail.confidenceLow)}–{toPercent(detail.confidenceHigh)}]
                      </span>
                    )}
                  </>
                )}
              </div>
              <div
                style={{
                  fontSize: '0.74rem',
                  color: 'var(--text-muted)',
                  fontFamily: 'var(--font-mono)',
                  marginTop: '2px',
                }}
              >
                {detail.confidenceMethod ?? '—'}
              </div>
            </div>

            <div
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-glass)',
                background: 'var(--bg-surface)',
              }}
            >
              <div
                style={{
                  fontSize: '0.7rem',
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                  color: 'var(--text-muted)',
                  marginBottom: '4px',
                }}
              >
                Assignment & Priority
              </div>
              <div style={{ fontSize: '0.84rem', color: 'var(--text-main)', fontWeight: 600 }}>
                {detail.assigneeName ? detail.assigneeName : 'Unassigned'}
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                {detail.priorityReason || 'Standard priority scoring'}
              </div>
            </div>
          </div>

          {/* Family-specific details */}
          <div
            style={{
              padding: '12px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-glass)',
              background: 'var(--bg-surface)',
            }}
          >
            <h4
              style={{
                margin: '0 0 8px',
                fontSize: '0.74rem',
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
                color: 'var(--text-muted)',
              }}
            >
              {detail.family === 'FIRE'
                ? 'Fire signal details'
                : detail.type === 'dry_season_stress'
                ? 'Dry-season stress cell (1 km grid)'
                : 'Water cell details (1 km grid)'}
            </h4>

            {detail.family === 'FIRE' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '16px',
                    fontSize: '0.8rem',
                    color: 'var(--text-main)',
                  }}
                >
                  <span>
                    <strong>Satellite:</strong>{' '}
                    <span className="vd-mono">
                      {typeof detailsObj.satellite === 'string'
                        ? detailsObj.satellite
                        : 'VIIRS / MODIS'}
                    </span>
                  </span>
                  <span>
                    <strong>Coordinates:</strong>{' '}
                    <span className="vd-mono">
                      {formatLat(detail.lat)}, {formatLng(detail.lng)}
                    </span>
                  </span>
                </div>
                {typeof detailsObj.weatherLagDays === 'number' && (
                  <div style={{ fontSize: '0.78rem', color: 'var(--amber-warning)', fontWeight: 500 }}>
                    Weather data {detailsObj.weatherLagDays} days old
                  </div>
                )}
                {fireReasons.length > 0 && (
                  <ul
                    style={{
                      margin: 0,
                      paddingLeft: '18px',
                      fontSize: '0.82rem',
                      color: 'var(--text-main)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                    }}
                  >
                    {fireReasons.slice(0, 3).map((reason, idx) => (
                      <li key={idx}>{reason}</li>
                    ))}
                  </ul>
                )}
              </div>
            ) : detail.type === 'dry_season_stress' ? (
              (() => {
                const comps = (detailsObj.components ?? {}) as Partial<StressComponents>;
                const forecast = (detailsObj.forecast ?? null) as StressForecast | null;
                const cellId =
                  typeof detailsObj.cellId === 'string'
                    ? detailsObj.cellId
                    : detail.cellId ?? detail.id;
                const period =
                  typeof detailsObj.period === 'string' ? detailsObj.period : '—';
                const driver = getTopStressDriver(comps);
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '0.82rem' }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px' }}>
                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>1 km Cell</div>
                        <div className="vd-mono" style={{ fontWeight: 600 }}>{cellId}</div>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Period</div>
                        <div className="vd-mono" style={{ fontWeight: 600 }}>{period}</div>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Main driver</div>
                        <div style={{ fontWeight: 600 }}>{driver}</div>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px' }}>
                      {(['ndmi', 'rain', 'lst', 'water'] as const).map((key) => {
                        const val = comps[key] ?? null;
                        return (
                          <div key={key}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem' }}>
                              <span>{STRESS_COMPONENT_LABELS[key]}</span>
                              <span className="vd-mono" style={{ color: 'var(--text-muted)' }}>
                                {val === null || val === undefined
                                  ? 'no open water'
                                  : `${Math.round(val * 100)}%`}
                              </span>
                            </div>
                            {val !== null && val !== undefined && (
                              <div style={{ height: '5px', borderRadius: '3px', background: 'var(--bg-subtle)', overflow: 'hidden', marginTop: '3px' }}>
                                <div style={{ height: '100%', width: `${Math.round(val * 100)}%`, background: 'var(--amber-warning)' }} />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {forecast !== null && (
                      <div style={{ paddingTop: '6px', borderTop: '1px solid var(--border-glass)', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        Next period forecast: Water loss{' '}
                        <strong className="vd-mono">{Math.round(forecast.waterLossNext * 100)}%</strong> · Fire chance{' '}
                        <strong className="vd-mono">{Math.round(forecast.fireProbNext * 100)}%</strong>
                      </div>
                    )}
                  </div>
                );
              })()
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
                  gap: '10px',
                  fontSize: '0.82rem',
                }}
              >
                <div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>1 km Cell</div>
                  <div className="vd-mono" style={{ fontWeight: 600 }}>
                    {typeof detailsObj.cellId === 'string' ? detailsObj.cellId : detail.id}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Days to dry</div>
                  <div style={{ fontWeight: 600 }}>
                    {formatDaysToDry(
                      typeof detailsObj.daysToDry === 'number' ? detailsObj.daysToDry : null
                    )}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>CI (days)</div>
                  <div className="vd-mono">
                    {formatCiDays(
                      Array.isArray(detailsObj.ciDays)
                        ? (detailsObj.ciDays as [number, number])
                        : null
                    )}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Stress</div>
                  <div style={{ fontWeight: 600 }}>
                    {typeof detailsObj.stress === 'number'
                      ? `${Math.round(detailsObj.stress * 100)}%`
                      : '—'}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Week</div>
                  <div className="vd-mono">
                    {typeof detailsObj.week === 'string' ? detailsObj.week : '—'}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Closed event notice */}
          {closedNotice && (
            <div
              role="status"
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-glass)',
                background: 'var(--bg-surface)',
                color: 'var(--text-muted)',
                fontSize: '0.83rem',
                fontWeight: 500,
              }}
            >
              {closedNotice}
            </div>
          )}

          {/* RFO / Field Director Actions */}
          {!closedNotice && canManage && (
            <div
              style={{
                padding: '12px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-glass)',
                background: 'var(--bg-surface)',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <h4
                style={{
                  margin: 0,
                  fontSize: '0.74rem',
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                  color: 'var(--text-muted)',
                }}
              >
                Officer actions
              </h4>

              {/* Assign / Unassign */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', minWidth: 0 }}>
                <select
                  aria-label="Select assignee"
                  value={selectedAssigneeId}
                  onChange={(e) => setSelectedAssigneeId(e.target.value)}
                  className="vd-input"
                  style={{ flex: '1 1 180px', minWidth: 0, maxWidth: '100%', height: '36px' }}
                >
                  <option value="">Select staff in {detail.reserve}...</option>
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
                  disabled={!selectedAssigneeId || busyAction !== null}
                  onClick={() => void handleAssign()}
                >
                  <UserCheck size={15} strokeWidth={1.75} />
                  {busyAction === 'assign' ? 'Assigning…' : 'Assign'}
                </button>
                {detail.assigneeId && (
                  <button
                    type="button"
                    className="vd-btn vd-btn-secondary"
                    disabled={busyAction !== null}
                    onClick={() => void handleUnassign()}
                  >
                    <UserX size={15} strokeWidth={1.75} />
                    {busyAction === 'unassign' ? 'Unassigning…' : 'Unassign'}
                  </button>
                )}
              </div>

              {/* Priority Override */}
              <form
                onSubmit={(e) => void handlePriorityOverride(e)}
                style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}
              >
                <select
                  aria-label="Override priority"
                  value={overridePriority}
                  onChange={(e) => setOverridePriority(e.target.value as EventPriority)}
                  className="vd-input"
                  style={{ width: '88px', height: '36px' }}
                >
                  <option value="P1">P1</option>
                  <option value="P2">P2</option>
                  <option value="P3">P3</option>
                  <option value="P4">P4</option>
                </select>
                <input
                  type="text"
                  aria-label="Priority override reason"
                  placeholder="Reason for priority override (required)"
                  value={priorityReason}
                  maxLength={200}
                  onChange={(e) => setPriorityReason(e.target.value)}
                  className="vd-input"
                  style={{ flex: '1 1 200px', height: '36px' }}
                />
                <button
                  type="submit"
                  className="vd-btn vd-btn-secondary"
                  disabled={busyAction !== null}
                >
                  {busyAction === 'priority' ? 'Saving…' : 'Set priority'}
                </button>
              </form>
            </div>
          )}

          {/* Field Staff Actions */}
          {!closedNotice && isFieldStaff && (
            <div
              style={{
                padding: '12px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-glass)',
                background: 'var(--bg-surface)',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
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
                <h4
                  style={{
                    margin: 0,
                    fontSize: '0.74rem',
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                    color: 'var(--text-muted)',
                  }}
                >
                  Field verification ({user?.beatId || user?.rangeName || 'Beat'})
                </h4>
                <button
                  type="button"
                  className="vd-btn vd-btn-secondary"
                  disabled={busyAction !== null || detail.state === 'VERIFYING'}
                  onClick={() => void handleOnMyWay()}
                >
                  <Navigation size={15} strokeWidth={1.75} />
                  {detail.state === 'VERIFYING'
                    ? t('verifying')
                    : busyAction === 'verifying'
                    ? 'Updating…'
                    : t('onMyWay')}
                </button>
              </div>

              {detail.family === 'WATER' && (
                <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--amber-warning)' }}>
                  {t('waterPrivacyNotice')}
                </p>
              )}

              <input
                type="text"
                aria-label="Field verification note"
                placeholder={t('notePlaceholder')}
                value={verdictNote}
                maxLength={300}
                onChange={(e) => setVerdictNote(e.target.value)}
                className="vd-input"
                style={{ width: '100%', height: '38px' }}
              />

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {detail.family === 'FIRE' ? (
                  <>
                    <button
                      type="button"
                      className="vd-btn vd-btn-destructive"
                      disabled={busyAction !== null}
                      onClick={() => void handleSubmitVerdict('FIRE')}
                    >
                      {t('fire')}
                    </button>
                    <button
                      type="button"
                      className="vd-btn vd-btn-primary"
                      disabled={busyAction !== null}
                      onClick={() => void handleSubmitVerdict('NO_FIRE')}
                    >
                      {t('noFire')}
                    </button>
                    <button
                      type="button"
                      className="vd-btn vd-btn-secondary"
                      disabled={busyAction !== null}
                      onClick={() => void handleSubmitVerdict('CANNOT_REACH')}
                    >
                      {t('cantReach')}
                    </button>
                  </>
                ) : detail.type === 'dry_season_stress' ? (
              (() => {
                const comps = (detailsObj.components ?? {}) as Partial<StressComponents>;
                const forecast = (detailsObj.forecast ?? null) as StressForecast | null;
                const cellId =
                  typeof detailsObj.cellId === 'string'
                    ? detailsObj.cellId
                    : detail.cellId ?? detail.id;
                const period =
                  typeof detailsObj.period === 'string' ? detailsObj.period : '—';
                const driver = getTopStressDriver(comps);
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '0.82rem' }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px' }}>
                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>1 km Cell</div>
                        <div className="vd-mono" style={{ fontWeight: 600 }}>{cellId}</div>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Period</div>
                        <div className="vd-mono" style={{ fontWeight: 600 }}>{period}</div>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Main driver</div>
                        <div style={{ fontWeight: 600 }}>{driver}</div>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px' }}>
                      {(['ndmi', 'rain', 'lst', 'water'] as const).map((key) => {
                        const val = comps[key] ?? null;
                        return (
                          <div key={key}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem' }}>
                              <span>{STRESS_COMPONENT_LABELS[key]}</span>
                              <span className="vd-mono" style={{ color: 'var(--text-muted)' }}>
                                {val === null || val === undefined
                                  ? 'no open water'
                                  : `${Math.round(val * 100)}%`}
                              </span>
                            </div>
                            {val !== null && val !== undefined && (
                              <div style={{ height: '5px', borderRadius: '3px', background: 'var(--bg-subtle)', overflow: 'hidden', marginTop: '3px' }}>
                                <div style={{ height: '100%', width: `${Math.round(val * 100)}%`, background: 'var(--amber-warning)' }} />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {forecast !== null && (
                      <div style={{ paddingTop: '6px', borderTop: '1px solid var(--border-glass)', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        Next period forecast: Water loss{' '}
                        <strong className="vd-mono">{Math.round(forecast.waterLossNext * 100)}%</strong> · Fire chance{' '}
                        <strong className="vd-mono">{Math.round(forecast.fireProbNext * 100)}%</strong>
                      </div>
                    )}
                  </div>
                );
              })()
            ) : (
                  <>
                    <button
                      type="button"
                      className="vd-btn vd-btn-destructive"
                      disabled={busyAction !== null}
                      onClick={() => void handleSubmitVerdict('DRY')}
                    >
                      {t('dry')}
                    </button>
                    <button
                      type="button"
                      className="vd-btn vd-btn-secondary"
                      disabled={busyAction !== null}
                      onClick={() => void handleSubmitVerdict('LOW')}
                    >
                      {t('low')}
                    </button>
                    <button
                      type="button"
                      className="vd-btn vd-btn-primary"
                      disabled={busyAction !== null}
                      onClick={() => void handleSubmitVerdict('OK')}
                    >
                      {t('ok')}
                    </button>
                  </>
                )}
              </div>

              <div style={{ borderTop: '1px solid var(--border-glass)', paddingTop: '10px' }}>
                <FieldAttachmentCapture
                  eventId={detail.id}
                  verdictClientId={lastVerdictClientId}
                  onAttachmentDone={(queuedOffline) => {
                    if (queuedOffline) {
                      setActionSuccess(t('queuedOffline'));
                    } else {
                      setActionSuccess('Attachment uploaded.');
                      void loadDetail(detail.id);
                      onEventUpdated();
                    }
                  }}
                />
              </div>
            </div>
          )}

          {/* Attachments */}
          <EventAttachmentsList attachments={detail.attachments ?? []} />

          {/* Verdicts list */}
          <div>
            <h4
              style={{
                margin: '0 0 8px',
                fontSize: '0.74rem',
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
                color: 'var(--text-muted)',
              }}
            >
              Field verdicts ({detail.verdicts.length})
            </h4>
            {detail.verdicts.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                No field verdicts submitted yet.
              </p>
            ) : detail.type === 'dry_season_stress' ? (
              (() => {
                const comps = (detailsObj.components ?? {}) as Partial<StressComponents>;
                const forecast = (detailsObj.forecast ?? null) as StressForecast | null;
                const cellId =
                  typeof detailsObj.cellId === 'string'
                    ? detailsObj.cellId
                    : detail.cellId ?? detail.id;
                const period =
                  typeof detailsObj.period === 'string' ? detailsObj.period : '—';
                const driver = getTopStressDriver(comps);
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '0.82rem' }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px' }}>
                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>1 km Cell</div>
                        <div className="vd-mono" style={{ fontWeight: 600 }}>{cellId}</div>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Period</div>
                        <div className="vd-mono" style={{ fontWeight: 600 }}>{period}</div>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Main driver</div>
                        <div style={{ fontWeight: 600 }}>{driver}</div>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px' }}>
                      {(['ndmi', 'rain', 'lst', 'water'] as const).map((key) => {
                        const val = comps[key] ?? null;
                        return (
                          <div key={key}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem' }}>
                              <span>{STRESS_COMPONENT_LABELS[key]}</span>
                              <span className="vd-mono" style={{ color: 'var(--text-muted)' }}>
                                {val === null || val === undefined
                                  ? 'no open water'
                                  : `${Math.round(val * 100)}%`}
                              </span>
                            </div>
                            {val !== null && val !== undefined && (
                              <div style={{ height: '5px', borderRadius: '3px', background: 'var(--bg-subtle)', overflow: 'hidden', marginTop: '3px' }}>
                                <div style={{ height: '100%', width: `${Math.round(val * 100)}%`, background: 'var(--amber-warning)' }} />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {forecast !== null && (
                      <div style={{ paddingTop: '6px', borderTop: '1px solid var(--border-glass)', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        Next period forecast: Water loss{' '}
                        <strong className="vd-mono">{Math.round(forecast.waterLossNext * 100)}%</strong> · Fire chance{' '}
                        <strong className="vd-mono">{Math.round(forecast.fireProbNext * 100)}%</strong>
                      </div>
                    )}
                  </div>
                );
              })()
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {detail.verdicts.map((v) => (
                  <div
                    key={v.id}
                    style={{
                      padding: '8px 10px',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-glass)',
                      background: 'var(--bg-surface)',
                      fontSize: '0.8rem',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: '8px',
                        fontWeight: 600,
                      }}
                    >
                      <span>
                        {v.verdict} · {v.username}
                      </span>
                      <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                        {formatDateTime(v.at)}
                      </span>
                    </div>
                    {v.note && (
                      <div style={{ marginTop: '4px', color: 'var(--text-muted)' }}>
                        {v.note}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* History timeline */}
          <div>
            <h4
              style={{
                margin: '0 0 8px',
                fontSize: '0.74rem',
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
                color: 'var(--text-muted)',
              }}
            >
              History ({detail.history.length})
            </h4>
            {detail.history.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                No audit history entries.
              </p>
            ) : detail.type === 'dry_season_stress' ? (
              (() => {
                const comps = (detailsObj.components ?? {}) as Partial<StressComponents>;
                const forecast = (detailsObj.forecast ?? null) as StressForecast | null;
                const cellId =
                  typeof detailsObj.cellId === 'string'
                    ? detailsObj.cellId
                    : detail.cellId ?? detail.id;
                const period =
                  typeof detailsObj.period === 'string' ? detailsObj.period : '—';
                const driver = getTopStressDriver(comps);
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '0.82rem' }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px' }}>
                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>1 km Cell</div>
                        <div className="vd-mono" style={{ fontWeight: 600 }}>{cellId}</div>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Period</div>
                        <div className="vd-mono" style={{ fontWeight: 600 }}>{period}</div>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Main driver</div>
                        <div style={{ fontWeight: 600 }}>{driver}</div>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px' }}>
                      {(['ndmi', 'rain', 'lst', 'water'] as const).map((key) => {
                        const val = comps[key] ?? null;
                        return (
                          <div key={key}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem' }}>
                              <span>{STRESS_COMPONENT_LABELS[key]}</span>
                              <span className="vd-mono" style={{ color: 'var(--text-muted)' }}>
                                {val === null || val === undefined
                                  ? 'no open water'
                                  : `${Math.round(val * 100)}%`}
                              </span>
                            </div>
                            {val !== null && val !== undefined && (
                              <div style={{ height: '5px', borderRadius: '3px', background: 'var(--bg-subtle)', overflow: 'hidden', marginTop: '3px' }}>
                                <div style={{ height: '100%', width: `${Math.round(val * 100)}%`, background: 'var(--amber-warning)' }} />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {forecast !== null && (
                      <div style={{ paddingTop: '6px', borderTop: '1px solid var(--border-glass)', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        Next period forecast: Water loss{' '}
                        <strong className="vd-mono">{Math.round(forecast.waterLossNext * 100)}%</strong> · Fire chance{' '}
                        <strong className="vd-mono">{Math.round(forecast.fireProbNext * 100)}%</strong>
                      </div>
                    )}
                  </div>
                );
              })()
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {detail.history.map((h, idx) => (
                  <div
                    key={`${h.at}-${h.action}-${idx}`}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '8px',
                      fontSize: '0.78rem',
                      color: 'var(--text-main)',
                    }}
                  >
                    <Clock
                      size={13}
                      strokeWidth={1.75}
                      style={{ color: 'var(--text-muted)', marginTop: '2px', flexShrink: 0 }}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ fontWeight: 600 }}>{h.action}</span>
                      {h.username ? ` · ${h.username}` : ''}
                      {h.detail ? ` — ${h.detail}` : ''}
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                        {formatDateTime(h.at)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      ) : null}
    </aside>
  );
};
