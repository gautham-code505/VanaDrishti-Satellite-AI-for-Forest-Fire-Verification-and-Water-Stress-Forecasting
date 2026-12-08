import React, { useState, useEffect, useRef } from 'react';
import { Flame, Wind, Truck, BrainCircuit, Route, MapPin, X, Info, AlertTriangle, RefreshCw } from 'lucide-react';
import { listPatrols } from '../../services/patrolService';
import { MOCK_INCIDENTS, fetchIncidents, fetchUnits } from '../../services/incidentService';
import { DispatchUnit, EmergencyIncident } from '../../types/incident';
import { VerifiedAlert } from '../../types/ml';
import { MlDataState } from '../../hooks/useMlData';
import { TabType } from '../../components/ui/Sidebar';
import { MetricCard } from '../../components/cards/MetricCard';
import { AIRiskExplainer } from '../../components/ai/AIRiskExplainer';
import { TacticalMap } from '../../components/maps/TacticalMap';
import { IncidentTable } from '../../components/incidents/IncidentTable';
import { AIDailyBrief } from '../../components/ai/AIDailyBrief';
import { AlertWhyPanel } from '../../components/alerts/AlertWhyPanel';
import { VerifiedAlertsList } from '../../components/alerts/VerifiedAlertsList';
import { DailyBrief } from '../../types/dailyBrief';
import { FALLBACK_DAILY_BRIEF, fetchDailyBrief } from '../../services/dailyBriefService';

interface DashboardPageProps {
  activeTab: TabType | 'overview' | 'ai-risk';
  tabNavVersion: number;
  incidentsVersion: number;
  mlData: MlDataState;
  showWaterLayer: boolean;
  onToggleWaterLayer: (next: boolean) => void;
  highlightedCellId: string | null;
  onClearHighlightedCell: () => void;
  onOpenDispatch: (incident: EmergencyIncident) => void;
  externalSelectedAlert?: VerifiedAlert | null;
}

