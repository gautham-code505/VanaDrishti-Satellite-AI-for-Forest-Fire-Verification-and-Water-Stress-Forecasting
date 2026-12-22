import React, { useEffect, useMemo, useState } from 'react';
import { MapPin, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useModules } from '../../contexts/ModulesContext';
import { MlDataState } from '../../hooks/useMlData';
import { fetchIncidents, fetchUnits } from '../../services/incidentService';
import { fetchAuditLog } from '../../services/usersService';
import { fetchEvents, fetchStressSummary } from '../../services/eventsService';
import { loadVerifiedAlerts } from '../../services/mlData';
import type { InboxEvent, StressSummaryRow } from '../../types/events';
import { formatStressDriver } from '../../utils/stressFormatting';
import { AuditEntry } from '../../types/auth';
import { DispatchUnit, EmergencyIncident } from '../../types/incident';
import { VerifiedAlert } from '../../types/ml';
import { PageHeader } from '../../components/ui/PageHeader';
import { StatusDot } from '../../components/ui/StatusDot';
import { AlertWhyPanel } from '../../components/alerts/AlertWhyPanel';
import { VerifiedAlertsList } from '../../components/alerts/VerifiedAlertsList';
import { MetricCard } from '../../components/cards/MetricCard';
import { TacticalMap } from '../../components/maps/TacticalMap';

interface ReserveTodayPageProps {
  mlData: MlDataState;
  incidentsVersion: number;
  showWaterLayer: boolean;
  onToggleWaterLayer: (next: boolean) => void;
  highlightedCellId: string | null;
  onClearHighlightedCell: () => void;
  onOpenDispatch: (incident: EmergencyIncident) => void;
  externalSelectedAlert?: VerifiedAlert | null;
}

