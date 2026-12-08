import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Flame,
  PlusCircle,
  Truck,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { MlDataState } from '../../hooks/useMlData';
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

export const AlertTriagePage: React.FC<AlertTriagePageProps> = ({
  mlData,
  incidentsVersion,
  onIncidentCreated,
  onOpenDispatch,
  onAskFieldStaff,
}) => {
  const { user } = useAuth();
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => new Set());
  const [creatingId, setCreatingId] = useState<string | null>(null);
  const [createdNotice, setCreatedNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [incidents, setIncidents] = useState<EmergencyIncident[]>([]);

  useEffect(() => {
    fetchIncidents()
      .then(setIncidents)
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
      onIncidentCreated();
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div className="glass-panel" style={{ padding: '18px 20px', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
        <div>
          <h2 style={{ fontSize: '1.25rem', fontWeight: 800, margin: 0 }}>
            Alert Triage &amp; Dispatch Board
          </h2>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: '2px 0 0' }}>
            Verified alerts ranked first · Create an incident, ask field staff to check, or dismiss locally
          </p>
        </div>
        <span className="badge badge-critical">
          {mlData.seasonAlerts.filter((a) => a.label === 'verified').length} verified in season
        </span>
      </div>

      {createdNotice && (
        <div role="status" className="glass-panel" style={{ padding: '10px 14px', borderColor: 'var(--emerald-primary)', background: 'var(--emerald-glow)', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem', fontWeight: 700, color: 'var(--emerald-primary)' }}>
          <CheckCircle2 size={16} />
          <span>{createdNotice}</span>
        </div>
      )}

      {actionError && (
        <div role="alert" className="glass-panel" style={{ padding: '10px 14px', borderColor: 'var(--rose-danger)', background: 'var(--rose-glow)', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem', fontWeight: 600 }}>
          <AlertTriangle size={16} color="var(--rose-danger)" />
          <span>{actionError}</span>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '20px', alignItems: 'start' }}>
        {/* Left: Alert Triage Cards */}
        <section style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <h3 style={{ fontSize: '0.98rem', fontWeight: 700, margin: 0 }}>
            Incoming Satellite Alerts ({sortedAlerts.length})
          </h3>

          {mlData.alertsLoading ? (
            <div className="glass-panel" style={{ padding: '20px', display: 'flex', alignItems: 'center', gap: '10px' }}>
              <progress aria-label="Loading alerts" />
              <span style={{ color: 'var(--text-muted)' }}>Loading alerts...</span>
            </div>
          ) : sortedAlerts.length === 0 ? (
            <div className="glass-panel" style={{ padding: '20px', color: 'var(--text-muted)' }}>
              No alerts pending triage for this season.
            </div>
          ) : (
            sortedAlerts.map((alert) => {
              const meta = ALERT_LABEL_META[alert.label];
              return (
                <article
                  key={alert.id}
                  className="glass-panel"
                  style={{
                    padding: '16px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                    borderLeft: `4px solid ${meta.color}`,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <Flame size={16} color={meta.color} />
                      <strong style={{ fontFamily: 'var(--font-mono)', fontSize: '0.88rem' }}>
                        {alert.id}
                      </strong>
                      <span className={meta.badgeClass}>{meta.text.replace('_', ' ')}</span>
                    </div>
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                      {alert.date} · {alert.reserve}
                    </span>
                  </div>

                  <div style={{ fontSize: '0.86rem', fontWeight: 700 }}>
                    Probability: <span style={{ color: meta.color }}>{toPercent(alert.p_fire)}%</span>{' '}
                    <span style={{ fontWeight: 500, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', fontSize: '0.78rem' }}>
                      [{toPercent(alert.ci_low)}–{toPercent(alert.ci_high)}%]
                    </span>
                  </div>

                  <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    {alert.top_reasons.map((reason, idx) => (
                      <li key={idx}>{reason}</li>
                    ))}
                  </ul>

                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', paddingTop: '4px' }}>
                    <button
                      type="button"
                      disabled={creatingId === alert.id}
                      onClick={() => handleCreateIncident(alert)}
                      className="btn-primary"
                      style={{ fontSize: '0.75rem', padding: '6px 10px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                    >
                      <PlusCircle size={13} />
                      <span>{creatingId === alert.id ? 'Creating...' : 'Create incident'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onAskFieldStaff(alert.id)}
                      style={{
                        padding: '6px 10px',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--cyan-ai)',
                        background: 'var(--cyan-glow)',
                        color: 'var(--cyan-ai)',
                        fontSize: '0.75rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                      }}
                    >
                      <ClipboardCheck size={13} />
                      <span>Ask field staff to check</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setDismissedIds((prev) => {
                          const next = new Set(prev);
                          next.add(alert.id);
                          return next;
                        })
                      }
                      style={{
                        padding: '6px 10px',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border-glass)',
                        background: 'var(--bg-surface)',
                        color: 'var(--text-muted)',
                        fontSize: '0.75rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                      }}
                    >
                      <X size={13} />
                      <span>Dismiss</span>
                    </button>
                  </div>
                </article>
              );
            })
          )}
        </section>

        {/* Right: 3-column Dispatch Board */}
        <section className="glass-panel" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <h3 style={{ fontSize: '0.98rem', fontWeight: 700, margin: 0 }}>
            Dispatch Board (Active → Dispatched → Contained)
          </h3>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' }}>
            {(
              [
                { title: 'Active', items: activeCol, color: 'var(--rose-danger)', canDispatch: true },
                { title: 'Dispatched', items: dispatchedCol, color: 'var(--amber-warning)', canDispatch: true },
                { title: 'Contained', items: containedCol, color: 'var(--emerald-primary)', canDispatch: false },
              ] as const
            ).map((col) => (
              <div
                key={col.title}
                style={{
                  background: 'var(--bg-subtle)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '10px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.78rem', fontWeight: 800, color: col.color }}>
                  <span>{col.title}</span>
                  <span>{col.items.length}</span>
                </div>
                {col.items.length === 0 ? (
                  <span style={{ fontSize: '0.74rem', color: 'var(--text-dim)' }}>None</span>
                ) : (
                  col.items.map((inc) => (
                    <div
                      key={inc.id}
                      style={{
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border-glass)',
                        borderRadius: 'var(--radius-sm)',
                        padding: '8px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                        fontSize: '0.75rem',
                      }}
                    >
                      <strong style={{ color: 'var(--text-main)' }}>{inc.codeName}</strong>
                      <span style={{ color: 'var(--text-muted)', fontSize: '0.7rem' }}>
                        {inc.location.sector}
                      </span>
                      {col.canDispatch && (
                        <button
                          type="button"
                          onClick={() => onOpenDispatch(inc)}
                          className="btn-primary"
                          style={{ fontSize: '0.7rem', padding: '4px 8px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}
                        >
                          <Truck size={12} /> Dispatch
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
