import React, { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Eye,
  EyeOff,
  Footprints,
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
import { fetchRoleAccounts } from '../../services/authService';
import { Role, User } from '../../types/auth';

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
    signInWithPassword,
    authBanner,
    clearBanner,
    preselectedUsername,
    shouldFocusPassword,
    clearFocusPassword,
  } = useAuth();

  const [accounts, setAccounts] = useState<User[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [selectedUsername, setSelectedUsername] = useState<string>(preselectedUsername ?? '');
  const [manualUsername, setManualUsername] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [nonce, setNonce] = useState<number>(0);

  const passwordInputRef = useRef<HTMLInputElement | null>(null);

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
          setSelectedUsername((prev) =>
            prev && list.some((a) => a.username === prev) ? prev : preferred
          );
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
      }
      const id = requestAnimationFrame(() => {
        passwordInputRef.current?.focus();
      });
      clearFocusPassword();
      return () => cancelAnimationFrame(id);
    }
  }, [loadingAccounts, shouldFocusPassword, preselectedUsername, accounts, clearFocusPassword]);

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.username === selectedUsername) ?? accounts[0] ?? null,
    [accounts, selectedUsername]
  );

  const handleChooseRole = (accountUsername: string) => {
    setSelectedUsername(accountUsername);
    setSubmitError(null);
    clearBanner();
    requestAnimationFrame(() => {
      passwordInputRef.current?.focus();
    });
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
      await signInWithPassword(loginUser, password);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Wrong username or password');
      setSubmitting(false);
    }
  };

  const isQuietSignedOut = authBanner === 'Signed out';

  return (
    <div
      style={{
        minHeight: '100vh',
        background: 'var(--bg-dark)',
        color: 'var(--text-main)',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Top Bar */}
      <header
        style={{
          height: '56px',
          padding: '0 24px',
          background: 'var(--bg-header)',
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
            aria-label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
            title={theme === 'light' ? 'Dark theme' : 'Light theme'}
            onClick={onToggleTheme}
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '6px',
              border: '1px solid var(--border-glass)',
              background: 'var(--bg-surface)',
              color: 'var(--text-main)',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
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
        style={{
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
        <div>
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

        {authBanner && (
          isQuietSignedOut ? (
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
              style={{
                padding: '10px 14px',
                borderRadius: '6px',
                border: '1px solid var(--amber-warning)',
                background: 'var(--bg-surface)',
                color: 'var(--text-main)',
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
          )
        )}

        {(submitError || loadError) && (
          <div
            role="alert"
            style={{
              padding: '10px 14px',
              borderRadius: '6px',
              border: '1px solid var(--rose-danger)',
              background: 'var(--bg-surface)',
              color: 'var(--text-main)',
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
              {submitError || loadError}
            </span>
            {loadError && (
              <button
                type="button"
                onClick={() => setNonce((n) => n + 1)}
                style={{
                  minHeight: '36px',
                  padding: '0 12px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-glass)',
                  background: 'var(--bg-surface)',
                  color: 'var(--text-main)',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <RefreshCw size={15} strokeWidth={1.75} aria-hidden="true" />
                <span>Retry</span>
              </button>
            )}
          </div>
        )}

        {loadingAccounts ? (
          <div
            style={{
              padding: '24px',
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-glass)',
              borderRadius: '8px',
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
            }}
          >
            <progress aria-label="Loading role accounts" />
            <span style={{ color: 'var(--text-muted)', fontSize: '0.875rem' }}>
              Loading role accounts...
            </span>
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
            {/* Left: Role Chooser List */}
            <section aria-label="Available roles" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div
                style={{
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  letterSpacing: '0.06em',
                  textTransform: 'uppercase',
                  color: 'var(--text-muted)',
                  marginBottom: '4px',
                }}
              >
                1. Choose Role
              </div>

              {accounts.map((account) => {
                const Icon = ROLE_ICON[account.role] ?? Shield;
                const roleMeta = ROLE_DISPLAY[account.role];
                const isSelected = selectedAccount?.username === account.username;

                return (
                  <button
                    key={account.id}
                    type="button"
                    aria-pressed={isSelected}
                    disabled={submitting}
                    onClick={() => handleChooseRole(account.username)}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      padding: '12px 14px',
                      borderRadius: '6px',
                      background: isSelected ? 'var(--bg-surface)' : 'var(--bg-card)',
                      border: `1px solid ${isSelected ? 'var(--emerald-primary)' : 'var(--border-glass)'}`,
                      borderLeftWidth: isSelected ? '3px' : '1px',
                      borderLeftColor: isSelected ? 'var(--emerald-primary)' : 'var(--border-glass)',
                      cursor: submitting ? 'wait' : 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                      color: 'var(--text-main)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '0.92rem' }}>
                        <Icon size={16} strokeWidth={1.75} color="var(--emerald-primary)" aria-hidden="true" />
                        <span>{account.displayName}</span>
                      </span>
                      <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                        {roleMeta?.label ?? account.role}
                      </span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', paddingLeft: '24px' }}>
                      <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {formatUserArea(account)}
                      </span>
                      <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.74rem', color: 'var(--text-dim)' }}>
                        {account.username}
                      </span>
                    </div>
                  </button>
                );
              })}
            </section>

            {/* Right: Password Sign-In Form */}
            <form
              onSubmit={handleSubmit}
              style={{
                padding: '24px',
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-glass)',
                borderRadius: '8px',
                display: 'flex',
                flexDirection: 'column',
                gap: '16px',
              }}
            >
              <div>
                <div
                  style={{
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    letterSpacing: '0.06em',
                    textTransform: 'uppercase',
                    color: 'var(--text-muted)',
                  }}
                >
                  2. Enter Password
                </div>
                {selectedAccount && (
                  <div style={{ marginTop: '8px' }}>
                    <div
                      style={{
                        fontFamily: 'var(--font-serif)',
                        fontSize: '1.2rem',
                        fontWeight: 600,
                        color: 'var(--text-main)',
                      }}
                    >
                      {selectedAccount.displayName}
                    </div>
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                      {ROLE_DISPLAY[selectedAccount.role]?.label ?? selectedAccount.role} ·{' '}
                      {formatUserArea(selectedAccount)}
                    </div>
                    <div
                      style={{
                        fontFamily: 'var(--font-mono)',
                        fontSize: '0.78rem',
                        color: 'var(--text-dim)',
                        marginTop: '4px',
                      }}
                    >
                      {selectedAccount.username}
                    </div>
                    <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: '8px 0 0', lineHeight: 1.45 }}>
                      {ROLE_DISPLAY[selectedAccount.role]?.summary ?? ''}
                    </p>
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label htmlFor="signin-password" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                  Password
                </label>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <input
                    ref={passwordInputRef}
                    id="signin-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    style={{
                      flex: 1,
                      minHeight: '40px',
                      padding: '8px 12px',
                      fontSize: '0.9rem',
                      background: 'var(--bg-card)',
                      border: '1px solid var(--border-glass)',
                      borderRadius: '6px',
                      color: 'var(--text-main)',
                    }}
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((prev) => !prev)}
                    style={{
                      minWidth: '40px',
                      height: '40px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-glass)',
                      background: 'var(--bg-surface)',
                      color: 'var(--text-muted)',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {showPassword ? (
                      <EyeOff size={16} strokeWidth={1.75} aria-hidden="true" />
                    ) : (
                      <Eye size={16} strokeWidth={1.75} aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting || !selectedAccount}
                style={{
                  minHeight: '40px',
                  padding: '0 16px',
                  borderRadius: '6px',
                  border: 'none',
                  background: 'var(--btn-primary-bg)',
                  color: '#FFFFFF',
                  fontSize: '0.9rem',
                  fontWeight: 600,
                  cursor: submitting ? 'wait' : 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                }}
              >
                <LogIn size={16} strokeWidth={1.75} aria-hidden="true" />
                <span>{submitting ? 'Signing in...' : 'Sign in'}</span>
              </button>
            </form>
          </div>
        ) : (
          /* Fallback username/password form when ROLE_PICKER=0 */
          <form
            onSubmit={handleSubmit}
            style={{
              maxWidth: '420px',
              width: '100%',
              padding: '24px',
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-glass)',
              borderRadius: '8px',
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
              <input
                ref={passwordInputRef}
                id="login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                style={{ minHeight: '40px', fontSize: '0.9rem' }}
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              style={{
                minHeight: '40px',
                padding: '0 16px',
                borderRadius: '6px',
                border: 'none',
                background: 'var(--btn-primary-bg)',
                color: '#FFFFFF',
                fontSize: '0.9rem',
                fontWeight: 600,
                cursor: submitting ? 'wait' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
              }}
            >
              <LogIn size={16} strokeWidth={1.75} aria-hidden="true" />
              <span>{submitting ? 'Signing in...' : 'Sign in'}</span>
            </button>
          </form>
        )}
      </main>
    </div>
  );
};
