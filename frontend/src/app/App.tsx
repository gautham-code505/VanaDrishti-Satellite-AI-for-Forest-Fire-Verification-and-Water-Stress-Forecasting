import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ShieldAlert, X } from 'lucide-react';
import '../styles/index.css';
import { AuthProvider, useAuth } from '../contexts/AuthContext';
import { ROLE_HOME_TAB, ROLE_TABS, TabType } from '../config/roles';
import { Header } from '../components/ui/Header';
import { Sidebar } from '../components/ui/Sidebar';
import { DispatchModal } from '../components/dialogs/DispatchModal';
import { SignInPage } from '../pages/Auth/SignInPage';
import { ReserveTodayPage } from '../pages/ReserveToday/ReserveTodayPage';
import { MapPage } from '../pages/Map/MapPage';
import { AlertTriagePage } from '../pages/AlertTriage/AlertTriagePage';
import { MyBeatTodayPage } from '../pages/MyBeatToday/MyBeatTodayPage';
import { ModelRoomPage } from '../pages/ModelRoom/ModelRoomPage';
import { IncidentsPage } from '../pages/Incidents/IncidentsPage';
import { MissionsPage } from '../pages/Missions/MissionsPage';
import { PatrolsPage } from '../pages/Patrols/PatrolsPage';
import { WaterTankersPage } from '../pages/WaterTankers/WaterTankersPage';
import { FieldReportsPage } from '../pages/FieldReports/FieldReportsPage';
import { ReportsPage } from '../pages/Reports/ReportsPage';
import { UsersPage } from '../pages/Users/UsersPage';
import { AuditLogPage } from '../pages/AuditLog/AuditLogPage';
import { SettingsPage } from '../pages/Settings/SettingsPage';
import { confirmUnitDispatch, fetchIncidents } from '../services/incidentService';
import { EmergencyIncident } from '../types/incident';
import { VerifiedAlert } from '../types/ml';
import { useMlData } from '../hooks/useMlData';

