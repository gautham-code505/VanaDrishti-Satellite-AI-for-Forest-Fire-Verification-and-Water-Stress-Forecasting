import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import '../styles/index.css';
import { Header } from '../components/ui/Header';
import { Sidebar, TabType } from '../components/ui/Sidebar';
import { DashboardPage } from '../pages/Dashboard/DashboardPage';
import { IncidentsPage } from '../pages/Incidents/IncidentsPage';
import { MissionsPage } from '../pages/Missions/MissionsPage';
import { ReportsPage } from '../pages/Reports/ReportsPage';
import { SettingsPage } from '../pages/Settings/SettingsPage';
import { LoginPage } from '../pages/Login/LoginPage';
import { PatrolsPage } from '../pages/Patrols/PatrolsPage';
import { WaterTankersPage } from '../pages/WaterTankers/WaterTankersPage';
import { DispatchModal } from '../components/dialogs/DispatchModal';
import { fetchIncidents, confirmUnitDispatch } from '../services/incidentService';
import { EmergencyIncident } from '../types/incident';
import { VerifiedAlert } from '../types/ml';
import { useMlData } from '../hooks/useMlData';

export const App: React.FC = () => {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(true);
  const [activeTab, setActiveTabState] = useState<TabType>('overview');
  const [tabNavVersion, setTabNavVersion] = useState<number>(0);
  const [dispatchIncident, setDispatchIncident] = useState<EmergencyIncident | null>(null);
  const [activeCount, setActiveCount] = useState<number>(0);
  const [incidentsVersion, setIncidentsVersion] = useState<number>(0);
  const [showWaterLayer, setShowWaterLayer] = useState<boolean>(true);
  const [highlightedCellId, setHighlightedCellId] = useState<string | null>(null);
  const [headerSelectedAlert, setHeaderSelectedAlert] = useState<VerifiedAlert | null>(null);
  const [dispatchErrorToast, setDispatchErrorToast] = useState<string | null>(null);

  const mlData = useMlData();

  const setActiveTab = useCallback((tab: TabType) => {
    setActiveTabState(tab);
    setTabNavVersion((v) => v + 1);
  }, []);

  const refreshActiveIncidentsCount = useCallback(() => {
    fetchIncidents()
      .then((data) => {
        setActiveCount(
          data.filter((i) => i.status !== 'RESOLVED' && i.status !== 'CONTAINED').length
        );
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    refreshActiveIncidentsCount();
  }, [activeTab, incidentsVersion, refreshActiveIncidentsCount]);

  const handleOpenDispatch = (incident: EmergencyIncident) => {
    setDispatchIncident(incident);
  };

  const handleConfirmDispatch = async (
    incidentId: string,
    unitId: string,
    notes: string
  ) => {
    setDispatchErrorToast(null);
    try {
      await confirmUnitDispatch(incidentId, unitId, notes);
      setIncidentsVersion((v) => v + 1);
      refreshActiveIncidentsCount();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to dispatch unit.';
      setDispatchErrorToast(msg);
      throw err;
    }
  };

  const handleIncidentUpdated = useCallback(() => {
    setIncidentsVersion((v) => v + 1);
    refreshActiveIncidentsCount();
  }, [refreshActiveIncidentsCount]);

  const handleSelectTankerCell = (cellId: string) => {
    setHighlightedCellId(cellId);
    setShowWaterLayer(true);
    setActiveTab('map');
  };

  const latestVerifiedAlerts = useMemo(
    () =>
      [...mlData.seasonAlerts]
        .filter((a) => a.label === 'verified')
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 5),
    [mlData.seasonAlerts]
  );

  // Unfiltered verified count for the selected season (independent of label filter).
  const verifiedAlertsCount =
    mlData.alertsLoading || mlData.alertsError
      ? null
      : mlData.seasonAlerts.filter((a) => a.label === 'verified').length;

  const handleSelectHeaderAlert = (alert: VerifiedAlert) => {
    setHighlightedCellId(null);
    setHeaderSelectedAlert(alert);
    mlData.setAlertLabel('all');
    setActiveTab('map');
  };

  if (!isAuthenticated) {
    return <LoginPage onLoginSuccess={() => setIsAuthenticated(true)} />;
  }

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--bg-dark)' }}>
      {/* Header */}
      <Header
        activeIncidentsCount={activeCount}
        verifiedAlertsCount={verifiedAlertsCount}
        latestVerifiedAlerts={latestVerifiedAlerts}
        onSelectVerifiedAlert={handleSelectHeaderAlert}
      />

      {/* Main Area */}
      <div style={{ display: 'flex', flex: 1 }}>
        {/* Sidebar */}
        <Sidebar
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          activeIncidentsCount={activeCount}
        />

        {/* Content Router */}
        <main style={{ flex: 1, padding: '24px', overflowY: 'auto', minWidth: 0 }}>
          {(activeTab === 'overview' || activeTab === 'map' || activeTab === 'ai-risk') && (
            <DashboardPage
              activeTab={activeTab}
              tabNavVersion={tabNavVersion}
              incidentsVersion={incidentsVersion}
              mlData={mlData}
              showWaterLayer={showWaterLayer}
              onToggleWaterLayer={setShowWaterLayer}
              highlightedCellId={highlightedCellId}
              onClearHighlightedCell={() => setHighlightedCellId(null)}
              onOpenDispatch={handleOpenDispatch}
              externalSelectedAlert={headerSelectedAlert}
            />
          )}

          {activeTab === 'incidents' && (
            <IncidentsPage
              onOpenDispatch={handleOpenDispatch}
              refreshTrigger={incidentsVersion}
              onIncidentUpdated={handleIncidentUpdated}
            />
          )}

          {activeTab === 'dispatch' && <MissionsPage refreshTrigger={incidentsVersion} />}

          {activeTab === 'patrols' && <PatrolsPage />}

          {activeTab === 'water-tankers' && (
            <WaterTankersPage
              tankers={mlData.tankers}
              reserve={mlData.tankerReserve}
              onChangeReserve={mlData.setTankerReserve}
              waterWeek={mlData.waterWeek}
              loading={mlData.tankersLoading}
              error={mlData.tankersError}
              onRetry={mlData.reloadTankers}
              onSelectCell={handleSelectTankerCell}
            />
          )}

          {activeTab === 'reports' && <ReportsPage />}

          {activeTab === 'settings' && <SettingsPage />}
        </main>
      </div>

      {/* Interactive Unit Dispatch Modal */}
      {dispatchIncident && (
        <DispatchModal
          incident={dispatchIncident}
          onClose={() => setDispatchIncident(null)}
          onConfirmDispatch={handleConfirmDispatch}
        />
      )}

      {/* Dispatch Error Toast (e.g., 409 Conflict) */}
      {dispatchErrorToast && (
        <div
          role="alert"
          className="glass-panel"
          style={{
            position: 'fixed',
            bottom: '24px',
            right: '24px',
            zIndex: 200,
            maxWidth: '420px',
            padding: '14px 16px',
            background: 'rgba(127, 29, 29, 0.96)',
            border: '1px solid var(--rose-danger)',
            color: '#fff',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: '12px',
            fontSize: '0.84rem',
            boxShadow: '0 12px 32px rgba(0, 0, 0, 0.55)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
            <AlertTriangle size={17} color="#fca5a5" aria-hidden="true" style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>{dispatchErrorToast}</span>
          </div>
          <button
            type="button"
            aria-label="Dismiss error toast"
            onClick={() => setDispatchErrorToast(null)}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#fecaca',
              cursor: 'pointer',
              padding: '2px',
              display: 'inline-flex',
            }}
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
};

export default App;