export const ReserveTodayPage: React.FC<ReserveTodayPageProps> = ({
  mlData,
  incidentsVersion,
  showWaterLayer,
  onToggleWaterLayer,
  highlightedCellId,
  onClearHighlightedCell,
  onOpenDispatch,
  externalSelectedAlert = null,
}) => {
  const { user, role } = useAuth();
  const { hasWidget } = useModules();
  const showStressSummary = hasWidget('stress-summary');
  const isViewer = role === 'VIEWER';

  const [incidents, setIncidents] = useState<EmergencyIncident[]>([]);
  const [selectedIncident, setSelectedIncident] = useState<EmergencyIncident | null>(null);
  const [units, setUnits] = useState<DispatchUnit[]>([]);
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [selectedAlert, setSelectedAlert] = useState<VerifiedAlert | null>(null);
  const [openEvents, setOpenEvents] = useState<InboxEvent[]>([]);
  const [seasonEvents, setSeasonEvents] = useState<InboxEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState<boolean>(true);
  const [stressSummary, setStressSummary] = useState<StressSummaryRow[]>([]);
  const [stressSummaryOfflineEmpty, setStressSummaryOfflineEmpty] = useState<boolean>(false);
  const [alerts2025, setAlerts2025] = useState<VerifiedAlert[]>([]);
  const [alerts2025Loading, setAlerts2025Loading] = useState<boolean>(true);
  const [alerts2025Error, setAlerts2025Error] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setAlerts2025Loading(true);
    setAlerts2025Error(null);
    loadVerifiedAlerts({ from: '2025-01-01', to: '2025-12-31' })
      .then((list) => {
        if (!cancelled) setAlerts2025(list);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setAlerts2025Error(
            err instanceof Error ? err.message : 'Unable to load 2025 satellite alerts.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setAlerts2025Loading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const totalAlerts2025 = alerts2025.length;
  const likelyFalse2025 = useMemo(
    () => alerts2025.filter((a) => a.label === 'likely_false').length,
    [alerts2025]
  );

  useEffect(() => {
    fetchIncidents()
      .then((list) => {
        setIncidents(list);
        if (list.length > 0) {
          setSelectedIncident((prev) => (prev && list.find((i) => i.id === prev.id)) || list[0]);
        }
      })
      .catch(() => undefined);

    fetchUnits()
      .then(setUnits)
      .catch(() => undefined);

    if (role === 'FIELD_DIRECTOR') {
      fetchAuditLog(5)
        .then(setAuditEntries)
        .catch(() => undefined);
    }

    const yr = mlData.alertYear === 'all' ? '2019' : String(mlData.alertYear);
    setEventsLoading(true);
    Promise.all([
      fetchEvents({ state: 'open', limit: 500 }),
      fetchEvents({ since: `${yr}-01-01`, limit: 500 }),
    ])
      .then(([openRes, seasonRes]) => {
        setOpenEvents(openRes.items);
        setSeasonEvents(seasonRes.items);
      })
      .catch(() => undefined)
      .finally(() => setEventsLoading(false));

    if (showStressSummary) {
      setStressSummaryOfflineEmpty(false);
      fetchStressSummary(user?.reserve ?? undefined)
        .then(setStressSummary)
        .catch(() => {
          setStressSummary([]);
          setStressSummaryOfflineEmpty(true);
        });
    }
  }, [role, incidentsVersion, mlData.alertYear, showStressSummary, user?.reserve]);

  useEffect(() => {
    if (externalSelectedAlert) {
      setSelectedAlert(externalSelectedAlert);
    }
  }, [externalSelectedAlert]);

  useEffect(() => {
    if (mlData.alerts.length === 0) {
      setSelectedAlert(null);
      return;
    }
    const exists = selectedAlert && mlData.alerts.some((a) => a.id === selectedAlert.id);
    if (!exists) {
      const firstVerified = mlData.alerts.find((a) => a.label === 'verified');
      setSelectedAlert(firstVerified ?? mlData.alerts[0]);
    }
  }, [mlData.alerts, selectedAlert]);

  const fireSeasonEvents = useMemo(
    () => seasonEvents.filter((e) => e.family === 'FIRE'),
    [seasonEvents]
  );

  const verifiedSeasonCount = useMemo(
    () =>
      fireSeasonEvents.reduce(
        (sum, e) => sum + (e.details?.labelCounts?.verified ?? 0),
        0
      ),
    [fireSeasonEvents]
  );

  const likelyFalseCount = useMemo(
    () =>
      fireSeasonEvents.reduce(
        (sum, e) => sum + (e.details?.labelCounts?.likely_false ?? 0),
        0
      ),
    [fireSeasonEvents]
  );

  const openFireCount = useMemo(
    () => openEvents.filter((e) => e.family === 'FIRE').length,
    [openEvents]
  );

  const urgentWaterCellsCount = useMemo(() => {
    if (!mlData.waterGrid) return 0;
    return mlData.waterGrid.features.filter(
      (f) => f.properties.days_to_dry !== null && f.properties.days_to_dry <= 14
    ).length;
  }, [mlData.waterGrid]);

  const deployedUnitsCount = useMemo(
    () => units.filter((u) => u.status === 'DEPLOYED').length,
    [units]
  );

  const activeIncidents = useMemo(
    () => incidents.filter((i) => i.status !== 'RESOLVED' && i.status !== 'CONTAINED'),
    [incidents]
  );

  const handleSelectAlert = (alert: VerifiedAlert) => {
    setSelectedAlert(alert);
    if (highlightedCellId) onClearHighlightedCell();
  };

  return (
    <div className="vd-page">
      <PageHeader
        title="Reserve Today"
        subtitle={`Operational summary for ${user?.reserve ?? 'all reserves'}, active incidents, and latest audit actions.`}
        actions={
          isViewer ? (
            <StatusDot label="View only" tone="neutral" />
          ) : undefined
        }
      />

      {mlData.hasMockData && (
        <div role="status" className="vd-surface" style={{ padding: '10px 14px', borderColor: 'var(--amber-warning)', background: 'var(--amber-tint)', fontWeight: 600, fontSize: '0.84rem', color: 'var(--amber-warning)' }}>
          Demo data
        </div>
      )}
      {mlData.hasMissingData && (
        <div role="alert" className="vd-surface" style={{ padding: '10px 14px', borderColor: 'var(--rose-danger)', background: 'var(--rose-tint)', fontWeight: 600, fontSize: '0.84rem', color: 'var(--rose-danger)' }}>
          ML output missing
        </div>
      )}

      {/* 2025 Satellite Alerts Summary Card */}
      <section
        aria-label="2025 Satellite Alerts Summary"
        className="vd-surface"
        style={{
          padding: '16px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '16px',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <span className="vd-label-caps" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              2025 Satellite Alerts
            </span>
            {mlData.hasMockData && <StatusDot label="Demo data" tone="warning" />}
          </div>
          {alerts2025Loading ? (
            <span style={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}>
              Loading 2025 satellite alerts…
            </span>
          ) : alerts2025Error ? (
            <span style={{ fontSize: '0.86rem', color: 'var(--fire-alert)' }}>
              {alerts2025Error}
            </span>
          ) : (
            <p style={{ margin: 0, fontSize: '1.02rem', fontWeight: 600, color: 'var(--text-main)' }}>
              {totalAlerts2025} alerts, {likelyFalse2025} likely false
            </p>
          )}
        </div>

        {!alerts2025Loading && !alerts2025Error && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '24px', flexWrap: 'wrap' }}>
            <div>
              <div className="vd-label-caps" style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>
                Total Satellite Alerts
              </div>
              <div
                style={{
                  fontSize: '1.5rem',
                  fontWeight: 700,
                  fontVariantNumeric: 'tabular-nums',
                  color: 'var(--text-main)',
                }}
              >
                {totalAlerts2025}
              </div>
            </div>
            <div>
              <div className="vd-label-caps" style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>
                Likely False
              </div>
              <div
                style={{
                  fontSize: '1.5rem',
                  fontWeight: 700,
                  fontVariantNumeric: 'tabular-nums',
                  color: 'var(--neutral-grey)',
                }}
              >
                {likelyFalse2025}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 4 KPI Tiles */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: '16px',
        }}
      >
        <MetricCard
          title="Verified Fires This Season"
          value={verifiedSeasonCount}
          loading={eventsLoading}
          subtitle={`${openFireCount} open fire events need action`}
          trend="Conformal verified"
          trendType="negative"
          accentColor="var(--fire-dot)"
          staggerIndex={0}
        />
        <MetricCard
          title="Likely-False Filtered Out"
          value={likelyFalseCount}
          loading={eventsLoading}
          subtitle="Agricultural / non-forest"
          trend="Saved patrol hours"
          trendType="positive"
          accentColor="var(--neutral-grey)"
          staggerIndex={1}
        />
        <MetricCard
          title="Water Cells (≤ 14 Days)"
          value={urgentWaterCellsCount}
          loading={mlData.waterLoading}
          subtitle={mlData.waterWeek ? `Forecast ${mlData.waterWeek}` : '1 km grid cells'}
          trend="Tanker priority"
          trendType="negative"
          accentColor="var(--water-dot)"
          staggerIndex={2}
        />
        <MetricCard
          title="Units Deployed"
          value={deployedUnitsCount}
          subtitle={`${units.filter((u) => u.status === 'STANDBY').length} standby`}
          trend="Reserve readiness"
          trendType="positive"
          accentColor="var(--emerald-primary)"
          staggerIndex={3}
        />
      </div>

      {highlightedCellId && (
        <div
          className="vd-surface"
          style={{
            padding: '10px 14px',
            borderColor: 'var(--cyan-ai)',
            background: 'var(--cyan-tint)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem' }}>
            <MapPin size={16} strokeWidth={1.75} color="var(--cyan-ai)" aria-hidden="true" />
            Highlighting 1 km cell <strong className="vd-mono">{highlightedCellId}</strong>
          </span>
          <button
            type="button"
            onClick={onClearHighlightedCell}
            className="vd-btn vd-btn-secondary"
            style={{ minHeight: '30px', padding: '0 10px', fontSize: '0.78rem' }}
          >
            <X size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>Clear</span>
          </button>
        </div>
      )}

      {/* Map + Why Panel */}
      <div className="command-workspace-grid">
        <TacticalMap
          incidents={incidents}
          onSelectIncident={setSelectedIncident}
          selectedIncidentId={selectedIncident?.id ?? ''}
          alerts={mlData.alerts}
          selectedAlertId={selectedAlert?.id ?? null}
          onSelectAlert={handleSelectAlert}
          waterGrid={mlData.waterGrid}
          waterWeek={mlData.waterWeek}
          showWaterLayer={showWaterLayer}
          onToggleWaterLayer={onToggleWaterLayer}
          highlightedCellId={highlightedCellId}
          alertYear={mlData.alertYear}
          onChangeAlertYear={mlData.setAlertYear}
          alertsLoading={mlData.alertsLoading}
          alertsError={mlData.alertsError}
          waterLoading={mlData.waterLoading}
          waterError={mlData.waterError}
          onRetryAlerts={mlData.reloadAlerts}
          onRetryWater={mlData.reloadWater}
        />

        <AlertWhyPanel
          alert={selectedAlert}
          onClose={selectedAlert ? () => setSelectedAlert(null) : undefined}
        />
      </div>

      {/* Active Incidents + Latest 5 Audit Entries */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
          gap: '24px',
          alignItems: 'start',
        }}
      >
        {/* Active Incidents Card */}
        <section className="vd-surface" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
            <h3 style={{ fontSize: '0.96rem', fontWeight: 700, margin: 0 }}>
              Active Incidents ({activeIncidents.length})
            </h3>
            {isViewer ? (
              <StatusDot label="Read-only" tone="neutral" />
            ) : (
              role === 'FIELD_DIRECTOR' && (
                <StatusDot label="Aerial dispatch authority" tone="forest" />
              )
            )}
          </div>

          {/* Horizontal timeline of today's audit actions (Field Director) */}
          {!isViewer && auditEntries.length > 0 && (
            <div
              aria-label="Today's audit timeline"
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-card)',
                border: '1px solid var(--border-glass)',
                overflowX: 'auto',
              }}
            >
              <div className="vd-small-caps" style={{ fontSize: '0.68rem', marginBottom: '8px' }}>
                Today&apos;s Audit Timeline
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 'max-content' }}>
                {auditEntries.slice(0, 6).map((entry, idx) => (
                  <div
                    key={entry.id}
                    className="vd-timeline-step"
                    style={{
                      ['--stagger-index' as string]: idx,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px',
                    }}
                  >
                    <div
                      style={{
                        padding: '4px 8px',
                        borderRadius: '4px',
                        border: '1px solid var(--border-glass)',
                        background: 'var(--bg-surface)',
                        fontSize: '0.72rem',
                      }}
                    >
                      <span style={{ fontWeight: 600 }}>{entry.action}</span>{' '}
                      <span className="vd-mono" style={{ color: 'var(--text-dim)' }}>
                        {entry.at.slice(11, 16)}
                      </span>
                    </div>
                    {idx < Math.min(5, auditEntries.length - 1) && (
                      <span aria-hidden="true" style={{ width: '14px', height: '1px', background: 'var(--border-strong)' }} />
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeIncidents.length === 0 ? (
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
              No active incidents in this reserve. Review incoming fire alerts below if triage is needed.
            </p>
          ) : (
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {activeIncidents.map((inc) => (
                <li
                  key={inc.id}
                  style={{
                    padding: '12px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-glass)',
                    background: 'var(--bg-card)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                      <strong className="vd-mono" style={{ fontSize: '0.86rem' }}>{inc.codeName}</strong>
                      <StatusDot
                        label={inc.status}
                        tone={inc.status === 'DISPATCHED' ? 'water' : 'fire'}
                      />
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                      {inc.location.sector} · Risk {inc.aiRisk.riskScorePercent}%
                    </div>
                  </div>
                  {isViewer ? (
                    <span className="vd-tooltip-wrap">
                      <button
                        type="button"
                        disabled
                        title="View only"
                        aria-label="Dispatch (View only)"
                        className="vd-btn vd-btn-secondary"
                      >
                        Dispatch
                      </button>
                      <span className="vd-tooltip" aria-hidden="true">
                        View only
                      </span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onOpenDispatch(inc)}
                      title="Director authority includes aerial tanker dispatch"
                      className="vd-btn vd-btn-primary"
                      style={{
                        border: '1.5px solid var(--emerald-primary)',
                      }}
                    >
                      Dispatch
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Latest 5 Audit Entries (or Viewer note) */}
        <section className="vd-surface" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <h3 style={{ fontSize: '0.96rem', fontWeight: 700, margin: 0 }}>
            Latest Audit Log
          </h3>

          {isViewer ? (
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
              Audit trail is visible to Field Director and Analyst roles.
            </p>
          ) : auditEntries.length === 0 ? (
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
              No audit entries recorded yet.
            </p>
          ) : (
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {auditEntries.slice(0, 5).map((entry) => (
                <li
                  key={entry.id}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-glass)',
                    background: 'var(--bg-card)',
                    fontSize: '0.8rem',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                    <strong>{entry.action}</strong>
                    <span className="vd-mono" style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>
                      {entry.at.slice(0, 19).replace('T', ' ')}
                    </span>
                  </div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.76rem', marginTop: '2px' }}>
                    <span className="vd-mono">{entry.username}</span> · {entry.targetId ?? entry.targetType ?? '—'}
                    {entry.detail ? ` (${entry.detail})` : ''}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Dry-season stress summary widget */}
      {showStressSummary && (
        <section className="vd-surface" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <h3 style={{ fontSize: '0.96rem', fontWeight: 700, margin: 0 }}>
              Dry-season stress
            </h3>
            <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
              1 km cells · empirical percentile vs 2019–2026 normal
            </span>
          </div>
          {stressSummaryOfflineEmpty ? (
            <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--amber-warning)', fontWeight: 600 }}>
              Offline — no saved data
            </p>
          ) : stressSummary.length === 0 ? (
            <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-muted)' }}>
              No dry-season stress summary available yet.
            </p>
          ) : (
            <div className="table-wrapper">
              <table className="vd-table">
                <thead>
                  <tr>
                    <th scope="col">Reserve</th>
                    <th scope="col" style={{ textAlign: 'right' }}>Cells</th>
                    <th scope="col" style={{ textAlign: 'right' }}>Mean index</th>
                    <th scope="col" style={{ textAlign: 'right' }}>Severe</th>
                    <th scope="col" style={{ textAlign: 'right' }}>High</th>
                    <th scope="col">Main driver</th>
                  </tr>
                </thead>
                <tbody>
                  {stressSummary.map((row) => (
                    <tr key={`${row.reserve}-${row.rangeName ?? 'all'}`}>
                      <td data-label="Reserve" style={{ fontWeight: 600 }}>
                        {row.reserve}
                        {row.rangeName ? ` · ${row.rangeName}` : ''}
                      </td>
                      <td data-label="Cells" className="vd-mono" style={{ textAlign: 'right' }}>
                        {row.cells}
                      </td>
                      <td data-label="Mean index" className="vd-mono" style={{ textAlign: 'right', fontWeight: 700 }}>
                        {row.index.toFixed(2)}
                      </td>
                      <td data-label="Severe" className="vd-mono" style={{ textAlign: 'right', color: 'var(--rose-danger)', fontWeight: 600 }}>
                        {row.severe}
                      </td>
                      <td data-label="High" className="vd-mono" style={{ textAlign: 'right', color: 'var(--amber-warning)', fontWeight: 600 }}>
                        {row.high}
                      </td>
                      <td data-label="Main driver">{formatStressDriver(row.topComponent)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Verified Alert Stream */}
      <VerifiedAlertsList
        alerts={mlData.alerts}
        selectedAlertId={selectedAlert?.id ?? null}
        onSelectAlert={handleSelectAlert}
        alertYear={mlData.alertYear}
        onChangeYear={mlData.setAlertYear}
        alertLabel={mlData.alertLabel}
        onChangeLabel={mlData.setAlertLabel}
        loading={mlData.alertsLoading}
        error={mlData.alertsError}
        onRetry={mlData.reloadAlerts}
      />
    </div>
  );
};
