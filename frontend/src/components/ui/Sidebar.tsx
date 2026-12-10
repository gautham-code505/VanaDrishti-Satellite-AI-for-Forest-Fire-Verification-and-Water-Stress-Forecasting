import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import {
  BarChart3,
  CheckSquare,
  ClipboardCheck,
  Droplets,
  FileText,
  Flame,
  Footprints,
  History,
  Inbox,
  LayoutDashboard,
  LucideIcon,
  Map,
  PanelLeftClose,
  PanelLeftOpen,
  Route,
  Settings,
  ShieldAlert,
  Truck,
  Users,
} from 'lucide-react';
import {
  NAV_SECTION_ORDER,
  NavSection,
  ROLE_TABS,
  TAB_META,
  TabType,
} from '../../config/roles';
import { useModules } from '../../contexts/ModulesContext';
import { Role } from '../../types/auth';

export type { TabType };

const TAB_ICON: Record<TabType, LucideIcon> = {
  inbox: Inbox,
  'reserve-today': LayoutDashboard,
  'alert-triage': Flame,
  'my-beat': Footprints,
  'model-room': BarChart3,
  'hand-check': CheckSquare,
  map: Map,
  incidents: ShieldAlert,
  dispatch: Truck,
  patrols: Route,
  'water-tankers': Droplets,
  'field-reports': ClipboardCheck,
  reports: FileText,
  users: Users,
  'audit-log': History,
  settings: Settings,
};

interface SidebarProps {
  role: Role;
  activeTab: TabType;
  setActiveTab: (tab: TabType) => void;
  activeIncidentsCount: number | null;
  collapsed: boolean;
  onToggleCollapse: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  role,
  activeTab,
  setActiveTab,
  activeIncidentsCount,
  collapsed,
  onToggleCollapse,
}) => {
  const { hasWidgetForRole } = useModules();
  const allowedTabs = (ROLE_TABS[role] ?? []).filter(
    (tab) => tab !== 'hand-check' || hasWidgetForRole('hand-check', role)
  );
  const canOpenSettings = role === 'FIELD_DIRECTOR' || role === 'RANGE_OFFICER';
  const visibleTabs: TabType[] = canOpenSettings
    ? [...allowedTabs, 'settings']
    : allowedTabs;

  const groupedSections: Array<{
    section: NavSection;
    items: Array<{ id: TabType; label: string; icon: LucideIcon; count?: number }>;
  }> = NAV_SECTION_ORDER.map((section) => {
    const items = visibleTabs
      .filter((tab) => TAB_META[tab].section === section)
      .map((tab) => {
        const meta = TAB_META[tab];
        const label =
          role === 'FIELD_STAFF' && meta.staffLabel ? meta.staffLabel : meta.label;
        return {
          id: tab,
          label,
          icon: TAB_ICON[tab],
          count:
            tab === 'incidents' && typeof activeIncidentsCount === 'number'
              ? activeIncidentsCount
              : undefined,
        };
      });
    return { section, items };
  }).filter((g) => g.items.length > 0);

  const buttonRefs = useRef<Partial<Record<TabType, HTMLButtonElement | null>>>({});
  const [indicator, setIndicator] = useState<{ top: number; height: number; visible: boolean }>({
    top: 0,
    height: 36,
    visible: false,
  });

  const measureBar = useCallback(() => {
    const btn = buttonRefs.current[activeTab];
    if (!btn) {
      setIndicator((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }
    const nav = btn.closest('nav');
    if (!nav) return;
    const navRect = nav.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    setIndicator({
      top: btnRect.top - navRect.top,
      height: btnRect.height,
      visible: true,
    });
  }, [activeTab]);

  useLayoutEffect(() => {
    measureBar();
    const id = requestAnimationFrame(measureBar);
    window.addEventListener('resize', measureBar);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener('resize', measureBar);
    };
  }, [measureBar, collapsed, role, visibleTabs.length]);

  return (
    <aside
      className={`vd-sidebar vd-app-sidebar-enter${collapsed ? ' is-collapsed' : ''}`}
      aria-label="Operations navigation"
    >
      <nav
        aria-label="Primary"
        style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: '4px' }}
      >
        <span
          aria-hidden="true"
          className="vd-sidebar-active-bar"
          style={{
            transform: `translateY(${indicator.top}px)`,
            height: `${indicator.height}px`,
            opacity: indicator.visible ? 1 : 0,
          }}
        />

        {groupedSections.map((group, groupIdx) => (
          <div key={group.section} style={{ marginTop: groupIdx > 0 ? '8px' : 0 }}>
            {!collapsed ? (
              <div className="vd-sidebar-section-label">{group.section}</div>
            ) : (
              groupIdx > 0 && (
                <div
                  aria-hidden="true"
                  style={{
                    height: '1px',
                    margin: '8px 16px',
                    background: 'var(--border-glass)',
                  }}
                />
              )
            )}

            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    buttonRefs.current[item.id] = el;
                  }}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  aria-label={collapsed ? item.label : undefined}
                  title={collapsed ? item.label : undefined}
                  onClick={() => setActiveTab(item.id)}
                  className={isActive ? 'vd-nav-item is-active' : 'vd-nav-item'}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                    <Icon
                      size={18}
                      strokeWidth={1.75}
                      color={isActive ? 'var(--emerald-primary)' : 'currentColor'}
                      aria-hidden="true"
                    />
                    {!collapsed && (
                      <span
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {item.label}
                      </span>
                    )}
                  </span>

                  {!collapsed && typeof item.count === 'number' && item.count > 0 && (
                    <span
                      style={{
                        fontFamily: 'var(--font-mono)',
                        fontSize: '0.72rem',
                        fontWeight: 600,
                        color: 'var(--rose-danger)',
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Collapse Toggle Rail */}
      <div
        style={{
          padding: collapsed ? '12px 0 0' : '12px 12px 0',
          borderTop: '1px solid var(--border-glass)',
          display: 'flex',
          justifyContent: collapsed ? 'center' : 'flex-end',
        }}
      >
        <button
          type="button"
          className="vd-icon-btn"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={onToggleCollapse}
        >
          {collapsed ? (
            <PanelLeftOpen size={16} strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <PanelLeftClose size={16} strokeWidth={1.75} aria-hidden="true" />
          )}
        </button>
      </div>
    </aside>
  );
};
