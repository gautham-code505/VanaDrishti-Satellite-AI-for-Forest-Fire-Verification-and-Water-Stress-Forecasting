import React, { useEffect, useMemo, useState } from 'react';
import {
  Droplets,
  Flame,
  History,
  MapPin,
  ShieldAlert,
  ShieldOff,
  Truck,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { MlDataState } from '../../hooks/useMlData';
import { fetchIncidents, fetchUnits } from '../../services/incidentService';
import { fetchAuditLog } from '../../services/usersService';
import { AuditEntry } from '../../types/auth';
import { DispatchUnit, EmergencyIncident } from '../../types/incident';
import { VerifiedAlert } from '../../types/ml';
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
  const { role } = useAuth();
  const isViewer = role === 'VIEWER';

  const [incidents, setIncidents] = useState<EmergencyIncident[]>([]);
  const [selectedIncident, setSelectedIncident] = useState<EmergencyIncident | null>(null);
  const [units, setUnits] = useState<DispatchUnit[]>([]);
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [selectedAlert, setSelectedAlert] = useState<VerifiedAlert | null>(null);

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
  }, [role, incidentsVersion]);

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

  const verifiedSeasonCount = useMemo(
    () => mlData.seasonAlerts.filter((a) => a.label === 'verified').length,
    [mlData.seasonAlerts]
  );

  const likelyFalseCount = useMemo(
    () => mlData.seasonAlerts.filter((a) => a.label === 'likely_false').length,
    [mlData.seasonAlerts]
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {mlData.hasMockData && (
        <div role="status" className="glass-panel" style={{ padding: '10px 14px', borderColor: 'var(--amber-warning)', background: 'var(--amber-glow)', fontWeight: 700, fontSize: '0.82rem', color: 'var(--amber-warning)' }}>
          Demo data
        </div>
      )}
      {mlData.hasMissingData && (
        <div role="alert" className="glass-panel" style={{ padding: '10px 14px', borderColor: 'var(--rose-danger)', background: 'var(--rose-glow)', fontWeight: 700, fontSize: '0.82rem', color: 'var(--rose-danger)' }}>
          ML output missing
        </div>
      )}

      {/* 4 KPI Tiles */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          gap: '14px',
        }}
      >
        <MetricCard
          title="Verified Fires This Season"
          value={mlData.alertsLoading ? '...' : verifiedSeasonCount}
          subtitle={`Season ${mlData.alertYear === 'all' ? '2019–2025' : mlData.alertYear}`}
          icon={Flame}
          trend="Conformal verified"
          trendType="negative"
          accentColor="var(--rose-danger)"
        />
        <MetricCard
          title="Likely-False Filtered Out"
          value={mlData.alertsLoading ? '...' : likelyFalseCount}
          subtitle="Agricultural / non-forest hotspots"
          icon={ShieldOff}
          trend="Saved patrol hours"
          trendType="positive"
          accentColor="var(--neutral-grey)"
        />
        <MetricCard
          title="Water Cells (≤ 14 Days)"
          value={mlData.waterLoading ? '...' : urgentWaterCellsCount}
          subtitle={mlData.waterWeek ? `Forecast ${mlData.waterWeek}` : '1 km grid cells'}
          icon={Droplets}
          trend="Tanker priority"
          trendType="negative"
          accentColor="var(--cyan-ai)"
        />
        <MetricCard
          title="Units Deployed"
          value={deployedUnitsCount}
          subtitle={`${units.filter((u) => u.status === 'STANDBY').length} standby`}
          icon={Truck}
          trend="Reserve readiness"
          trendType="positive"
          accentColor="var(--emerald-primary)"
        />
      </div>

      {highlightedCellId && (
        <div
          className="glass-panel"
          style={{
            padding: '10px 14px',
            borderColor: 'var(--cyan-ai)',
            background: 'var(--cyan-glow)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem' }}>
            <MapPin size={16} color="var(--cyan-ai)" aria-hidden="true" />
            Highlighting 1 km cell <strong style={{ fontFamily: 'var(--font-mono)' }}>{highlightedCellId}</strong>
          </span>
          <button
            type="button"
            onClick={onClearHighlightedCell}
            style={{
              padding: '4px 10px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-glass)',
              background: 'var(--bg-surface)',
              color: 'var(--text-main)',
              fontSize: '0.75rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <X size={13} /> Clear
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
          gap: '20px',
          alignItems: 'start',
        }}
      >
        {/* Active Incidents Card */}
        <section className="glass-panel" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <ShieldAlert size={18} color="var(--rose-danger)" aria-hidden="true" />
              <h3 style={{ fontSize: '1rem', fontWeight: 700, margin: 0 }}>
                Active Incidents ({activeIncidents.length})
              </h3>
            </div>
            {isViewer && <span className="badge badge-neutral">Read-only</span>}
          </div>

          {activeIncidents.length === 0 ? (
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>No active incidents in this reserve.</p>
          ) : (
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {activeIncidents.map((inc) => (
                <li
                  key={inc.id}
                  style={{
                    padding: '12px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-glass)',
                    background: 'var(--bg-surface)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: '0.88rem' }}>{inc.codeName}</strong>
                      <span className="badge badge-ai" style={{ fontSize: '0.62rem' }}>{inc.status}</span>
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                      {inc.location.sector} · Risk {inc.aiRisk.riskScorePercent}%
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isViewer}
                    title={isViewer ? 'View only' : 'Dispatch a unit'}
                    onClick={() => !isViewer && onOpenDispatch(inc)}
                    className="btn-primary"
                    style={{ fontSize: '0.75rem', padding: '6px 12px' }}
                  >
                    Dispatch
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Latest 5 Audit Entries (or Viewer note) */}
        <section className="glass-panel" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <History size={18} color="var(--emerald-primary)" aria-hidden="true" />
            <h3 style={{ fontSize: '1rem', fontWeight: 700, margin: 0 }}>
              Latest Audit Log
            </h3>
          </div>

          {isViewer ? (
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
              Audit trail is visible to Field Director and Analyst roles.
            </p>
          ) : auditEntries.length === 0 ? (
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>No audit entries recorded yet.</p>
          ) : (
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {auditEntries.slice(0, 5).map((entry) => (
                <li
                  key={entry.id}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-glass)',
                    background: 'var(--bg-surface)',
                    fontSize: '0.8rem',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                    <strong>{entry.action}</strong>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem', color: 'var(--text-dim)' }}>
                      {entry.at.slice(0, 19).replace('T', ' ')}
                    </span>
                  </div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.75rem', marginTop: '2px' }}>
                    {entry.username} · {entry.targetId ?? entry.targetType ?? '—'}
                    {entry.detail ? ` (${entry.detail})` : ''}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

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
