import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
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
  MoreHorizontal,
  Route,
  Settings,
  ShieldAlert,
  Truck,
  Users,
  X,
} from 'lucide-react';
import {
  NAV_SECTION_ORDER,
  ROLE_TABS,
  TAB_META,
  TabType,
} from '../../config/roles';
import { useModules } from '../../contexts/ModulesContext';
import { translateTabLabel, useFieldI18n } from '../../i18n/useFieldI18n';
import { Role } from '../../types/auth';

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

interface MobileTabBarProps {
  role: Role;
  activeTab: TabType;
  setActiveTab: (tab: TabType) => void;
}

export const MobileTabBar: React.FC<MobileTabBarProps> = ({
  role,
  activeTab,
  setActiveTab,
}) => {
  const { hasWidgetForRole } = useModules();
  const { t } = useFieldI18n();
  const [sheetOpen, setSheetOpen] = useState<boolean>(false);

  useEffect(() => {
    if (!sheetOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSheetOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheetOpen]);

  const allowedTabs = (ROLE_TABS[role] ?? []).filter(
    (tab) => tab !== 'hand-check' || hasWidgetForRole('hand-check', role)
  );
  const canOpenSettings = role === 'FIELD_DIRECTOR' || role === 'RANGE_OFFICER';
  const allTabs: TabType[] = canOpenSettings
    ? [...allowedTabs, 'settings']
    : allowedTabs;

  const primaryTabs = allTabs.slice(0, 4);
  const overflowTabs = allTabs.slice(4);
  const isMoreActive = overflowTabs.includes(activeTab);

  const navRef = useRef<HTMLElement | null>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [indicator, setIndicator] = useState<{ left: number; width: number; visible: boolean }>({
    left: 0,
    width: 0,
    visible: false,
  });

  const activeKey = isMoreActive || sheetOpen ? '__more__' : activeTab;

  const measure = useCallback(() => {
    const el = itemRefs.current[activeKey];
    const nav = navRef.current;
    if (!el || !nav) {
      setIndicator((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }
    const navRect = nav.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    setIndicator({
      left: elRect.left - navRect.left,
      width: elRect.width,
      visible: elRect.width > 0,
    });
  }, [activeKey]);

  useLayoutEffect(() => {
    measure();
    const id = requestAnimationFrame(measure);
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener('resize', measure);
    };
  }, [measure, role, primaryTabs.length]);

  const getTabLabel = (tab: TabType): string => translateTabLabel(t, tab, role);

  return (
    <>
      <nav ref={navRef} className="vd-mobile-tabbar" aria-label="Mobile navigation">
        {indicator.visible && (
          <span
            aria-hidden="true"
            className="vd-mobile-active-bar"
            style={{
              transform: `translateX(${indicator.left}px)`,
              width: `${indicator.width}px`,
            }}
          />
        )}

        {primaryTabs.map((tab) => {
          const Icon = TAB_ICON[tab];
          const isActive = activeTab === tab && !sheetOpen;
          return (
            <button
              key={tab}
              ref={(el) => {
                itemRefs.current[tab] = el;
              }}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => {
                setSheetOpen(false);
                setActiveTab(tab);
              }}
              className={isActive ? 'vd-mobile-tab is-active' : 'vd-mobile-tab'}
            >
              <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
              <span>{getTabLabel(tab)}</span>
            </button>
          );
        })}

        {overflowTabs.length > 0 && (
          <button
            ref={(el) => {
              itemRefs.current.__more__ = el;
            }}
            type="button"
            aria-expanded={sheetOpen}
            aria-label="More navigation links"
            onClick={() => setSheetOpen((prev) => !prev)}
            className={isMoreActive || sheetOpen ? 'vd-mobile-tab is-active' : 'vd-mobile-tab'}
          >
            <MoreHorizontal size={18} strokeWidth={1.75} aria-hidden="true" />
            <span>{t('navMore')}</span>
          </button>
        )}
      </nav>

      {sheetOpen && overflowTabs.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Additional screens"
          onClick={() => setSheetOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1150,
            background: 'rgba(17, 22, 19, 0.5)',
            display: 'flex',
            alignItems: 'flex-end',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxHeight: '75vh',
              overflowY: 'auto',
              background: 'var(--bg-surface)',
              borderTop: '1px solid var(--border-glass)',
              borderTopLeftRadius: '12px',
              borderTopRightRadius: '12px',
              padding: '16px 16px calc(24px + env(safe-area-inset-bottom, 0px))',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span className="vd-small-caps">{t('navMoreScreens')}</span>
              <button
                type="button"
                aria-label="Close navigation sheet"
                onClick={() => setSheetOpen(false)}
                className="vd-icon-btn"
              >
                <X size={16} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>

            {NAV_SECTION_ORDER.map((section) => {
              const sectionItems = overflowTabs.filter(
                (tab) => TAB_META[tab].section === section
              );
              if (sectionItems.length === 0) return null;
              return (
                <div key={section} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <div className="vd-small-caps" style={{ padding: '4px 4px 2px', fontSize: '0.68rem' }}>
                    {section}
                  </div>
                  {sectionItems.map((tab) => {
                    const Icon = TAB_ICON[tab];
                    const isActive = activeTab === tab;
                    return (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => {
                          setActiveTab(tab);
                          setSheetOpen(false);
                        }}
                        style={{
                          minHeight: '44px',
                          padding: '8px 12px',
                          borderRadius: 'var(--radius-sm)',
                          border: '1px solid var(--border-glass)',
                          borderLeftWidth: isActive ? '3px' : '1px',
                          borderLeftColor: isActive ? 'var(--emerald-primary)' : 'var(--border-glass)',
                          background: isActive ? 'var(--bg-card-hover)' : 'var(--bg-card)',
                          color: 'var(--text-main)',
                          fontWeight: isActive ? 700 : 500,
                          fontSize: '0.9rem',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '10px',
                          cursor: 'pointer',
                          textAlign: 'left',
                        }}
                      >
                        <Icon
                          size={18}
                          strokeWidth={1.75}
                          color={isActive ? 'var(--emerald-primary)' : 'var(--text-muted)'}
                          aria-hidden="true"
                        />
                        <span>{getTabLabel(tab)}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
};