function scrollBelowHeader(el: HTMLElement | null) {
  if (!el) return;
  const headerHeight =
    document.querySelector('header')?.getBoundingClientRect().height ?? 140;
  const top = el.getBoundingClientRect().top + window.scrollY - headerHeight - 16;
  window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  activeTab,
  tabNavVersion,
  incidentsVersion,
  mlData,
  showWaterLayer,
  onToggleWaterLayer,
  highlightedCellId,
  onClearHighlightedCell,
  onOpenDispatch,
  externalSelectedAlert = null,
}) => {
  const [incidentsList, setIncidentsList] = useState<EmergencyIncident[]>(MOCK_INCIDENTS);
  const [incidentsError, setIncidentsError] = useState<string | null>(null);
  const [selectedIncident, setSelectedIncident] = useState<EmergencyIncident>(MOCK_INCIDENTS[0]);
  const [unitsList, setUnitsList] = useState<DispatchUnit[]>([]);
  const [selectedAlert, setSelectedAlert] = useState<VerifiedAlert | null>(null);
  const [dailyBrief, setDailyBrief] = useState<DailyBrief>(FALLBACK_DAILY_BRIEF);
  const [activePatrols, setActivePatrols] = useState(0);

  const mapWorkspaceRef = useRef<HTMLDivElement | null>(null);
  const mapCardRef = useRef<HTMLDivElement | null>(null);
  const aiRiskRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (highlightedCellId) {
      const id = requestAnimationFrame(() => scrollBelowHeader(mapCardRef.current));
      return () => cancelAnimationFrame(id);
    }
    const id = requestAnimationFrame(() => {
      if (activeTab === 'overview' || activeTab === 'reserve-today') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (activeTab === 'map') {
        scrollBelowHeader(mapWorkspaceRef.current);
      } else if (activeTab === 'ai-risk') {
        scrollBelowHeader(aiRiskRef.current);
      }
    });
    return () => cancelAnimationFrame(id);
  }, [activeTab, tabNavVersion, highlightedCellId]);

  useEffect(() => {
    fetchIncidents()
      .then((data) => {
        setIncidentsList(data);
        setIncidentsError(null);
        if (data.length > 0) {
          setSelectedIncident((prev) => data.find((i) => i.id === prev.id) || data[0]);
        }
      })
      .catch((err: unknown) => {
        setIncidentsError(err instanceof Error ? err.message : 'Unable to load incidents.');
      });

    fetchUnits()
      .then(setUnitsList)
      .catch(() => undefined);

    fetchDailyBrief().then(setDailyBrief);

    listPatrols()
      .then((data) => setActivePatrols(data.filter((patrol) => patrol.status === 'ACTIVE').length))
      .catch(() => undefined);
  }, [incidentsVersion]);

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
    const stillExists = selectedAlert && mlData.alerts.some((a) => a.id === selectedAlert.id);
    if (!stillExists) {
      const firstVerified = mlData.alerts.find((a) => a.label === 'verified');
      setSelectedAlert(firstVerified ?? mlData.alerts[0]);
    }
  }, [mlData.alerts, selectedAlert]);

  const handleSelectAlert = (alert: VerifiedAlert) => {
    setSelectedAlert(alert);
    if (highlightedCellId) {
      onClearHighlightedCell();
    }
  };

  const handleIncidentEvaluated = (updated: EmergencyIncident) => {
    setIncidentsList((prev) => prev.map((inc) => (inc.id === updated.id ? updated : inc)));
    setSelectedIncident(updated);
  };

  // Count verified alerts across the entire selected season regardless of the active label filter.
  const verifiedCount = mlData.seasonAlerts.filter((a) => a.label === 'verified').length;
  const deployedUnitsCount = unitsList.filter((u) => u.status === 'DEPLOYED').length;
  const standbyUnitsCount = unitsList.filter((u) => u.status === 'STANDBY').length;
  const avgRiskScore =
    incidentsList.length > 0
      ? Math.round(
          incidentsList.reduce((sum, inc) => sum + inc.aiRisk.riskScorePercent, 0) /
            incidentsList.length
        )
      : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Mock / Missing Data Banners */}
      {mlData.hasMockData && (
        <div
          role="status"
          className="glass-panel"
          style={{
            padding: '10px 16px',
            borderColor: 'rgba(245, 158, 11, 0.45)',
            background: 'rgba(245, 158, 11, 0.12)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            fontSize: '0.82rem',
            fontWeight: 700,
            color: 'var(--amber-warning)',
          }}
        >
          <Info size={16} aria-hidden="true" />
          <span>Demo data</span>
        </div>
      )}

      {mlData.hasMissingData && (
        <div
          role="alert"
          className="glass-panel"
          style={{
            padding: '10px 16px',
            borderColor: 'var(--rose-danger)',
            background: 'rgba(239, 68, 68, 0.12)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            fontSize: '0.82rem',
            fontWeight: 700,
            color: 'var(--rose-danger)',
          }}
        >
          <AlertTriangle size={16} aria-hidden="true" />
          <span>ML output missing</span>
        </div>
      )}

      {/* ML Status / Incidents Error Banners */}
      {mlData.statusError && (
        <div
          role="alert"
          className="glass-panel"
          style={{
            padding: '10px 16px',
            borderColor: 'var(--rose-danger)',
            background: 'rgba(239, 68, 68, 0.12)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            flexWrap: 'wrap',
            fontSize: '0.82rem',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
            <AlertTriangle size={15} color="var(--rose-danger)" aria-hidden="true" />
            {mlData.statusError}
          </span>
          <button
            type="button"
            onClick={mlData.reloadStatus}
            style={{
              minHeight: '28px',
              padding: '4px 10px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid rgba(239, 68, 68, 0.45)',
              background: 'rgba(239, 68, 68, 0.22)',
              color: '#fff',
              fontSize: '0.75rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
            }}
          >
            <RefreshCw size={12} aria-hidden="true" /> Retry
          </button>
        </div>
      )}

      {incidentsError && (
        <div
          role="alert"
          className="glass-panel"
          style={{
            padding: '10px 16px',
            borderColor: 'var(--rose-danger)',
            background: 'rgba(239, 68, 68, 0.12)',
            fontSize: '0.82rem',
            color: '#fff',
          }}
        >
          {incidentsError}
        </div>
      )}

      <AIDailyBrief brief={dailyBrief} />

      {/* Top Metric Telemetry Row */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: '16px',
        }}
      >
        <MetricCard
          title="Active Patrols"
          value={`${activePatrols} TEAMS`}
          subtitle="Beat coverage and route status"
          icon={Route}
          trend="Patrol Management"
          trendType="positive"
          accentColor="var(--emerald-primary)"
        />
        <MetricCard
          title="ML Verified Fires"
          value={mlData.alertsLoading ? '...' : `${verifiedCount} / ${mlData.seasonAlerts.length}`}
          subtitle={`Season ${mlData.alertYear === 'all' ? '2019–2025' : mlData.alertYear} (VIIRS)`}
          icon={Flame}
          trend="Conformal 90% CI"
          trendType="negative"
          accentColor="var(--rose-danger)"
        />
        <MetricCard
          title="Avg Incident Risk (sample)"
          value={`${avgRiskScore} / 100`}
          subtitle={`Mean across ${incidentsList.length} incidents`}
          icon={BrainCircuit}
          trend={dailyBrief.fireRiskLevel}
          trendType="negative"
          accentColor="var(--cyan-ai)"
        />
        <MetricCard
          title="Aerial & Ground Dispatches"
          value={`${deployedUnitsCount} DEPLOYED`}
          subtitle="5 Tiger Reserves"
          icon={Truck}
          trend={`${standbyUnitsCount} on standby`}
          trendType="positive"
          accentColor="var(--emerald-primary)"
        />
        <MetricCard
          title="Environmental Risk"
          value={`${dailyBrief.weather.temperatureCelsius}°C`}
          subtitle={`${dailyBrief.weather.humidityPercent}% Humidity • ${dailyBrief.weather.windSpeedKmh}km/h ${dailyBrief.weather.windDirection}`}
          icon={Wind}
          trend={dailyBrief.weather.sector.split(' - ')[0]}
          trendType="negative"
          accentColor="var(--amber-warning)"
        />
      </div>

      {/* Highlighted Tanker Cell Banner */}
      {highlightedCellId && (
        <div
          className="glass-panel"
          style={{
            padding: '12px 16px',
            borderColor: 'var(--cyan-ai)',
            background: 'rgba(6, 182, 212, 0.12)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.85rem' }}>
            <MapPin size={16} color="var(--cyan-ai)" aria-hidden="true" />
            <span>
              Focusing 1 km water-stress cell{' '}
              <strong style={{ fontFamily: 'var(--font-mono)', color: 'var(--cyan-ai)' }}>
                {highlightedCellId}
              </strong>{' '}
              from the Water Tankers priority list.
            </span>
          </div>
          <button
            type="button"
            onClick={onClearHighlightedCell}
            style={{
              minHeight: '28px',
              padding: '4px 10px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-glass)',
              background: 'rgba(255, 255, 255, 0.08)',
              color: 'var(--text-main)',
              fontSize: '0.75rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <X size={13} aria-hidden="true" /> Clear highlight
          </button>
        </div>
      )}

      {/* Main Command Workspace Grid (Leaflet Map + "Why" Panel) */}
      <div
        ref={mapWorkspaceRef}
        className="command-workspace-grid"
        style={{ scrollMarginTop: '140px' }}
      >
        <div
          ref={mapCardRef}
          style={{ scrollMarginTop: '140px', minWidth: 0, height: '100%' }}
        >
          <TacticalMap
            incidents={incidentsList}
            onSelectIncident={setSelectedIncident}
            selectedIncidentId={selectedIncident.id}
            alerts={mlData.alerts}
            selectedAlertId={selectedAlert?.id ?? null}
            onSelectAlert={handleSelectAlert}
            waterGrid={mlData.waterGrid}
            waterWeek={mlData.waterWeek}
            showWaterLayer={showWaterLayer}
            onToggleWaterLayer={onToggleWaterLayer}
            highlightedCellId={highlightedCellId}
            alertsLoading={mlData.alertsLoading}
            alertsError={mlData.alertsError}
            waterLoading={mlData.waterLoading}
            waterError={mlData.waterError}
            onRetryAlerts={mlData.reloadAlerts}
            onRetryWater={mlData.reloadWater}
          />
        </div>

        <AlertWhyPanel
          alert={selectedAlert}
          onClose={selectedAlert ? () => setSelectedAlert(null) : undefined}
        />
      </div>

      {/* Verified Alert Stream + Existing AI Risk Decision Explainer */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))',
          gap: '20px',
          alignItems: 'start',
        }}
      >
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

        <div ref={aiRiskRef} style={{ scrollMarginTop: '140px', minWidth: 0 }}>
          <AIRiskExplainer
            incident={selectedIncident}
            onOpenDispatch={onOpenDispatch}
            onIncidentEvaluated={handleIncidentEvaluated}
          />
        </div>
      </div>

      {/* Live Incident Data Stream Table */}
      <IncidentTable
        incidents={incidentsList}
        selectedIncidentId={selectedIncident.id}
        onSelectIncident={setSelectedIncident}
      />
    </div>
  );
};
