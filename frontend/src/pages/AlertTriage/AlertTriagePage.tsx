import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  PlusCircle,
  Truck,
  X,
} from 'lucide-react';
import { PageHeader } from '../../components/ui/PageHeader';
import { StatusDot } from '../../components/ui/StatusDot';
import { SkeletonCard } from '../../components/ui/Skeleton';
import { useAuth } from '../../contexts/AuthContext';
import { MlDataState } from '../../hooks/useMlData';
import { usePrefersReducedMotion } from '../../hooks/useMotion';
import { createIncident, fetchIncidents } from '../../services/incidentService';
import { EmergencyIncident } from '../../types/incident';
import { VerifiedAlert } from '../../types/ml';
import { ALERT_LABEL_META, toPercent } from '../../utils/mlFormatting';

interface AlertTriagePageProps {
  mlData: MlDataState;
  incidentsVersion: number;
  onIncidentCreated: () => void;
  onOpenDispatch: (incident: EmergencyIncident) => void;
  onAskFieldStaff: (alertId: string) => void;
}

const LABEL_RANK: Record<VerifiedAlert['label'], number> = {
  verified: 0,
  uncertain: 1,
  likely_false: 2,
};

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
  onAskFieldStaff,
}) => {
  const { user } = useAuth();
  const reducedMotion = usePrefersReducedMotion();

  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => new Set());
  const [creatingId, setCreatingId] = useState<string | null>(null);
  const [createdNotice, setCreatedNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [incidents, setIncidents] = useState<EmergencyIncident[]>([]);
  const [highlightedIncidents, setHighlightedIncidents] = useState<Set<string>>(() => new Set());

  const cardRefs = useRef<Record<string, HTMLElement | null>>({});
  const prevBoardColRef = useRef<Record<string, 'ACTIVE' | 'DISPATCHED' | 'CONTAINED'>>({});
  const boardInitializedRef = useRef(false);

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

  const sortedAlerts = useMemo(() => {
    return [...mlData.seasonAlerts]
      .filter((a) => !dismissedIds.has(a.id))
      .sort((a, b) => {
        const rankDiff = LABEL_RANK[a.label] - LABEL_RANK[b.label];
        if (rankDiff !== 0) return rankDiff;
        return b.p_fire - a.p_fire;
      })
      .slice(0, 30);
  }, [mlData.seasonAlerts, dismissedIds]);

  const animateAlertOut = (alertId: string, onDone: () => void) => {
    const el = cardRefs.current[alertId];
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

  const handleDismiss = (alertId: string) => {
    animateAlertOut(alertId, () => {
      setDismissedIds((prev) => {
        const next = new Set(prev);
        next.add(alertId);
        return next;
      });
    });
  };

  const handleCreateIncident = async (alert: VerifiedAlert) => {
    setCreatingId(alert.id);
    setActionError(null);
    setCreatedNotice(null);
    const rangeSegment = user?.rangeName || 'Core Range';
    const sector = `${alert.reserve} TR - ${rangeSegment} - Forest Alert`;
    try {
      const created = await createIncident({
        codeName: `${alert.reserve.slice(0, 4).toUpperCase()}-${alert.id.slice(-4)}`,
        title: `Satellite Fire Alert (${alert.source}) in ${rangeSegment}`,
        severity: alert.p_fire >= 0.75 ? 'CRITICAL' : alert.p_fire >= 0.5 ? 'WARNING' : 'MODERATE',
        location: {
          lat: alert.lat,
          lng: alert.lng,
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
      });
      setCreatedNotice(`Created incident ${created.codeName} (${created.id})`);
      animateAlertOut(alert.id, () => {
        setDismissedIds((prev) => {
          const next = new Set(prev);
          next.add(alert.id);
          return next;
        });
        onIncidentCreated();
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to create incident.');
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
        subtitle="Verified alerts ranked first. Create an incident, ask field staff to check, or dismiss locally."
        actions={
          <StatusDot
            label={`${mlData.seasonAlerts.filter((a) => a.label === 'verified').length} verified in season`}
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

      {actionError && (
        <div role="alert" className="vd-surface" style={{ padding: '10px 14px', borderColor: 'var(--rose-danger)', background: 'var(--rose-tint)', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem', fontWeight: 600 }}>
          <AlertTriangle size={16} strokeWidth={1.75} color="var(--rose-danger)" aria-hidden="true" />
          <span>{actionError}</span>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '24px', alignItems: 'start' }}>
        {/* Left: Alert Triage Cards */}
        <section style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <h3 style={{ fontSize: '0.96rem', fontWeight: 700, margin: 0 }}>
            Incoming Satellite Alerts ({sortedAlerts.length})
          </h3>

          {mlData.alertsLoading ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <SkeletonCard lines={4} minHeight={132} />
              <SkeletonCard lines={4} minHeight={132} />
              <SkeletonCard lines={4} minHeight={132} />
            </div>
          ) : sortedAlerts.length === 0 ? (
            <div className="vd-surface" style={{ padding: '20px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
              <span>No alerts pending triage for this season.</span>
              {dismissedIds.size > 0 && (
                <button type="button" onClick={() => setDismissedIds(new Set())} className="vd-btn vd-btn-secondary">
                  Restore dismissed
                </button>
              )}
            </div>
          ) : (
            sortedAlerts.map((alert) => {
              const meta = ALERT_LABEL_META[alert.label];
              const tone = alert.label === 'verified' ? 'fire' : alert.label === 'uncertain' ? 'warning' : 'neutral';
              return (
                <article
                  key={alert.id}
                  ref={(el) => {
                    cardRefs.current[alert.id] = el;
                  }}
                  className="vd-surface"
                  style={{
                    padding: '16px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                    borderLeft: `3px solid ${meta.color}`,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <strong className="vd-mono" style={{ fontSize: '0.86rem' }}>
                        {alert.id}
                      </strong>
                      <StatusDot label={meta.text.replace('_', ' ')} tone={tone} />
                    </div>
                    <span className="vd-mono" style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      {alert.date} · {alert.reserve}
                    </span>
                  </div>

                  <div style={{ fontSize: '0.86rem', fontWeight: 600 }}>
                    Probability:{' '}
                    <span style={{ color: meta.color, fontVariantNumeric: 'tabular-nums' }}>
                      {toPercent(alert.p_fire)}%
                    </span>{' '}
                    <span className="vd-mono" style={{ fontWeight: 400, color: 'var(--text-muted)', fontSize: '0.78rem' }}>
                      [{toPercent(alert.ci_low)}–{toPercent(alert.ci_high)}%]
                    </span>
                  </div>

                  <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                    {alert.top_reasons.map((reason, idx) => (
                      <li key={idx}>{reason}</li>
                    ))}
                  </ul>

                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', paddingTop: '4px' }}>
                    <button
                      type="button"
                      disabled={creatingId === alert.id}
                      onClick={() => handleCreateIncident(alert)}
                      className="vd-btn vd-btn-primary"
                    >
                      <PlusCircle size={16} strokeWidth={1.75} aria-hidden="true" />
                      <span>{creatingId === alert.id ? 'Creating...' : 'Create incident'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onAskFieldStaff(alert.id)}
                      className="vd-btn vd-btn-secondary"
                    >
                      <ClipboardCheck size={16} strokeWidth={1.75} aria-hidden="true" />
                      <span>Ask field staff to check</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDismiss(alert.id)}
                      className="vd-btn vd-btn-secondary"
                    >
                      <X size={16} strokeWidth={1.75} aria-hidden="true" />
                      <span>Dismiss</span>
                    </button>
                  </div>
                </article>
              );
            })
          )}
        </section>

        {/* Right: 3-column Dispatch Board */}
        <section className="vd-surface" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <h3 style={{ fontSize: '0.96rem', fontWeight: 700, margin: 0 }}>
            Dispatch Board (Active → Dispatched → Contained)
          </h3>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' }}>
            {(
              [
                { title: 'Active', items: activeCol, tone: 'fire', canDispatch: true },
                { title: 'Dispatched', items: dispatchedCol, tone: 'warning', canDispatch: true },
                { title: 'Contained', items: containedCol, tone: 'forest', canDispatch: false },
              ] as const
            ).map((col) => (
              <div
                key={col.title}
                style={{
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border-glass)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '10px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <StatusDot label={col.title} tone={col.tone} />
                  <span className="vd-mono" style={{ fontSize: '0.78rem', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                    {col.items.length}
                  </span>
                </div>
                {col.items.length === 0 ? (
                  <span style={{ fontSize: '0.76rem', color: 'var(--text-dim)' }}>No incidents</span>
                ) : (
                  col.items.map((inc) => {
                    const isHighlighted = highlightedIncidents.has(inc.id);
                    return (
                      <div
                        key={inc.id}
                        className={isHighlighted ? 'vd-row-new vd-why-panel-enter' : undefined}
                        style={{
                          background: 'var(--bg-surface)',
                          border: `1px solid ${isHighlighted ? 'var(--emerald-primary)' : 'var(--border-glass)'}`,
                          borderRadius: 'var(--radius-sm)',
                          padding: '10px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '6px',
                          fontSize: '0.78rem',
                        }}
                      >
                        <strong className="vd-mono" style={{ color: 'var(--text-main)' }}>{inc.codeName}</strong>
                        <span style={{ color: 'var(--text-muted)', fontSize: '0.74rem' }}>
                          {inc.location.sector}
                        </span>
                        {col.canDispatch && (
                          <button
                            type="button"
                            onClick={() => onOpenDispatch(inc)}
                            className="vd-btn vd-btn-primary"
                            style={{ minHeight: '32px', fontSize: '0.76rem' }}
                          >
                            <Truck size={15} strokeWidth={1.75} aria-hidden="true" />
                            <span>Dispatch</span>
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
