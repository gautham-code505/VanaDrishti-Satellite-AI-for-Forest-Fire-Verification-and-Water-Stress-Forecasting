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
import { DispatchModal } from '../components/dialogs/DispatchModal';
import { MOCK_INCIDENTS, fetchIncidents, confirmUnitDispatch } from '../services/incidentService';
import { EmergencyIncident } from '../types/incident';

export const App: React.FC = () => {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<TabType>('overview');
  const [dispatchIncident, setDispatchIncident] = useState<EmergencyIncident | null>(null);
  const [activeCount, setActiveCount] = useState<number>(3);

  useEffect(() => {
    fetchIncidents().then(data => {
      setActiveCount(data.filter(i => i.status !== 'RESOLVED' && i.status !== 'CONTAINED').length);
    });
  }, [activeTab]);

  const handleOpenDispatch = (incident: EmergencyIncident) => {
    setDispatchIncident(incident);
  };

  const handleConfirmDispatch = (incidentId: string, unitId: string, notes: string) => {
    confirmUnitDispatch(incidentId, unitId, notes).then(() => {
      console.log(`Unit ${unitId} dispatched to incident ${incidentId} with notes: ${notes}`);
      fetchIncidents().then(data => {
        setActiveCount(data.filter(i => i.status !== 'RESOLVED' && i.status !== 'CONTAINED').length);
      });
    });
  };

  if (!isAuthenticated) {
    return <LoginPage onLoginSuccess={() => setIsAuthenticated(true)} />;
  }

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--bg-dark)' }}>
      {/* Header */}
      <Header activeIncidentsCount={activeCount} />

      {/* Main Area */}
      <div style={{ display: 'flex', flex: 1 }}>
        {/* Sidebar */}
        <Sidebar activeTab={activeTab} setActiveTab={setActiveTab} />

        {/* Content Router */}
        <main style={{ flex: 1, padding: '24px', overflowY: 'auto' }}>
          {activeTab === 'overview' && <DashboardPage />}

          {activeTab === 'map' && <DashboardPage />}

          {activeTab === 'ai-risk' && <DashboardPage />}

          {activeTab === 'incidents' && (
            <IncidentsPage onOpenDispatch={handleOpenDispatch} />
          )}

          {activeTab === 'dispatch' && <MissionsPage />}

          {activeTab === 'patrols' && <PatrolsPage />}

          {activeTab === 'reports' && <ReportsPage />}

          {/* Settings Tab rendering when selected */}
          {activeTab === ('settings' as any) && <SettingsPage />}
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
