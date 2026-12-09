import React, { useState, useEffect, useRef } from 'react';
import { Bell, Flame, Activity, Sun, Moon, LogOut, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { ROLE_DISPLAY, formatUserArea } from '../../config/roles';
import { VerifiedAlert } from '../../types/ml';
import { toPercent } from '../../utils/mlFormatting';

interface HeaderProps {
  activeIncidentsCount: number | null;
  verifiedAlertsCount?: number | null;
  latestVerifiedAlerts?: VerifiedAlert[];
  onSelectVerifiedAlert?: (alert: VerifiedAlert) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  activeIncidentsCount,
  verifiedAlertsCount = null,
  latestVerifiedAlerts = [],
  onSelectVerifiedAlert,
  theme,
  onToggleTheme,
}) => {
  const { user, switchRole } = useAuth();
  const [bellOpen, setBellOpen] = useState<boolean>(false);
  const bellContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!bellOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBellOpen(false);
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (bellContainerRef.current && !bellContainerRef.current.contains(e.target as Node)) {
        setBellOpen(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('keydown', handleKey);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [bellOpen]);

  const roleLabel = user ? ROLE_DISPLAY[user.role]?.label ?? user.role : '';
  const areaLabel = user ? formatUserArea(user) : '';

  return (
    <header className="vd-header">
      {/* Brand Title & Subtitle */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
        <div
          style={{
            width: '40px',
            height: '40px',
            borderRadius: '10px',
            background: 'var(--emerald-primary)',
            color: '#FFFFFF',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <Flame size={22} aria-hidden="true" />
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <h1 style={{ fontSize: '1.2rem', lineHeight: 1.2, fontWeight: 800, color: 'var(--text-main)', margin: 0 }}>
              VanaDrishti
            </h1>
            <span className="badge badge-safe" style={{ fontSize: '0.65rem' }}>
              WESTERN GHATS
            </span>
          </div>
          <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: 0 }}>
            Forest fire and water decision support
          </p>
        </div>
      </div>

      {/* Live Alerts Count + Bell + Theme + Signed-in User */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        <div
          className="glass-panel"
          style={{
            padding: '5px 11px',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '0.78rem',
            whiteSpace: 'nowrap',
          }}
        >
          <Activity size={14} color="var(--rose-danger)" style={{ flexShrink: 0 }} aria-hidden="true" />
          {verifiedAlertsCount !== null ? (
            <>
              <span style={{ color: 'var(--text-muted)' }}>Verified Fires:</span>
              <span style={{ color: 'var(--rose-danger)', fontWeight: 700 }}>{verifiedAlertsCount}</span>
            </>
          ) : (
            <>
              <span style={{ color: 'var(--text-muted)' }}>Active Incidents:</span>
              <span style={{ color: 'var(--rose-danger)', fontWeight: 700 }}>
                {activeIncidentsCount === null ? '…' : activeIncidentsCount}
              </span>
            </>
          )}
        </div>

        {/* Bell Notifications */}
        <div ref={bellContainerRef} style={{ position: 'relative' }}>
          <button
            type="button"
            aria-label="Latest verified fire alerts"
            aria-expanded={bellOpen}
            onClick={() => setBellOpen((prev) => !prev)}
            style={{
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-glass)',
              width: '36px',
              height: '36px',
              borderRadius: '8px',
              color: 'var(--text-main)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              position: 'relative',
            }}
          >
            <Bell size={17} aria-hidden="true" />
            {latestVerifiedAlerts.length > 0 && (
              <span
                style={{
                  position: 'absolute',
                  top: '6px',
                  right: '6px',
                  width: '7px',
                  height: '7px',
                  borderRadius: '50%',
                  background: 'var(--rose-danger)',
                }}
              />
            )}
          </button>

          {bellOpen && (
            <div
              role="region"
              aria-label="Latest 5 verified alerts"
              className="glass-panel"
              style={{
                position: 'absolute',
                top: '44px',
                right: 0,
                width: '300px',
                maxWidth: 'calc(100vw - 24px)',
                padding: '12px',
                zIndex: 80,
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-glass)',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                boxShadow: '0 8px 24px rgba(27, 31, 29, 0.18)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-main)' }}>
                  Latest Verified Fire Alerts
                </span>
                <button
                  type="button"
                  aria-label="Close notifications"
                  onClick={() => setBellOpen(false)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-muted)',
                    cursor: 'pointer',
                    padding: '4px',
                    display: 'inline-flex',
                  }}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>

              {latestVerifiedAlerts.length === 0 ? (
                <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: '4px 0' }}>
                  No verified alerts in the selected season.
                </p>
              ) : (
                <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {latestVerifiedAlerts.slice(0, 5).map((alert) => (
                    <li key={alert.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setBellOpen(false);
                          onSelectVerifiedAlert?.(alert);
                        }}
                        style={{
                          width: '100%',
                          textAlign: 'left',
                          padding: '8px 10px',
                          borderRadius: 'var(--radius-sm)',
                          border: '1px solid var(--border-glass)',
                          background: 'var(--bg-card)',
                          color: 'var(--text-main)',
                          cursor: 'pointer',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '8px',
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: '0.75rem', fontWeight: 700, fontFamily: 'var(--font-mono)' }}>
                            {alert.id}
                          </div>
                          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                            {alert.reserve} · {alert.date}
                          </div>
                        </div>
                        <span style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--rose-danger)', fontFamily: 'var(--font-mono)' }}>
                          {toPercent(alert.p_fire)}%
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {/* Light / Dark Theme Toggle */}
        <button
          type="button"
          aria-label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
          title={theme === 'light' ? 'Dark mode' : 'Light mode'}
          onClick={onToggleTheme}
          style={{
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-glass)',
            width: '36px',
            height: '36px',
            borderRadius: '8px',
            color: 'var(--text-main)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {theme === 'light' ? <Moon size={16} aria-hidden="true" /> : <Sun size={16} aria-hidden="true" />}
        </button>

        {/* Signed-in Role Info + Switch Role */}
        {user && (
          <div
            className="glass-panel"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              padding: '4px 8px 4px 12px',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-main)' }}>
                  {user.displayName}
                </span>
                <span className="badge badge-ai" style={{ fontSize: '0.62rem', padding: '2px 7px' }}>
                  {roleLabel}
                </span>
              </div>
              <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>{areaLabel}</span>
            </div>

            <button
              type="button"
              onClick={() => switchRole()}
              style={{
                minHeight: '30px',
                padding: '4px 10px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-glass)',
                background: 'var(--bg-subtle)',
                color: 'var(--text-main)',
                fontSize: '0.74rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
              }}
            >
              <LogOut size={13} aria-hidden="true" />
              <span>Switch role</span>
            </button>
          </div>
        )}
      </div>
    </header>
  );
};
