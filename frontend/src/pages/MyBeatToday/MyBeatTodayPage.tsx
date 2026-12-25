import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Check,
  Flame,
  Play,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useModules } from '../../contexts/ModulesContext';
import { MlDataState } from '../../hooks/useMlData';
import { createFieldReport } from '../../services/fieldService';
import {
  fetchEvents,
  fetchStressSummary,
  getLastCachedEvents,
  postEventVerdict,
} from '../../services/eventsService';
import { ApiError, NetworkOfflineError } from '../../services/apiClient';
import { enqueueVerdict, subscribeOutbox } from '../../services/offlineOutbox';
import {
  translateDaysToDry,
  translatePatrolStatus,
  translateStressDriver,
  translateVerdict,
  useFieldI18n,
} from '../../i18n/useFieldI18n';
import { listPatrols, updatePatrol } from '../../services/patrolService';
import { FireVerdict, WaterVerdict } from '../../types/auth';
import type { InboxEvent, StressSummaryRow } from '../../types/events';
import { Patrol } from '../../types/patrol';
import { formatStressDriver } from '../../utils/stressFormatting';
import { PageHeader } from '../../components/ui/PageHeader';
import { StatusDot } from '../../components/ui/StatusDot';
import { AnimatedCheck } from '../../components/ui/AnimatedCheck';
import { SkeletonCard } from '../../components/ui/Skeleton';
import { EventProvenanceChips } from '../../components/inbox/EventProvenanceChips';
import { FieldAttachmentCapture } from '../../components/inbox/FieldAttachmentCapture';