const AppShell: React.FC = () => {
  const {
    user,
    role,
    accessToken,
    forbiddenToast,
    clearForbiddenToast,
  } = useAuth();

  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [activeTab, setActiveTabState] = useState<TabType>('reserve-today');
  const [dispatchIncident, setDispatchIncident] = useState<EmergencyIncident | null>(null);
  const [activeCount, setActiveCount] = useState<number | null>(null);
  const [incidentsVersion, setIncidentsVersion] = useState<number>(0);
  const [showWaterLayer, setShowWaterLayer] = useState<boolean>(true);
  const [highlightedCellId, setHighlightedCellId] = useState<string | null>(null);
  const [headerSelectedAlert, setHeaderSelectedAlert] = useState<VerifiedAlert | null>(null);
  const [fieldReportAlertFilter, setFieldReportAlertFilter] = useState<string | null>(null);
  const [dispatchErrorToast, setDispatchErrorToast] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const authKey = user ? `${user.id}:${accessToken ?? ''}` : null;
  const mlData = useMlData(authKey);

  // Land each role on its default home tab on sign-in or role switch.
  useEffect(() => {
    if (!user) {
      setActiveCount(null);
      return;
    }
    setActiveCount(null);
    setActiveTabState(ROLE_HOME_TAB[user.role]);
    setHighlightedCellId(null);
    setHeaderSelectedAlert(null);
    setFieldReportAlertFilter(null);
    setDispatchIncident(null);
    setDispatchErrorToast(null);
  }, [user?.id, user?.role]);

  const allowedTabs = useMemo(
    () => (role ? ROLE_TABS[role] : []),
    [role]
  );

  const safeActiveTab: TabType = useMemo(() => {
    if (!role) return 'reserve-today';
    return allowedTabs.includes(activeTab) ? activeTab : ROLE_HOME_TAB[role];
  }, [role, allowedTabs, activeTab]);

  const setActiveTab = useCallback(
    (tab: TabType) => {
      if (role && !ROLE_TABS[role].includes(tab)) return;
      setActiveTabState(tab);
    },
    [role]
  );

  const refreshActiveIncidentsCount = useCallback(() => {
    if (!user) {
      setActiveCount(null);
      return;
    }
    fetchIncidents()
      .then((data) => {
        setActiveCount(
          data.filter((i) => i.status !== 'RESOLVED' && i.status !== 'CONTAINED').length
        );
      })
      .catch(() => undefined);
  }, [user]);

  useEffect(() => {
    refreshActiveIncidentsCount();
  }, [user?.id, safeActiveTab, incidentsVersion, refreshActiveIncidentsCount]);

  const handleOpenDispatch = useCallback((incident: EmergencyIncident) => {
    setDispatchIncident(incident);
  }, []);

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

  const handleAskFieldStaff = (alertId: string) => {
    setFieldReportAlertFilter(alertId);
    setActiveTab('field-reports');
  };

  const latestVerifiedAlerts = useMemo(
    () =>
      [...mlData.seasonAlerts]
        .filter((a) => a.label === 'verified')
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 5),
    [mlData.seasonAlerts]
  );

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

  if (!user || !role) {
    return (
      <SignInPage
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
      />
    );
  }

  return (
    <div className="vd-app-shell">
      <Header
        activeIncidentsCount={activeCount}
        verifiedAlertsCount={verifiedAlertsCount}
        latestVerifiedAlerts={latestVerifiedAlerts}
        onSelectVerifiedAlert={handleSelectHeaderAlert}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
      />

      <div className="vd-workspace">
        <Sidebar
          role={role}
          activeTab={safeActiveTab}
          setActiveTab={setActiveTab}
          activeIncidentsCount={activeCount}
        />

        <main className="vd-main">
          {safeActiveTab === 'reserve-today' && (
            <ReserveTodayPage
              mlData={mlData}
              incidentsVersion={incidentsVersion}
              showWaterLayer={showWaterLayer}
              onToggleWaterLayer={() => setShowWaterLayer((prev) => !prev)}
              highlightedCellId={highlightedCellId}
              onClearHighlightedCell={() => setHighlightedCellId(null)}
              onOpenDispatch={handleOpenDispatch}
              externalSelectedAlert={headerSelectedAlert}
            />
          )}

          {safeActiveTab === 'map' && (
            <MapPage
              mlData={mlData}
              incidentsVersion={incidentsVersion}
              showWaterLayer={showWaterLayer}
              onToggleWaterLayer={() => setShowWaterLayer((prev) => !prev)}
              highlightedCellId={highlightedCellId}
              onClearHighlightedCell={() => setHighlightedCellId(null)}
              externalSelectedAlert={headerSelectedAlert}
            />
          )}

          {safeActiveTab === 'alert-triage' && (
            <AlertTriagePage
              mlData={mlData}
              incidentsVersion={incidentsVersion}
              onIncidentCreated={handleIncidentUpdated}
              onOpenDispatch={handleOpenDispatch}
              onAskFieldStaff={handleAskFieldStaff}
            />
          )}

          {safeActiveTab === 'my-beat' && <MyBeatTodayPage mlData={mlData} />}

          {safeActiveTab === 'model-room' && <ModelRoomPage />}

          {safeActiveTab === 'incidents' && (
            <IncidentsPage
              onOpenDispatch={handleOpenDispatch}
              refreshTrigger={incidentsVersion}
              onIncidentUpdated={handleIncidentUpdated}
            />
          )}

          {safeActiveTab === 'dispatch' && <MissionsPage refreshTrigger={incidentsVersion} />}

          {safeActiveTab === 'patrols' && <PatrolsPage />}

          {safeActiveTab === 'water-tankers' && (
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

          {safeActiveTab === 'field-reports' && (
            <FieldReportsPage
              mlData={mlData}
              filterAlertId={fieldReportAlertFilter}
              onClearFilterAlert={() => setFieldReportAlertFilter(null)}
            />
          )}

          {safeActiveTab === 'reports' && <ReportsPage />}

          {safeActiveTab === 'users' && <UsersPage />}

          {safeActiveTab === 'audit-log' && <AuditLogPage />}

          {safeActiveTab === 'settings' && <SettingsPage />}
        </main>
      </div>

      {dispatchIncident && (
        <DispatchModal
          incident={dispatchIncident}
          onClose={() => setDispatchIncident(null)}
          onConfirmDispatch={handleConfirmDispatch}
        />
      )}

      {/* Toast Stack: 403 Permission Toast + Dispatch Error Toast (e.g. 409) */}
      {(forbiddenToast || dispatchErrorToast) && (
        <div
          style={{
            position: 'fixed',
            bottom: '20px',
            right: '20px',
            zIndex: 250,
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
            maxWidth: '420px',
          }}
        >
          {forbiddenToast && (
            <div
              role="alert"
              style={{
                padding: '12px 14px',
                borderRadius: 'var(--radius-sm)',
                background: '#B45309',
                border: '1px solid #F59E0B',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'flex-start',
                justifyContent: 'space-between',
                gap: '10px',
                fontSize: '0.84rem',
                boxShadow: 'var(--shadow-md)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                <ShieldAlert size={17} aria-hidden="true" style={{ flexShrink: 0, marginTop: '2px' }} />
                <span>{forbiddenToast}</span>
              </div>
              <button
                type="button"
                aria-label="Dismiss permission alert"
                onClick={clearForbiddenToast}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#FFFFFF',
                  cursor: 'pointer',
                  padding: '2px',
                  display: 'inline-flex',
                }}
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>
          )}

          {dispatchErrorToast && (
            <div
              role="alert"
              style={{
                padding: '12px 14px',
                borderRadius: 'var(--radius-sm)',
                background: '#991B1B',
                border: '1px solid #E4572E',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'flex-start',
                justifyContent: 'space-between',
                gap: '10px',
                fontSize: '0.84rem',
                boxShadow: 'var(--shadow-md)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                <AlertTriangle size={17} aria-hidden="true" style={{ flexShrink: 0, marginTop: '2px' }} />
                <span>{dispatchErrorToast}</span>
              </div>
              <button
                type="button"
                aria-label="Dismiss error toast"
                onClick={() => setDispatchErrorToast(null)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#FFFFFF',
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
      )}
    </div>
  );
};

export const App: React.FC = () => (
  <AuthProvider>
    <AppShell />
  </AuthProvider>
);

export default App;
