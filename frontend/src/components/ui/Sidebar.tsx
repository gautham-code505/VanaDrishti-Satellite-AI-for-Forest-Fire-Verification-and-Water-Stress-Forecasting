import React from 'react';
import {
  BarChart3,
  ClipboardCheck,
  Droplets,
  FileText,
  Flame,
  Footprints,
  History,
  LayoutDashboard,
  LucideIcon,
  Map,
  Route,
  Settings,
  ShieldAlert,
  Truck,
  Users,
} from 'lucide-react';
import { ROLE_TABS, TabType } from '../../config/roles';
import { Role } from '../../types/auth';

export type { TabType };

interface SidebarProps {
  role: Role;
  activeTab: TabType;
  setActiveTab: (tab: TabType) => void;
  activeIncidentsCount: number | null;
}

export const Sidebar: React.FC<SidebarProps> = ({
  role,
  activeTab,
  setActiveTab,
  activeIncidentsCount,
}) => {
  const allowedTabs = ROLE_TABS[role] ?? [];

  const allItems: Array<{
    id: TabType;
    label: string;
    icon: LucideIcon;
    count?: number;
  }> = [
    { id: 'reserve-today', label: 'Reserve Today', icon: LayoutDashboard },
    { id: 'alert-triage', label: 'Alert Triage', icon: Flame },
    { id: 'my-beat', label: 'My Beat Today', icon: Footprints },
    { id: 'model-room', label: 'Model Room', icon: BarChart3 },
    { id: 'map', label: 'Map', icon: Map },
    { id: 'incidents', label: 'Incidents', icon: ShieldAlert, count: activeIncidentsCount ?? undefined },
    { id: 'dispatch', label: 'Dispatch', icon: Truck },
    { id: 'patrols', label: 'Patrols', icon: Route },
    { id: 'water-tankers', label: 'Water Tankers', icon: Droplets },
    {
      id: 'field-reports',
      label: role === 'FIELD_STAFF' ? 'Report Fire / Water' : 'Field Reports',
      icon: ClipboardCheck,
    },
    { id: 'reports', label: 'Reports', icon: FileText },
    { id: 'users', label: 'Users', icon: Users },
    { id: 'audit-log', label: 'Audit Log', icon: History },
  ];

  const navItems = allItems.filter((item) => allowedTabs.includes(item.id));
  const canOpenSettings = role === 'FIELD_DIRECTOR' || role === 'RANGE_OFFICER';
  const isSettingsActive = activeTab === 'settings';

  return (
    <aside className="vd-sidebar">
      <nav aria-label="Primary" className="vd-sidebar-nav" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
        <div
          style={{
            padding: '0 10px 8px 10px',
            fontSize: '0.68rem',
            fontWeight: 700,
            color: 'var(--text-dim)',
            letterSpacing: '0.08em',
          }}
        >
          OPERATIONS MENU
        </div>
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => setActiveTab(item.id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                padding: '9px 12px',
                borderRadius: 'var(--radius-sm)',
                background: isActive ? 'var(--emerald-primary)' : 'transparent',
                border: '1px solid transparent',
                color: isActive ? '#FFFFFF' : 'var(--text-main)',
                fontWeight: isActive ? 700 : 500,
                fontSize: '0.84rem',
                cursor: 'pointer',
                transition: 'var(--transition-fast)',
                textAlign: 'left',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
                <Icon size={17} color={isActive ? '#FFFFFF' : 'var(--emerald-primary)'} />
                <span>{item.label}</span>
              </div>
              {typeof item.count === 'number' && item.count > 0 && (
                <span
                  className="badge badge-critical"
                  style={{
                    fontSize: '0.65rem',
                    padding: '2px 6px',
                    background: isActive ? '#FFFFFF' : 'var(--rose-glow)',
                    color: isActive ? '#E4572E' : 'var(--rose-danger)',
                  }}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {canOpenSettings && (
        <div className="glass-panel" style={{ padding: '8px' }}>
          <button
            type="button"
            aria-current={isSettingsActive ? 'page' : undefined}
            onClick={() => setActiveTab('settings')}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              fontSize: '0.78rem',
              padding: '6px 8px',
              borderRadius: 'var(--radius-sm)',
              border: 'none',
              background: isSettingsActive ? 'var(--emerald-primary)' : 'transparent',
              color: isSettingsActive ? '#FFFFFF' : 'var(--text-muted)',
              fontWeight: isSettingsActive ? 700 : 500,
              cursor: 'pointer',
              textAlign: 'left',
            }}
          >
            <Settings size={14} color={isSettingsActive ? '#FFFFFF' : 'var(--text-dim)'} />
            <span>System Config</span>
          </button>
        </div>
      )}
    </aside>
  );
};
