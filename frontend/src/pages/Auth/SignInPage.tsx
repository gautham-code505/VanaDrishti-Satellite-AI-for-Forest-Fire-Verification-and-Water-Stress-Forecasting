import React, { FormEvent, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Eye,
  Flame,
  Footprints,
  LogIn,
  LucideIcon,
  Map,
  RefreshCw,
  Shield,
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

export const SignInPage: React.FC = () => {
  const { signIn, signInWithPassword, authBanner, clearBanner } = useAuth();
  const [accounts, setAccounts] = useState<User[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [signingInUsername, setSigningInUsername] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [username, setUsername] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [nonce, setNonce] = useState<number>(0);

  useEffect(() => {
    let cancelled = false;
    setLoadingAccounts(true);
    setLoadError(null);
    fetchRoleAccounts()
      .then((list) => {
        if (cancelled) return;
        setAccounts(list);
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
  }, [nonce]);

  const handleSelectRole = async (selectedUsername: string) => {
    setSigningInUsername(selectedUsername);
    setSubmitError(null);
    clearBanner();
    try {
      await signIn(selectedUsername);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Sign-in failed.');
      setSigningInUsername(null);
    }
  };

  const handlePasswordSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSigningInUsername(username);
    setSubmitError(null);
    clearBanner();
    try {
      await signInWithPassword(username, password);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Wrong username or password.');
      setSigningInUsername(null);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        background: 'var(--bg-dark)',
        color: 'var(--text-main)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '28px 18px',
      }}
    >
      <div style={{ width: '100%', maxWidth: '960px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
        {/* Header */}
        <header
          className="glass-panel"
          style={{
            padding: '24px 28px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '16px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <div
              style={{
                width: '48px',
                height: '48px',
                borderRadius: '12px',
                background: 'var(--emerald-primary)',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Flame size={26} aria-hidden="true" />
            </div>
            <div>
              <h1 style={{ fontSize: '1.55rem', fontWeight: 800, margin: 0, color: 'var(--text-main)' }}>
                VanaDrishti
              </h1>
              <p style={{ fontSize: '0.88rem', color: 'var(--text-muted)', margin: '2px 0 0' }}>
                Forest fire and water decision support · Nilgiri &amp; Western Ghats Reserves
              </p>
            </div>
          </div>

          <span className="badge badge-safe">Select Role to Enter</span>
        </header>

        {authBanner && (
          <div
            role="alert"
            className="glass-panel"
            style={{
              padding: '12px 16px',
              borderColor: 'var(--amber-warning)',
              background: 'var(--amber-glow)',
              color: 'var(--text-main)',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              fontWeight: 600,
              fontSize: '0.88rem',
            }}
          >
            <AlertTriangle size={18} color="var(--amber-warning)" aria-hidden="true" />
            <span>{authBanner}</span>
          </div>
        )}

        {(submitError || loadError) && (
          <div
            role="alert"
            className="glass-panel"
            style={{
              padding: '12px 16px',
              borderColor: 'var(--rose-danger)',
              background: 'var(--rose-glow)',
              color: 'var(--text-main)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '10px',
              fontWeight: 600,
              fontSize: '0.88rem',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <AlertTriangle size={18} color="var(--rose-danger)" aria-hidden="true" />
              {submitError || loadError}
            </span>
            {loadError && (
              <button
                type="button"
                onClick={() => setNonce((n) => n + 1)}
                className="btn-primary"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem' }}
              >
                <RefreshCw size={14} aria-hidden="true" /> Retry
              </button>
            )}
          </div>
        )}

        {loadingAccounts ? (
          <div className="glass-panel" style={{ padding: '32px', display: 'flex', alignItems: 'center', gap: '12px' }}>
            <progress aria-label="Loading role accounts" />
            <span style={{ color: 'var(--text-muted)' }}>Loading available roles...</span>
          </div>
        ) : accounts.length > 0 ? (
          /* Role Picker Cards (no password field) */
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))',
              gap: '16px',
            }}
          >
            {accounts.map((account) => {
              const Icon = ROLE_ICON[account.role] ?? Shield;
              const roleMeta = ROLE_DISPLAY[account.role];
              const isLoadingThis = signingInUsername === account.username;

              return (
                <button
                  key={account.id}
                  type="button"
                  disabled={Boolean(signingInUsername)}
                  onClick={() => handleSelectRole(account.username)}
                  className="glass-panel"
                  style={{
                    textAlign: 'left',
                    padding: '20px',
                    cursor: signingInUsername ? 'wait' : 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px',
                    border: '1px solid var(--border-glass)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                    <div
                      style={{
                        width: '40px',
                        height: '40px',
                        borderRadius: '10px',
                        background: 'var(--emerald-glow)',
                        color: 'var(--emerald-primary)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <Icon size={20} />
                    </div>
                    <span className="badge badge-ai">{roleMeta?.label ?? account.role}</span>
                  </div>

                  <div>
                    <div style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--text-main)' }}>
                      {account.displayName}
                    </div>
                    <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--emerald-primary)', marginTop: '2px' }}>
                      {formatUserArea(account)}
                    </div>
                  </div>

                  <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.45 }}>
                    {roleMeta?.summary ?? ''}
                  </p>

                  <div
                    style={{
                      marginTop: 'auto',
                      paddingTop: '8px',
                      borderTop: '1px solid var(--border-glass)',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      color: 'var(--emerald-primary)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-dim)' }}>
                      {account.username}
                    </span>
                    <span>{isLoadingThis ? 'Signing in...' : 'Enter as role →'}</span>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          /* Fallback username/password form when ROLE_PICKER=0 */
          <form
            onSubmit={handlePasswordSubmit}
            className="glass-panel"
            style={{
              maxWidth: '420px',
              width: '100%',
              alignSelf: 'center',
              padding: '28px',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
            }}
          >
            <h2 style={{ fontSize: '1.15rem', fontWeight: 800, margin: 0 }}>Sign In</h2>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', margin: 0 }}>
              Role picker is turned off on this server. Enter your account credentials.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <label htmlFor="login-username" style={{ fontSize: '0.78rem', fontWeight: 700 }}>
                Username
              </label>
              <input
                id="login-username"
                name="username"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. rfo.masinagudi"
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <label htmlFor="login-password" style={{ fontSize: '0.78rem', fontWeight: 700 }}>
                Password
              </label>
              <input
                id="login-password"
                name="password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <button
              type="submit"
              disabled={Boolean(signingInUsername)}
              className="btn-primary"
              style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px', minHeight: '40px' }}
            >
              <LogIn size={16} aria-hidden="true" />
              <span>{signingInUsername ? 'Signing in...' : 'Sign In'}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
