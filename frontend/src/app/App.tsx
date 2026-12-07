import React, { useState, useEffect } from 'react';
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
import { useMlData } from '../hooks/useMlData';

export const App: React.FC = () => {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<TabType>('overview');
  const [dispatchIncident, setDispatchIncident] = useState<EmergencyIncident | null>(null);
  const [activeCount, setActiveCount] = useState<number>(3);
  const [showWaterLayer, setShowWaterLayer] = useState<boolean>(true);
  const [highlightedCellId, setHighlightedCellId] = useState<string | null>(null);

  const mlData = useMlData();

  useEffect(() => {
    fetchIncidents().then((data) => {
      setActiveCount(data.filter((i) => i.status !== 'RESOLVED' && i.status !== 'CONTAINED').length);
    });
  }, [activeTab]);

  const handleOpenDispatch = (incident: EmergencyIncident) => {
    setDispatchIncident(incident);
  };

  const handleConfirmDispatch = (incidentId: string, unitId: string, notes: string) => {
    confirmUnitDispatch(incidentId, unitId, notes).then(() => {
      fetchIncidents().then((data) => {
        setActiveCount(data.filter((i) => i.status !== 'RESOLVED' && i.status !== 'CONTAINED').length);
      });
    });
  };

  const handleSelectTankerCell = (cellId: string) => {
    setHighlightedCellId(cellId);
    setShowWaterLayer(true);
    setActiveTab('map');
  };

  if (!isAuthenticated) {
    return <LoginPage onLoginSuccess={() => setIsAuthenticated(true)} />;
  }

  const verifiedAlertsCount = mlData.alertsLoading || mlData.alertsError
    ? null
    : mlData.alerts.filter((a) => a.label === 'verified').length;

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--bg-dark)' }}>
      {/* Header */}
      <Header activeIncidentsCount={activeCount} verifiedAlertsCount={verifiedAlertsCount} />

      {/* Main Area */}
      <div style={{ display: 'flex', flex: 1 }}>
        {/* Sidebar */}
        <Sidebar activeTab={activeTab} setActiveTab={setActiveTab} />

        {/* Content Router */}
        <main style={{ flex: 1, padding: '24px', overflowY: 'auto', minWidth: 0 }}>
          {(activeTab === 'overview' || activeTab === 'map' || activeTab === 'ai-risk') && (
            <DashboardPage
              mlData={mlData}
              showWaterLayer={showWaterLayer}
              onToggleWaterLayer={setShowWaterLayer}
              highlightedCellId={highlightedCellId}
              onClearHighlightedCell={() => setHighlightedCellId(null)}
            />
          )}

          {activeTab === 'incidents' && (
            <IncidentsPage onOpenDispatch={handleOpenDispatch} />
          )}

          {activeTab === 'dispatch' && <MissionsPage />}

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

          {/* Settings Tab rendering when selected */}
          {activeTab === ('settings' as unknown as TabType) && <SettingsPage />}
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
    </div>
  );
};

export default App;
