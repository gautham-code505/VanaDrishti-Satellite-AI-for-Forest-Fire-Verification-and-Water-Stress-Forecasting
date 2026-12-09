import React, { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Eye,
  EyeOff,
  Footprints,
  Loader2,
  LogIn,
  LucideIcon,
  Map,
  Moon,
  RefreshCw,
  Shield,
  Sun,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { ROLE_DISPLAY, formatUserArea } from '../../config/roles';
import { fetchRoleAccounts, loginWithPassword } from '../../services/authService';
import { usePrefersReducedMotion } from '../../hooks/useMotion';
import { Role, User } from '../../types/auth';
import { WesternGhatsBackdrop } from '../../components/auth/WesternGhatsBackdrop';
import { SkeletonCard } from '../../components/ui/Skeleton';

const ROLE_ICON: Record<Role, LucideIcon> = {
  FIELD_DIRECTOR: Shield,
  RANGE_OFFICER: Map,
  FIELD_STAFF: Footprints,
  ANALYST: BarChart3,
  VIEWER: Eye,
};

interface SignInPageProps {
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
}

export const SignInPage: React.FC<SignInPageProps> = ({
  theme = 'light',
  onToggleTheme,
}) => {
  const {
    completeSession,
    authBanner,
    clearBanner,
    preselectedUsername,
    shouldFocusPassword,
    clearFocusPassword,
  } = useAuth();
  const reducedMotion = usePrefersReducedMotion();

  const [accounts, setAccounts] = useState<User[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [exiting, setExiting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [selectedUsername, setSelectedUsername] = useState<string>(preselectedUsername ?? '');
  const [displayedUsername, setDisplayedUsername] = useState<string>(preselectedUsername ?? '');
  const [manualUsername, setManualUsername] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [nonce, setNonce] = useState<number>(0);

  const passwordInputRef = useRef<HTMLInputElement | null>(null);
  const passwordWrapRef = useRef<HTMLDivElement | null>(null);
  const crossfadeRef = useRef<HTMLDivElement | null>(null);
  const crossfadeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoadingAccounts(true);
    setLoadError(null);
    fetchRoleAccounts()
      .then((list) => {
        if (cancelled) return;
        setAccounts(list);
        if (list.length > 0) {
          const preferred =
            preselectedUsername && list.some((a) => a.username === preselectedUsername)
              ? preselectedUsername
              : list[0].username;
          setSelectedUsername((prev) => {
            const next = prev && list.some((a) => a.username === prev) ? prev : preferred;
            setDisplayedUsername(next);
            return next;
          });
        }
        setLoadingAccounts(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadError(
          err instanceof Error ? err.message : 'Unable to reach backend authentication service.'
        );
        setLoadingAccounts(false);
      });
    return () => {
      cancelled = true;
    };
  }, [nonce, preselectedUsername]);

  // Focus password input when returning from Switch role.
  useEffect(() => {
    if (!loadingAccounts && shouldFocusPassword) {
      if (preselectedUsername && accounts.some((a) => a.username === preselectedUsername)) {
        setSelectedUsername(preselectedUsername);
        setDisplayedUsername(preselectedUsername);
      }
      const id = requestAnimationFrame(() => {
        passwordInputRef.current?.focus();
      });
      clearFocusPassword();
      return () => cancelAnimationFrame(id);
    }
  }, [loadingAccounts, shouldFocusPassword, preselectedUsername, accounts, clearFocusPassword]);

  useEffect(() => {
    return () => {
      if (crossfadeTimerRef.current) {
        window.clearTimeout(crossfadeTimerRef.current);
      }
    };
  }, []);

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.username === selectedUsername) ?? accounts[0] ?? null,
    [accounts, selectedUsername]
  );

  const displayedAccount = useMemo(
    () => accounts.find((a) => a.username === displayedUsername) ?? selectedAccount,
    [accounts, displayedUsername, selectedAccount]
  );

  const handleChooseRole = (accountUsername: string) => {
    setSubmitError(null);
    clearBanner();

    if (accountUsername === selectedUsername) {
      passwordInputRef.current?.focus();
      return;
    }

    setSelectedUsername(accountUsername);

    const el = crossfadeRef.current;
    if (!el || reducedMotion || typeof el.animate !== 'function') {
      setDisplayedUsername(accountUsername);
      requestAnimationFrame(() => passwordInputRef.current?.focus());
      return;
    }

    if (crossfadeTimerRef.current) {
      window.clearTimeout(crossfadeTimerRef.current);
    }

    // Old out 120ms, then new in 180ms with 6px slide
    el.animate(
      [
        { opacity: 1, transform: 'translateX(0)' },
        { opacity: 0, transform: 'translateX(-6px)' },
      ],
      { duration: 120, easing: 'ease-out', fill: 'forwards' }
    );

    crossfadeTimerRef.current = window.setTimeout(() => {
      setDisplayedUsername(accountUsername);
      requestAnimationFrame(() => {
        const target = crossfadeRef.current;
        if (target && typeof target.animate === 'function') {
          target.animate(
            [
              { opacity: 0, transform: 'translateX(6px)' },
              { opacity: 1, transform: 'translateX(0)' },
            ],
            { duration: 180, easing: 'ease-out', fill: 'forwards' }
          );
        }
        passwordInputRef.current?.focus();
      });
    }, 120);
  };

  const triggerPasswordShake = () => {
    const el = passwordWrapRef.current;
    if (!el || reducedMotion || typeof el.animate !== 'function') return;
    el.animate(
      [
        { transform: 'translateX(0)' },
        { transform: 'translateX(-6px)' },
        { transform: 'translateX(6px)' },
        { transform: 'translateX(-6px)' },
        { transform: 'translateX(6px)' },
        { transform: 'translateX(-4px)' },
        { transform: 'translateX(0)' },
      ],
      { duration: 300, easing: 'ease-out' }
    );
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const loginUser = accounts.length > 0 ? selectedAccount?.username ?? '' : manualUsername.trim();
    if (!loginUser) {
      setSubmitError('Select a role account first.');
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    clearBanner();
    try {
      const tokenResponse = await loginWithPassword(loginUser, password);
      if (reducedMotion) {
        completeSession(tokenResponse);
      } else {
        setExiting(true);
        window.setTimeout(() => {
          completeSession(tokenResponse);
        }, 180);
      }
    } catch {
      setSubmitError(
        accounts.length > 0
          ? 'Wrong password for this role.'
          : 'Wrong username or password.'
      );
      setSubmitting(false);
      triggerPasswordShake();
      requestAnimationFrame(() => passwordInputRef.current?.focus());
    }
  };

  const isQuietSignedOut = authBanner === 'Signed out';

  return (
    <div
      style={{
        minHeight: '100vh',
        position: 'relative',
        color: 'var(--text-main)',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <WesternGhatsBackdrop theme={theme} />

      {/* Top Bar */}
      <header
        style={{
          position: 'relative',
          zIndex: 2,
          height: '56px',
          padding: '0 24px',
          background: 'var(--signin-glass-bg)',
          backdropFilter: 'blur(6px)',
          WebkitBackdropFilter: 'blur(6px)',
          borderBottom: '1px solid var(--border-glass)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '16px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '12px', minWidth: 0 }}>
          <span
            style={{
              fontFamily: 'var(--font-serif)',
              fontSize: '1.25rem',
              fontWeight: 700,
              color: 'var(--text-main)',
              letterSpacing: '-0.01em',
            }}
          >
            VanaDrishti
          </span>
          <span
            style={{
              fontSize: '0.82rem',
              color: 'var(--text-muted)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            Forest fire and water decision support
          </span>
        </div>

        {onToggleTheme && (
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
        )}
      </header>

      {/* Main Container */}
      <main
        className={exiting ? 'vd-signin-exiting' : undefined}
        style={{
          position: 'relative',
          zIndex: 2,
          flex: 1,
          width: '100%',
          maxWidth: '960px',
          margin: '0 auto',
          padding: '32px 24px 48px',
          display: 'flex',
          flexDirection: 'column',
          gap: '24px',
          justifyContent: 'center',
        }}
      >
        <div className="vd-signin-heading-enter">
          <h1
            style={{
              fontFamily: 'var(--font-serif)',
              fontSize: '1.5rem',
              fontWeight: 600,
              color: 'var(--text-main)',
              margin: 0,
            }}
          >
            Officer Sign In
          </h1>
          <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)', margin: '6px 0 0' }}>
            {accounts.length > 0
              ? 'Choose your role in the Nilgiri and Western Ghats reserves and enter your password.'
              : 'Enter your assigned username and password to access reserve operations.'}
          </p>
        </div>

        {authBanner &&
          (isQuietSignedOut ? (
            <p
              role="status"
              style={{
                margin: 0,
                fontSize: '0.875rem',
                fontWeight: 500,
                color: 'var(--text-muted)',
              }}
            >
              Signed out
            </p>
          ) : (
            <div
              role="alert"
              className="vd-signin-card"
              style={{
                padding: '10px 14px',
                borderColor: 'var(--amber-warning)',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontSize: '0.875rem',
                fontWeight: 500,
              }}
            >
              <AlertTriangle size={16} strokeWidth={1.75} color="var(--amber-warning)" aria-hidden="true" />
              <span>{authBanner}</span>
            </div>
          ))}

        {loadError && (
          <div
            role="alert"
            className="vd-signin-card"
            style={{
              padding: '10px 14px',
              borderColor: 'var(--rose-danger)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '10px',
              fontSize: '0.875rem',
              fontWeight: 500,
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <AlertTriangle size={16} strokeWidth={1.75} color="var(--rose-danger)" aria-hidden="true" />
              {loadError}
            </span>
            <button
              type="button"
              onClick={() => setNonce((n) => n + 1)}
              className="vd-btn vd-btn-secondary"
            >
              <RefreshCw size={15} strokeWidth={1.75} aria-hidden="true" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {loadingAccounts ? (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
              gap: '24px',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <SkeletonCard lines={2} minHeight={64} />
              <SkeletonCard lines={2} minHeight={64} />
              <SkeletonCard lines={2} minHeight={64} />
            </div>
            <SkeletonCard lines={4} minHeight={260} />
          </div>
        ) : accounts.length > 0 ? (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
              gap: '24px',
              alignItems: 'start',
            }}
          >
            {/* Left: Role Chooser Cards */}
            <section aria-label="Available roles" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div className="vd-small-caps" style={{ marginBottom: '4px' }}>
                1. Choose Role
              </div>

              {accounts.map((account, idx) => {
                const Icon = ROLE_ICON[account.role] ?? Shield;
                const roleMeta = ROLE_DISPLAY[account.role];
                const isSelected = selectedAccount?.username === account.username;

                return (
                  <button
                    key={account.id}
                    type="button"
                    aria-pressed={isSelected}
                    disabled={submitting || exiting}
                    onClick={() => handleChooseRole(account.username)}
                    className={`vd-signin-card vd-role-card${isSelected ? ' is-selected' : ''}`}
                    style={{
                      ['--stagger-index' as string]: idx,
                      width: '100%',
                      textAlign: 'left',
                      padding: '12px 14px 12px 16px',
                      background: isSelected ? 'var(--emerald-tint)' : 'var(--signin-glass-bg)',
                      borderColor: isSelected ? 'var(--emerald-primary)' : 'var(--border-glass)',
                      cursor: submitting ? 'wait' : 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                      color: 'var(--text-main)',
                    }}
                  >
                    <span className="vd-role-bar" aria-hidden="true" />
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '0.92rem' }}>
                        <Icon
                          size={16}
                          strokeWidth={1.75}
                          className="vd-role-icon"
                          color={isSelected ? 'var(--emerald-primary)' : 'var(--text-muted)'}
                          aria-hidden="true"
                        />
                        <span>{account.displayName}</span>
                      </span>
                      <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                        {roleMeta?.label ?? account.role}
                      </span>
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        flexWrap: 'wrap',
                        paddingLeft: '24px',
                      }}
                    >
                      <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {formatUserArea(account)}
                      </span>
                      <span className="vd-mono" style={{ fontSize: '0.74rem', color: 'var(--text-dim)' }}>
                        {account.username}
                      </span>
                    </div>
                  </button>
                );
              })}
            </section>

            {/* Right: Password Sign-In Panel */}
            <form
              onSubmit={handleSubmit}
              className="vd-signin-card vd-signin-panel-enter"
              style={{
                padding: '24px',
                display: 'flex',
                flexDirection: 'column',
                gap: '16px',
              }}
            >
              <div>
                <div className="vd-small-caps">2. Enter Password</div>
                {displayedAccount && (
                  <div ref={crossfadeRef} style={{ marginTop: '8px' }}>
                    <div
                      style={{
                        fontFamily: 'var(--font-serif)',
                        fontSize: '1.2rem',
                        fontWeight: 600,
                        color: 'var(--text-main)',
                      }}
                    >
                      {displayedAccount.displayName}
                    </div>
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                      {ROLE_DISPLAY[displayedAccount.role]?.label ?? displayedAccount.role} ·{' '}
                      {formatUserArea(displayedAccount)}
                    </div>
                    <div
                      className="vd-mono"
                      style={{
                        fontSize: '0.78rem',
                        color: 'var(--text-dim)',
                        marginTop: '4px',
                      }}
                    >
                      {displayedAccount.username}
                    </div>
                    <p
                      style={{
                        fontSize: '0.8rem',
                        color: 'var(--text-muted)',
                        margin: '8px 0 0',
                        lineHeight: 1.45,
                      }}
                    >
                      {ROLE_DISPLAY[displayedAccount.role]?.summary ?? ''}
                    </p>
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label htmlFor="signin-password" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                  Password
                </label>
                <div ref={passwordWrapRef} style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <input
                    ref={passwordInputRef}
                    id="signin-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    aria-invalid={Boolean(submitError)}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (submitError) setSubmitError(null);
                    }}
                    placeholder="Enter password"
                    style={{
                      flex: 1,
                      minHeight: '40px',
                      padding: '8px 12px',
                      fontSize: '0.9rem',
                      background: 'var(--bg-surface)',
                      border: `1px solid ${submitError ? 'var(--rose-danger)' : 'var(--border-glass)'}`,
                      borderRadius: '6px',
                      color: 'var(--text-main)',
                    }}
                  />
                  <button
                    type="button"
                    className="vd-icon-btn"
                    style={{ width: '40px', height: '40px' }}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((prev) => !prev)}
                  >
                    {showPassword ? (
                      <EyeOff size={16} strokeWidth={1.75} aria-hidden="true" />
                    ) : (
                      <Eye size={16} strokeWidth={1.75} aria-hidden="true" />
                    )}
                  </button>
                </div>

                {submitError && (
                  <p
                    role="alert"
                    style={{
                      margin: '2px 0 0',
                      fontSize: '0.8rem',
                      fontWeight: 600,
                      color: 'var(--rose-danger)',
                    }}
                  >
                    {submitError}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting || exiting || !selectedAccount}
                className="vd-btn vd-btn-primary"
                style={{ minHeight: '40px', fontSize: '0.9rem' }}
              >
                {submitting ? (
                  <>
                    <Loader2 size={16} strokeWidth={1.75} className="vd-spin" aria-hidden="true" />
                    <span>Signing in...</span>
                  </>
                ) : (
                  <>
                    <LogIn size={16} strokeWidth={1.75} aria-hidden="true" />
                    <span>Sign in</span>
                  </>
                )}
              </button>

              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-glass)',
                  background: 'var(--bg-card)',
                  fontSize: '0.76rem',
                  color: 'var(--text-muted)',
                  textAlign: 'center',
                }}
              >
                Demo access · password <span className="vd-mono">1234</span>
              </div>
            </form>
          </div>
        ) : (
          /* Fallback username/password form when ROLE_PICKER=0 */
          <form
            onSubmit={handleSubmit}
            className="vd-signin-card vd-signin-panel-enter"
            style={{
              maxWidth: '420px',
              width: '100%',
              padding: '24px',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label htmlFor="login-username" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                Username
              </label>
              <input
                id="login-username"
                name="username"
                required
                autoComplete="username"
                value={manualUsername}
                onChange={(e) => setManualUsername(e.target.value)}
                placeholder="e.g. rfo.masinagudi"
                style={{
                  minHeight: '40px',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '0.88rem',
                }}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label htmlFor="login-password" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                Password
              </label>
              <div ref={passwordWrapRef}>
                <input
                  ref={passwordInputRef}
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  aria-invalid={Boolean(submitError)}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (submitError) setSubmitError(null);
                  }}
                  style={{ width: '100%', minHeight: '40px', fontSize: '0.9rem' }}
                />
              </div>
              {submitError && (
                <p role="alert" style={{ margin: '2px 0 0', fontSize: '0.8rem', fontWeight: 600, color: 'var(--rose-danger)' }}>
                  {submitError}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting || exiting}
              className="vd-btn vd-btn-primary"
              style={{ minHeight: '40px', fontSize: '0.9rem' }}
            >
              {submitting ? (
                <>
                  <Loader2 size={16} strokeWidth={1.75} className="vd-spin" aria-hidden="true" />
                  <span>Signing in...</span>
                </>
              ) : (
                <>
                  <LogIn size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span>Sign in</span>
                </>
              )}
            </button>
          </form>
        )}
      </main>
    </div>
  );
};
