import React from 'react';
import {
  LayoutDashboard,
  Map,
  BrainCircuit,
  ShieldAlert,
  Truck,
  FileText,
  Settings,
  HelpCircle,
  Route,
  Droplets,
  LucideIcon,
} from 'lucide-react';

export type TabType =
  | 'overview'
  | 'map'
  | 'ai-risk'
  | 'incidents'
  | 'dispatch'
  | 'patrols'
  | 'water-tankers'
  | 'reports'
  | 'settings';

interface SidebarProps {
  activeTab: TabType;
  setActiveTab: (tab: TabType) => void;
  activeIncidentsCount: number;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  setActiveTab,
  activeIncidentsCount,
}) => {
  const navItems: Array<{
    id: TabType;
    label: string;
    icon: LucideIcon;
    badge?: string;
    count?: number;
  }> = [
    { id: 'overview', label: 'Command Overview', icon: LayoutDashboard },
    { id: 'map', label: 'Tactical GIS Map', icon: Map, badge: 'LIVE' },
    { id: 'ai-risk', label: 'AI Risk Engine', icon: BrainCircuit, badge: 'AI' },
    { id: 'incidents', label: 'Active Incidents', icon: ShieldAlert, count: activeIncidentsCount },
    { id: 'dispatch', label: 'Unit Dispatch', icon: Truck },
    { id: 'patrols', label: 'Patrol Management', icon: Route },
    { id: 'water-tankers', label: 'Water Tankers', icon: Droplets },
    { id: 'reports', label: 'Reports & Logs', icon: FileText },
  ];

  const isSettingsActive = activeTab === 'settings';

  return (
    <aside
      style={{
        width: 'var(--sidebar-width)',
        height: 'calc(100vh - var(--header-height))',
        background: 'rgba(9, 13, 22, 0.95)',
        borderRight: '1px solid var(--border-glass)',
        padding: '20px 12px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        position: 'sticky',
        top: 'var(--header-height)',
      }}
    >
      <nav aria-label="Primary" style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <div
          style={{
            padding: '0 12px 10px 12px',
            fontSize: '0.7rem',
            fontWeight: 700,
            color: 'var(--text-dim)',
            letterSpacing: '0.08em',
          }}
        >
          NAVIGATION MENU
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
                padding: '10px 14px',
                borderRadius: 'var(--radius-sm)',
                background: isActive
                  ? 'linear-gradient(90deg, rgba(16, 185, 129, 0.18) 0%, rgba(6, 182, 212, 0.08) 100%)'
                  : 'transparent',
                border: isActive ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid transparent',
                color: isActive ? 'var(--emerald-primary)' : 'var(--text-muted)',
                fontWeight: isActive ? 600 : 400,
                fontSize: '0.85rem',
                cursor: 'pointer',
                transition: 'var(--transition-fast)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Icon size={18} color={isActive ? 'var(--emerald-primary)' : 'var(--text-dim)'} />
                <span>{item.label}</span>
              </div>
              {item.badge && (
                <span className="badge badge-ai" style={{ fontSize: '0.6rem', padding: '2px 6px' }}>
                  {item.badge}
                </span>
              )}
              {typeof item.count === 'number' && item.count > 0 && (
                <span className="badge badge-critical" style={{ fontSize: '0.65rem', padding: '2px 6px' }}>
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Sidebar Footer */}
      <div className="glass-panel" style={{ padding: '10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <button
          type="button"
          aria-current={isSettingsActive ? 'page' : undefined}
          onClick={() => setActiveTab('settings')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            fontSize: '0.75rem',
            padding: '6px 8px',
            borderRadius: 'var(--radius-sm)',
            border: isSettingsActive ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid transparent',
            background: isSettingsActive ? 'rgba(16, 185, 129, 0.14)' : 'transparent',
            color: isSettingsActive ? 'var(--emerald-primary)' : 'var(--text-muted)',
            fontWeight: isSettingsActive ? 600 : 400,
            cursor: 'pointer',
            textAlign: 'left',
          }}
        >
          <Settings size={14} color={isSettingsActive ? 'var(--emerald-primary)' : 'var(--text-dim)'} />
          <span>System Config v1.4</span>
        </button>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            fontSize: '0.75rem',
            padding: '4px 8px',
            color: 'var(--text-muted)',
          }}
        >
          <HelpCircle size={14} color="var(--text-dim)" />
          <span>VanaDrishti Docs &amp; Protocol</span>
        </div>
      </div>
    </aside>
  );
};
