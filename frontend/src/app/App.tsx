import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ShieldAlert, X } from 'lucide-react';
import '../styles/index.css';
import { AuthProvider, useAuth } from '../contexts/AuthContext';
import { ROLE_HOME_TAB, ROLE_TABS, TabType } from '../config/roles';
import { Header } from '../components/ui/Header';
import { Sidebar } from '../components/ui/Sidebar';
import { MobileTabBar } from '../components/ui/MobileTabBar';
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

const SIDEBAR_STORAGE_KEY = 'vd_sidebar_collapsed';
const THEME_STORAGE_KEY = 'vd-theme';

function readInitialTheme(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore storage errors
  }
  if (
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  ) {
    return 'dark';
  }
  return 'light';
}

function readSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

const AppShell: React.FC = () => {
  const {
    user,
    role,
    accessToken,
    forbiddenToast,
    clearForbiddenToast,
  } = useAuth();

  // Auto-dismiss toasts after 5 seconds cleanly
  useEffect(() => {
    if (!forbiddenToast) return;
    const t = window.setTimeout(() => clearForbiddenToast(), 5000);
    return () => window.clearTimeout(t);
  }, [forbiddenToast, clearForbiddenToast]);

  const [theme, setTheme] = useState<'light' | 'dark'>(readInitialTheme);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() =>
    readSidebarCollapsed()
  );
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
    if (!dispatchErrorToast) return;
    const t = window.setTimeout(() => setDispatchErrorToast(null), 5000);
    return () => window.clearTimeout(t);
  }, [dispatchErrorToast]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'light' ? 'dark' : 'light';
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const toggleSidebarCollapse = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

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

  const canOpenSettings = role === 'FIELD_DIRECTOR' || role === 'RANGE_OFFICER';
  const allowedTabs: TabType[] = useMemo(() => {
    if (!role) return [];
    const base = ROLE_TABS[role] ?? [];
    return canOpenSettings ? [...base, 'settings'] : base;
  }, [role, canOpenSettings]);

  const safeActiveTab: TabType = useMemo(() => {
    if (!role) return 'reserve-today';
    return allowedTabs.includes(activeTab) ? activeTab : ROLE_HOME_TAB[role];
  }, [role, allowedTabs, activeTab]);

  const setActiveTab = useCallback(
    (tab: TabType) => {
      if (role && !allowedTabs.includes(tab)) return;
      setActiveTabState(tab);
    },
    [role, allowedTabs]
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

  const latestAlertDate = useMemo(() => {
    if (mlData.seasonAlerts.length === 0) return null;
    return mlData.seasonAlerts.reduce(
      (max, a) => (a.date > max ? a.date : max),
      mlData.seasonAlerts[0].date
    );
  }, [mlData.seasonAlerts]);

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
        onToggleTheme={toggleTheme}
      />
    );
  }

  return (
    <div className="vd-app-shell">
      <Header
        verifiedAlertsCount={verifiedAlertsCount}
        latestVerifiedAlerts={latestVerifiedAlerts}
        onSelectVerifiedAlert={handleSelectHeaderAlert}
        waterWeek={mlData.waterWeek}
        latestAlertDate={latestAlertDate}
        theme={theme}
        onToggleTheme={toggleTheme}
      />

      <div className="vd-workspace">
        <Sidebar
          role={role}
          activeTab={safeActiveTab}
          setActiveTab={setActiveTab}
          activeIncidentsCount={activeCount}
          collapsed={sidebarCollapsed}
          onToggleCollapse={toggleSidebarCollapse}
        />

        <main className="vd-main">
          <div key={safeActiveTab} className="vd-page-enter">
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
          </div>
        </main>
      </div>

      <MobileTabBar
        role={role}
        activeTab={safeActiveTab}
        setActiveTab={setActiveTab}
      />

      {dispatchIncident && (
        <DispatchModal
          incident={dispatchIncident}
          onClose={() => setDispatchIncident(null)}
          onConfirmDispatch={handleConfirmDispatch}
        />
      )}

      {/* Toast Stack (top-right): 403 Permission Toast + Dispatch Error Toast (e.g. 409) */}
      {(forbiddenToast || dispatchErrorToast) && (
        <div
          style={{
            position: 'fixed',
            top: 'calc(var(--header-height) + 12px)',
            right: '20px',
            zIndex: 1250,
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            maxWidth: '400px',
            width: 'calc(100vw - 32px)',
          }}
        >
          {forbiddenToast && (
            <div
              key={`forbidden-${forbiddenToast}`}
              role="alert"
              className="vd-toast-enter"
              style={{
                overflow: 'hidden',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-surface)',
                border: '1px solid var(--amber-warning)',
                borderLeftWidth: '3px',
                color: 'var(--text-main)',
              }}
            >
              <div
                style={{
                  padding: '12px 14px',
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: '10px',
                  fontSize: '0.84rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                  <ShieldAlert
                    size={16}
                    strokeWidth={1.75}
                    color="var(--amber-warning)"
                    aria-hidden="true"
                    style={{ flexShrink: 0, marginTop: '2px' }}
                  />
                  <span>{forbiddenToast}</span>
                </div>
                <button
                  type="button"
                  aria-label="Dismiss permission alert"
                  onClick={clearForbiddenToast}
                  className="vd-icon-btn"
                  style={{ width: '28px', height: '28px' }}
                >
                  <X size={14} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
              <div
                aria-hidden="true"
                className="vd-toast-progress"
                style={{ background: 'var(--amber-warning)' }}
              />
            </div>
          )}

          {dispatchErrorToast && (
            <div
              key={`dispatch-${dispatchErrorToast}`}
              role="alert"
              className="vd-toast-enter"
              style={{
                overflow: 'hidden',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-surface)',
                border: '1px solid var(--rose-danger)',
                borderLeftWidth: '3px',
                color: 'var(--text-main)',
              }}
            >
              <div
                style={{
                  padding: '12px 14px',
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: '10px',
                  fontSize: '0.84rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                  <AlertTriangle
                    size={16}
                    strokeWidth={1.75}
                    color="var(--rose-danger)"
                    aria-hidden="true"
                    style={{ flexShrink: 0, marginTop: '2px' }}
                  />
                  <span>{dispatchErrorToast}</span>
                </div>
                <button
                  type="button"
                  aria-label="Dismiss error toast"
                  onClick={() => setDispatchErrorToast(null)}
                  className="vd-icon-btn"
                  style={{ width: '28px', height: '28px' }}
                >
                  <X size={14} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
              <div
                aria-hidden="true"
                className="vd-toast-progress"
                style={{ background: 'var(--rose-danger)' }}
              />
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