function formatElapsed(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

interface MyBeatTodayPageProps {
  mlData: MlDataState;
}

export const MyBeatTodayPage: React.FC<MyBeatTodayPageProps> = ({ mlData }) => {
  const { user } = useAuth();
  const { hasWidget } = useModules();
  const showStressBeat = hasWidget('stress-beat');
  const { t } = useFieldI18n();
  const [stressRow, setStressRow] = useState<StressSummaryRow | null>(null);
  const [patrols, setPatrols] = useState<Patrol[]>([]);
  const [patrolsLoading, setPatrolsLoading] = useState<boolean>(true);
  const [patrolError, setPatrolError] = useState<string | null>(null);
  const [updatingPatrolId, setUpdatingPatrolId] = useState<string | null>(null);

  const [openFireEvents, setOpenFireEvents] = useState<InboxEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState<boolean>(true);
  const [eventsOfflineEmpty, setEventsOfflineEmpty] = useState<boolean>(false);
  const [offlineUpdatedAt, setOfflineUpdatedAt] = useState<string | null>(null);
  const [alertStatus, setAlertStatus] = useState<
    Record<string, { text: string; queued: boolean }>
  >({});
  const [verdictClientIds, setVerdictClientIds] = useState<Record<string, string>>({});
  const [attachmentStatus, setAttachmentStatus] = useState<Record<string, string>>({});
  const [alertSubmitError, setAlertSubmitError] = useState<string | null>(null);

  const [selectedCellId, setSelectedCellId] = useState<string>('');
  const [waterNote, setWaterNote] = useState<string>('');
  const [waterSubmitting, setWaterSubmitting] = useState<boolean>(false);
  const [waterSuccess, setWaterSuccess] = useState<string | null>(null);
  const [waterError, setWaterError] = useState<string | null>(null);
  const [activeStartedAt, setActiveStartedAt] = useState<Record<string, number>>({});
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const hasActivePatrol = patrols.some((p) => p.status === 'ACTIVE');
  useEffect(() => {
    if (!hasActivePatrol) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasActivePatrol]);

  const loadMyPatrols = () => {
    setPatrolsLoading(true);
    setPatrolError(null);
    listPatrols()
      .then((list) => {
        setPatrols(list);
        setPatrolsLoading(false);
      })
      .catch((err: unknown) => {
        setPatrolError(err instanceof Error ? err.message : t('patrolLoadError'));
        setPatrolsLoading(false);
      });
  };

  const loadOpenEvents = useCallback(() => {
    setEventsLoading(true);
    setEventsOfflineEmpty(false);
    fetchEvents({ family: 'FIRE', state: 'open', limit: 20 })
      .then(async (res) => {
        setOpenFireEvents(res.items);
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          const cached = await getLastCachedEvents();
          setOfflineUpdatedAt(cached?.savedAt ?? new Date().toISOString());
        } else {
          setOfflineUpdatedAt(null);
        }
      })
      .catch((err) => {
        setOpenFireEvents([]);
        if (err instanceof NetworkOfflineError) {
          setEventsOfflineEmpty(true);
        }
      })
      .finally(() => setEventsLoading(false));
  }, []);

  useEffect(() => {
    loadMyPatrols();
    loadOpenEvents();

    if (showStressBeat) {
      fetchStressSummary(user?.reserve ?? undefined)
        .then((rows) => setStressRow(rows[0] ?? null))
        .catch(() => undefined);
    }
  }, [user?.id, user?.reserve, showStressBeat, loadOpenEvents]);

  const queuedVerdictsRef = useRef<Map<string, FireVerdict>>(new Map());
  const queuedAttachmentsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const unsub = subscribeOutbox((snap) => {
      const uid = user?.id;
      if (!uid) return;
      const myItems = snap.items.filter((i) => i.userId === uid);
      for (const item of myItems) {
        if (item.kind === 'VERDICT') {
          queuedVerdictsRef.current.set(item.eventId, item.verdict as FireVerdict);
        } else if (item.kind === 'ATTACHMENT') {
          queuedAttachmentsRef.current.add(item.eventId);
        }
      }

      if (snap.flushing) return;

      const activeVerdictEvents = new Set(
        myItems.filter((i) => i.kind === 'VERDICT').map((i) => i.eventId)
      );
      const activeAttachmentEvents = new Set(
        myItems.filter((i) => i.kind === 'ATTACHMENT').map((i) => i.eventId)
      );
      let anySynced = false;

      for (const [evId, verdict] of Array.from(queuedVerdictsRef.current.entries())) {
        if (!activeVerdictEvents.has(evId)) {
          queuedVerdictsRef.current.delete(evId);
          const dropped = snap.dropped.find((d) => d.eventId === evId && d.kind === 'VERDICT');
          if (dropped) {
            setAlertStatus((prev) => ({
              ...prev,
              [evId]: { text: `${t('notSent')}: ${dropped.reason}`, queued: true },
            }));
          } else {
            setAlertStatus((prev) => ({
              ...prev,
              [evId]: { text: translateVerdict(t, verdict), queued: false },
            }));
            anySynced = true;
          }
        }
      }

      for (const evId of Array.from(queuedAttachmentsRef.current.values())) {
        if (!activeAttachmentEvents.has(evId)) {
          queuedAttachmentsRef.current.delete(evId);
          const dropped = snap.dropped.find((d) => d.eventId === evId && d.kind === 'ATTACHMENT');
          if (dropped) {
            setAttachmentStatus((prev) => ({
              ...prev,
              [evId]: `${t('notSent')}: ${dropped.reason}`,
            }));
          } else {
            setAttachmentStatus((prev) => ({
              ...prev,
              [evId]: t('attachmentUploaded'),
            }));
            anySynced = true;
          }
        }
      }

      if (anySynced) {
        if (typeof navigator !== 'undefined' && navigator.onLine) {
          setOfflineUpdatedAt(null);
        }
        loadOpenEvents();
      }
    });
    return unsub;
  }, [user?.id, t, loadOpenEvents]);

  const waterCells = useMemo(() => {
    if (!mlData.waterGrid) return [];
    return mlData.waterGrid.features
      .filter((f) => !user?.reserve || f.properties.reserve === user.reserve)
      .map((f) => f.properties)
      .slice(0, 60);
  }, [mlData.waterGrid, user?.reserve]);

  useEffect(() => {
    if (!selectedCellId && waterCells.length > 0) {
      setSelectedCellId(waterCells[0].cell_id);
    }
  }, [waterCells, selectedCellId]);

  const handlePatrolStatus = async (patrolId: string, status: 'ACTIVE' | 'COMPLETED') => {
    setUpdatingPatrolId(patrolId);
    setPatrolError(null);
    try {
      const updated = await updatePatrol(patrolId, { status });
      setPatrols((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      if (status === 'ACTIVE') {
        setActiveStartedAt((prev) => ({ ...prev, [patrolId]: Date.now() }));
      }
    } catch (err) {
      setPatrolError(err instanceof Error ? err.message : t('patrolUpdateError'));
    } finally {
      setUpdatingPatrolId(null);
    }
  };

  const handleFireVerdict = async (eventId: string, verdict: FireVerdict) => {
    setAlertSubmitError(null);
    const clientId = verdictClientIds[eventId] ?? crypto.randomUUID();
    setVerdictClientIds((prev) => ({ ...prev, [eventId]: clientId }));
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await enqueueVerdict(eventId, verdict, '', clientId);
        setAlertStatus((prev) => ({
          ...prev,
          [eventId]: {
            text: `${translateVerdict(t, verdict)} · ${t('queuedOffline')}`,
            queued: true,
          },
        }));
        return;
      }
      await postEventVerdict(eventId, {
        verdict,
        note: '',
        clientId,
        offlineCreatedAt: null,
      });
      setAlertStatus((prev) => ({
        ...prev,
        [eventId]: { text: translateVerdict(t, verdict), queued: false },
      }));
    } catch (err) {
      if (err instanceof NetworkOfflineError) {
        await enqueueVerdict(eventId, verdict, '', clientId);
        setAlertStatus((prev) => ({
          ...prev,
          [eventId]: {
            text: `${translateVerdict(t, verdict)} · ${t('queuedOffline')}`,
            queued: true,
          },
        }));
      } else {
        setAlertSubmitError(
          err instanceof ApiError
            ? err.detail
            : err instanceof Error
            ? err.message
            : t('fireVerdictError')
        );
      }
    }
  };

  const handleWaterVerdict = async (verdict: WaterVerdict) => {
    if (!selectedCellId) return;
    setWaterSubmitting(true);
    setWaterError(null);
    setWaterSuccess(null);
    try {
      await createFieldReport({
        kind: 'WATER',
        cellId: selectedCellId,
        verdict,
        note: waterNote.trim(),
      });
      setWaterSuccess(`${t('reportedAs')} ${selectedCellId} · ${translateVerdict(t, verdict)}`);
      setWaterNote('');
    } catch (err) {
      setWaterError(err instanceof Error ? err.message : t('waterCheckError'));
    } finally {
      setWaterSubmitting(false);
    }
  };

  return (
    <div className="vd-page" style={{ maxWidth: '680px' }}>
      <PageHeader
        title={t('myBeatTitle')}
        subtitle={`${user?.reserve ?? t('reserveFallback')} · ${user?.rangeName ?? t('rangeFallback')} · ${user?.beatId ?? t('beatFallback')}`}
      />

      {showStressBeat && stressRow && (
        <div
          className="vd-surface"
          style={{
            padding: '10px 14px',
            fontSize: '0.82rem',
            color: 'var(--text-main)',
            display: 'flex',
            flexWrap: 'wrap',
            gap: '8px',
            alignItems: 'center',
          }}
        >
          <strong>{t('drySeasonStress')} ({stressRow.reserve}):</strong>
          <span className="vd-mono">{t('stressMean')} {stressRow.index.toFixed(2)}</span>
          <span>·</span>
          <span>
            {stressRow.severe} {t('stressSevere')}, {stressRow.high} {t('stressHighCells')}
          </span>
          <span>·</span>
          <span>{t('stressMainDriver')}: {translateStressDriver(t, formatStressDriver(stressRow.topComponent))}</span>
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

      {/* Section 1: My Patrols */}
      <section className="vd-surface" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <h3 style={{ fontSize: '0.96rem', fontWeight: 700, margin: 0 }}>{t('myPatrols')}</h3>

        {patrolError && (
          <div role="alert" style={{ padding: '10px', borderRadius: 'var(--radius-sm)', background: 'var(--rose-tint)', border: '1px solid var(--rose-danger)', fontSize: '0.84rem' }}>
            {patrolError}
          </div>
        )}

        {patrolsLoading ? (
          <SkeletonCard lines={3} minHeight={116} />
        ) : patrols.length === 0 ? (
          <p style={{ fontSize: '0.86rem', color: 'var(--text-muted)', margin: 0 }}>
            {t('noPatrols')}
          </p>
        ) : (
          patrols.map((patrol) => {
            const startedMs =
              activeStartedAt[patrol.id] ??
              (patrol.updatedAt ? Date.parse(patrol.updatedAt) : nowMs);
            const elapsedSec = Math.max(0, Math.floor((nowMs - startedMs) / 1000));
            return (
              <div
                key={patrol.id}
                style={{
                  padding: '14px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-glass)',
                  background: 'var(--bg-card)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: '0.96rem' }}>{patrol.name}</strong>
                  <StatusDot
                    label={translatePatrolStatus(t, patrol.status)}
                    tone={patrol.status === 'COMPLETED' ? 'forest' : patrol.status === 'ACTIVE' ? 'water' : 'warning'}
                  />
                </div>
                {patrol.status === 'ACTIVE' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', color: 'var(--cyan-ai)', fontWeight: 600 }}>
                      <span>{t('patrolInProgress')}</span>
                      <span className="vd-mono" style={{ fontVariantNumeric: 'tabular-nums' }}>
                        {formatElapsed(elapsedSec)}
                      </span>
                    </div>
                    <div style={{ height: '4px', borderRadius: '2px', background: 'var(--bg-subtle)', overflow: 'hidden' }}>
                      <div className="vd-skeleton" style={{ height: '100%', width: '100%' }} />
                    </div>
                  </div>
                )}
                {patrol.notes && (
                  <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', margin: 0 }}>{patrol.notes}</p>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <button
                    type="button"
                    disabled={patrol.status === 'ACTIVE' || updatingPatrolId === patrol.id}
                    title={patrol.status === 'ACTIVE' ? t('patrolAlreadyActive') : undefined}
                    onClick={() => handlePatrolStatus(patrol.id, 'ACTIVE')}
                    className="vd-btn vd-btn-primary"
                    style={{ minHeight: '44px' }}
                  >
                    <Play size={16} strokeWidth={1.75} aria-hidden="true" />
                    <span>{t('start')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={patrol.status === 'COMPLETED' || updatingPatrolId === patrol.id}
                    title={patrol.status === 'COMPLETED' ? t('patrolAlreadyCompleted') : undefined}
                    onClick={() => handlePatrolStatus(patrol.id, 'COMPLETED')}
                    className="vd-btn vd-btn-secondary"
                    style={{ minHeight: '44px' }}
                  >
                    <Check size={16} strokeWidth={1.75} aria-hidden="true" />
                    <span>{t('done')}</span>
                  </button>
                </div>
              </div>
            );
          })
        )}
      </section>

      {/* Section 2: Nearby Fire Alerts */}
      <section className="vd-surface" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <h3 style={{ fontSize: '0.96rem', fontWeight: 700, margin: 0 }}>
          {t('nearbyAlerts')} ({user?.reserve ?? t('reserveFallback')})
        </h3>

        {alertSubmitError && (
          <div role="alert" style={{ padding: '10px', borderRadius: 'var(--radius-sm)', background: 'var(--rose-tint)', border: '1px solid var(--rose-danger)', fontSize: '0.84rem' }}>
            {alertSubmitError}
          </div>
        )}

        {eventsLoading ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <SkeletonCard lines={2} minHeight={94} />
            <SkeletonCard lines={2} minHeight={94} />
          </div>
        ) : eventsOfflineEmpty ? (
          <p style={{ fontSize: '0.85rem', color: 'var(--amber-warning)', fontWeight: 600, margin: 0 }}>
            {t('offlineNoSavedData')}
          </p>
        ) : openFireEvents.length === 0 ? (
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>
            {t('noOpenEvents')}
          </p>
        ) : (
          openFireEvents.map((ev) => {
            const submitted = alertStatus[ev.id];
            const datePart = ev.observedAt.slice(0, 10);
            const parsedDate = new Date(`${datePart}T00:00:00Z`);
            const formattedDate = Number.isNaN(parsedDate.getTime())
              ? ev.observedAt
              : new Intl.DateTimeFormat('en-GB', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                  timeZone: 'UTC',
                }).format(parsedDate);
            return (
              <div
                key={ev.id}
                style={{
                  padding: '14px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-glass)',
                  background: 'var(--bg-card)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    <strong className="vd-mono" style={{ fontSize: '0.84rem' }}>
                      {ev.priority} · {ev.id}
                    </strong>
                    {ev.mergedCount > 0 && (
                      <span
                        className="vd-mono"
                        style={{
                          fontSize: '0.7rem',
                          padding: '1px 6px',
                          borderRadius: '4px',
                          background: 'var(--bg-subtle)',
                          color: 'var(--text-main)',
                        }}
                      >
                        +{ev.mergedCount} {t('mergedLabel')}
                      </span>
                    )}
                  </div>
                  <span className="vd-mono" style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    {formattedDate}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>{ev.title}</span>
                  <EventProvenanceChips
                    sourceId={ev.sourceId}
                    modelVersion={ev.modelVersion}
                    confidence={ev.confidence}
                    confidenceLow={ev.confidenceLow}
                    confidenceHigh={ev.confidenceHigh}
                    scored={ev.family === 'FIRE' ? ev.details?.scored : undefined}
                  />
                </div>

                {submitted ? (
                  <AnimatedCheck
                    label={
                      submitted.queued
                        ? submitted.text
                        : `${t('reportSent')} · ${submitted.text}`
                    }
                  />
                ) : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    <button
                      type="button"
                      onClick={() => handleFireVerdict(ev.id, 'FIRE')}
                      className="vd-btn vd-btn-destructive"
                      style={{ flex: '1 1 88px', minHeight: '44px' }}
                    >
                      <Flame size={16} strokeWidth={1.75} aria-hidden="true" />
                      <span>{t('fire')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleFireVerdict(ev.id, 'NO_FIRE')}
                      className="vd-btn vd-btn-primary"
                      style={{ flex: '1 1 96px', minHeight: '44px' }}
                    >
                      <Check size={16} strokeWidth={1.75} aria-hidden="true" />
                      <span>{t('noFire')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleFireVerdict(ev.id, 'CANNOT_REACH')}
                      className="vd-btn vd-btn-secondary"
                      style={{ flex: '1 1 112px', minHeight: '44px' }}
                    >
                      <Ban size={16} strokeWidth={1.75} aria-hidden="true" />
                      <span>{t('cantReach')}</span>
                    </button>
                  </div>
                )}

                <div style={{ borderTop: '1px solid var(--border-glass)', paddingTop: '8px' }}>
                  <FieldAttachmentCapture
                    eventId={ev.id}
                    verdictClientId={verdictClientIds[ev.id] ?? null}
                    onAttachmentDone={(queuedOffline) => {
                      setAttachmentStatus((prev) => ({
                        ...prev,
                        [ev.id]: queuedOffline ? t('queuedOffline') : t('attachmentUploaded'),
                      }));
                    }}
                  />
                  {attachmentStatus[ev.id] && (
                    <div style={{ marginTop: '6px', fontSize: '0.76rem', color: 'var(--emerald-primary)', fontWeight: 600 }}>
                      {attachmentStatus[ev.id]}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </section>

      {/* Section 3: Report Water (1 km cell only) */}
      <section className="vd-surface" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <h3 style={{ fontSize: '0.96rem', fontWeight: 700, margin: 0 }}>{t('reportWater')}</h3>

        <div
          style={{
            padding: '10px 12px',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--cyan-tint)',
            border: '1px solid var(--cyan-ai)',
            fontSize: '0.8rem',
            fontWeight: 600,
            color: 'var(--cyan-ai)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <AlertTriangle size={16} strokeWidth={1.75} aria-hidden="true" style={{ flexShrink: 0 }} />
          <span>{t('waterPrivacyNotice')}</span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <label htmlFor="beat-water-cell" style={{ fontSize: '0.8rem', fontWeight: 600 }}>
            {t('cellLabel')}
          </label>
          <select
            id="beat-water-cell"
            className="vd-select"
            style={{ minHeight: '44px', fontFamily: 'var(--font-mono)', maxWidth: '100%' }}
            value={selectedCellId}
            onChange={(e) => setSelectedCellId(e.target.value)}
          >
            {waterCells.map((cell) => (
              <option key={cell.cell_id} value={cell.cell_id}>
                {cell.cell_id} ({translateDaysToDry(t, cell.days_to_dry)})
              </option>
            ))}
          </select>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <label htmlFor="beat-water-note" style={{ fontSize: '0.8rem', fontWeight: 600 }}>
            {t('noteLabel')}
          </label>
          <input
            id="beat-water-note"
            value={waterNote}
            onChange={(e) => setWaterNote(e.target.value)}
            maxLength={500}
            placeholder={t('notePlaceholder')}
            className="vd-input"
            style={{ minHeight: '44px', width: '100%', boxSizing: 'border-box' }}
          />
        </div>

        {waterError && (
          <div role="alert" style={{ padding: '10px', borderRadius: 'var(--radius-sm)', background: 'var(--rose-tint)', border: '1px solid var(--rose-danger)', fontSize: '0.84rem' }}>
            {waterError}
          </div>
        )}

        {waterSuccess ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
            <AnimatedCheck label={`${t('reportSent')} · ${waterSuccess}`} />
            <button
              type="button"
              onClick={() => setWaterSuccess(null)}
              className="vd-btn vd-btn-secondary"
              style={{ minHeight: '44px' }}
            >
              {t('reportAnotherCell')}
            </button>
          </div>
        ) : (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          <button
            type="button"
            disabled={waterSubmitting || !selectedCellId}
            title={!selectedCellId ? t('selectCellFirst') : undefined}
            onClick={() => handleWaterVerdict('OK')}
            className="vd-btn vd-btn-primary"
            style={{ flex: '1 1 80px', minHeight: '44px' }}
          >
            {t('ok')}
          </button>
          <button
            type="button"
            disabled={waterSubmitting || !selectedCellId}
            title={!selectedCellId ? t('selectCellFirst') : undefined}
            onClick={() => handleWaterVerdict('LOW')}
            className="vd-btn vd-btn-secondary"
            style={{ flex: '1 1 80px', minHeight: '44px', borderColor: 'var(--amber-warning)', color: 'var(--amber-warning)' }}
          >
            {t('low')}
          </button>
          <button
            type="button"
            disabled={waterSubmitting || !selectedCellId}
            title={!selectedCellId ? t('selectCellFirst') : undefined}
            onClick={() => handleWaterVerdict('DRY')}
            className="vd-btn vd-btn-destructive"
            style={{ flex: '1 1 80px', minHeight: '44px' }}
          >
            {t('dry')}
          </button>
        </div>
        )}
      </section>
    </div>
  );
};
