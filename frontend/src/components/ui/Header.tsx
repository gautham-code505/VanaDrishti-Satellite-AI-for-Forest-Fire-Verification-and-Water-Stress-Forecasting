import React, { useEffect, useRef, useState } from 'react';
import { LogOut, Moon, RefreshCw, Sun, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  ROLE_DISPLAY,
  formatBreadcrumbReserve,
  getInitials,
} from '../../config/roles';
import { VerifiedAlert } from '../../types/ml';
import { toPercent } from '../../utils/mlFormatting';

interface HeaderProps {
  verifiedAlertsCount: number | null;
  latestVerifiedAlerts?: VerifiedAlert[];
  onSelectVerifiedAlert?: (alert: VerifiedAlert) => void;
  waterWeek?: string | null;
  latestAlertDate?: string | null;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  outboxCount?: number;
  onFlushOutbox?: () => void;
}

function formatFreshnessDate(isoDate: string | null | undefined): string | null {
  if (!isoDate) return null;
  const parsed = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(parsed);
}

export const Header: React.FC<HeaderProps> = ({
  verifiedAlertsCount,
  latestVerifiedAlerts = [],
  onSelectVerifiedAlert,
  waterWeek = null,
  latestAlertDate = null,
  theme,
  onToggleTheme,
  outboxCount = 0,
  onFlushOutbox,
}) => {
  const { user, switchRole, signOut } = useAuth();
  const [alertsOpen, setAlertsOpen] = useState<boolean>(false);
  const [userMenuOpen, setUserMenuOpen] = useState<boolean>(false);

  const alertsContainerRef = useRef<HTMLDivElement | null>(null);
  const userMenuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!alertsOpen && !userMenuOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAlertsOpen(false);
        setUserMenuOpen(false);
      }
    };
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (alertsContainerRef.current && !alertsContainerRef.current.contains(target)) {
        setAlertsOpen(false);
      }
      if (userMenuContainerRef.current && !userMenuContainerRef.current.contains(target)) {
        setUserMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('keydown', handleKey);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [alertsOpen, userMenuOpen]);

  const roleLabel = user ? ROLE_DISPLAY[user.role]?.label ?? user.role : '';
  const reserveLabel = formatBreadcrumbReserve(user?.reserve);
  const initials = user ? getInitials(user.displayName) : 'VD';
  const formattedAlertDate = formatFreshnessDate(latestAlertDate);

  const freshnessParts: string[] = [];
  if (waterWeek) freshnessParts.push(`Forecast ${waterWeek}`);
  if (formattedAlertDate) freshnessParts.push(`Alerts to ${formattedAlertDate}`);
  const freshnessText = freshnessParts.join(' · ') || 'Loading telemetry…';

  return (
    <header className="vd-header vd-app-header-enter">
      {/* Left: Brand Wordmark + Breadcrumb */}
      <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px', minWidth: 0 }}>
        <h1
          style={{
            fontFamily: 'var(--font-serif)',
            fontSize: '1.25rem',
            lineHeight: 1.2,
            fontWeight: 700,
            color: 'var(--text-main)',
            margin: 0,
            letterSpacing: '-0.01em',
            whiteSpace: 'nowrap',
          }}
        >
          VanaDrishti
        </h1>

        {user && (
          <span
            className="vd-header-breadcrumb"
            style={{
              fontSize: '0.84rem',
              color: 'var(--text-muted)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            <span aria-hidden="true" style={{ marginRight: '8px', color: 'var(--border-strong)' }}>
              /
            </span>
            {reserveLabel} · {roleLabel}
          </span>
        )}
      </div>

      {/* Middle: Data Freshness */}
      <div className="vd-header-freshness">{freshnessText}</div>

      {/* Right: Verified Fires + Theme Toggle + User Initials Menu */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
        {/* Verified Fires Chip (opens latest 5 alerts popover) */}
        <div ref={alertsContainerRef} style={{ position: 'relative' }}>
          <button
            type="button"
            aria-label={
              verifiedAlertsCount === null
                ? 'Verified fires loading'
                : `${verifiedAlertsCount} verified fires, show latest alerts`
            }
            aria-expanded={alertsOpen}
            onClick={() => {
              setAlertsOpen((prev) => !prev);
              setUserMenuOpen(false);
            }}
            style={{
              height: '36px',
              padding: '0 12px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-glass)',
              background: 'var(--bg-surface)',
              color: 'var(--text-main)',
              fontSize: '0.82rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              whiteSpace: 'nowrap',
            }}
          >
            <span
              aria-hidden="true"
              style={{
                width: '8px',
                height: '8px',
                borderRadius: '50%',
                background: 'var(--fire-dot)',
                flexShrink: 0,
              }}
            />
            <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>Verified Fires</span>
            <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 700 }}>
              {verifiedAlertsCount === null ? '…' : verifiedAlertsCount}
            </span>
          </button>

          {alertsOpen && (
            <div
              role="region"
              aria-label="Latest 5 verified alerts"
              style={{
                position: 'absolute',
                top: '44px',
                right: 0,
                width: '310px',
                maxWidth: 'calc(100vw - 24px)',
                padding: '12px',
                zIndex: 80,
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-glass)',
                borderRadius: 'var(--radius-md)',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span className="vd-small-caps">Latest Verified Alerts</span>
                <button
                  type="button"
                  aria-label="Close alerts menu"
                  onClick={() => setAlertsOpen(false)}
                  className="vd-icon-btn"
                  style={{ width: '28px', height: '28px' }}
                >
                  <X size={15} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>

              {latestVerifiedAlerts.length === 0 ? (
                <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', margin: '4px 0' }}>
                  No verified alerts in the selected season.
                </p>
              ) : (
                <ul
                  style={{
                    listStyle: 'none',
                    margin: 0,
                    padding: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  }}
                >
                  {latestVerifiedAlerts.slice(0, 5).map((alert) => (
                    <li key={alert.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setAlertsOpen(false);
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
                          <div
                            className="vd-mono"
                            style={{ fontSize: '0.75rem', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis' }}
                          >
                            {alert.id}
                          </div>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                            {alert.reserve} · {alert.date}
                          </div>
                        </div>
                        <span
                          className="vd-mono"
                          style={{
                            fontSize: '0.78rem',
                            fontWeight: 600,
                            color: 'var(--rose-danger)',
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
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

        {outboxCount > 0 && (
          <button
            type="button"
            onClick={onFlushOutbox}
            title="Pending offline actions — click to retry now"
            style={{
              height: '30px',
              padding: '0 10px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--amber-warning)',
              background: 'var(--amber-tint)',
              color: 'var(--amber-warning)',
              fontSize: '0.74rem',
              fontWeight: 700,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            {outboxCount} waiting to send
          </button>
        )}

        {/* Light / Dark Theme Toggle */}
        <button
          type="button"
          className="vd-icon-btn"
          aria-label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
          title={theme === 'light' ? 'Dark theme' : 'Light theme'}
          onClick={onToggleTheme}
        >
          {theme === 'light' ? (
            <Moon size={16} strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <Sun size={16} strokeWidth={1.75} aria-hidden="true" />
          )}
        </button>

        {/* User Initials Menu */}
        {user && (
          <div ref={userMenuContainerRef} style={{ position: 'relative' }}>
            <button
              type="button"
              aria-label={`Account menu for ${user.displayName}`}
              aria-haspopup="menu"
              aria-expanded={userMenuOpen}
              onClick={() => {
                setUserMenuOpen((prev) => !prev);
                setAlertsOpen(false);
              }}
              style={{
                width: '36px',
                height: '36px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-strong)',
                background: 'var(--bg-surface)',
                color: 'var(--emerald-primary)',
                fontFamily: 'var(--font-sans)',
                fontSize: '0.78rem',
                fontWeight: 700,
                letterSpacing: '0.03em',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {initials}
            </button>

            {userMenuOpen && (
              <div
                role="menu"
                aria-label="User account actions"
                style={{
                  position: 'absolute',
                  top: '44px',
                  right: 0,
                  width: '240px',
                  padding: '8px',
                  zIndex: 80,
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border-glass)',
                  borderRadius: 'var(--radius-md)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                }}
              >
                <div
                  style={{
                    padding: '8px 10px',
                    borderBottom: '1px solid var(--border-glass)',
                    marginBottom: '4px',
                  }}
                >
                  <div style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--text-main)' }}>
                    {user.displayName}
                  </div>
                  <div
                    className="vd-mono"
                    style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '2px' }}
                  >
                    {user.username}
                  </div>
                </div>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setUserMenuOpen(false);
                    switchRole();
                  }}
                  style={{
                    width: '100%',
                    minHeight: '36px',
                    padding: '6px 10px',
                    borderRadius: 'var(--radius-sm)',
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--text-main)',
                    fontSize: '0.84rem',
                    fontWeight: 500,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    textAlign: 'left',
                  }}
                >
                  <RefreshCw size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span>Switch role</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setUserMenuOpen(false);
                    signOut('Signed out');
                  }}
                  style={{
                    width: '100%',
                    minHeight: '36px',
                    padding: '6px 10px',
                    borderRadius: 'var(--radius-sm)',
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--rose-danger)',
                    fontSize: '0.84rem',
                    fontWeight: 500,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    textAlign: 'left',
                  }}
                >
                  <LogOut size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span>Sign out</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
};
