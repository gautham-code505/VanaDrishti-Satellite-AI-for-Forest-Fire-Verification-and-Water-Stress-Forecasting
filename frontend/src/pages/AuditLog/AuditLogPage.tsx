import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { PageHeader } from '../../components/ui/PageHeader';
import { StatusDot } from '../../components/ui/StatusDot';
import { fetchAuditLog } from '../../services/usersService';
import { AuditEntry } from '../../types/auth';

export const AuditLogPage: React.FC = () => {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState<number>(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchAuditLog(100)
      .then((rows) => {
        if (cancelled) return;
        setEntries(rows);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Unable to load audit log.');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [nonce]);

  return (
    <div className="vd-page">
      <PageHeader
        title="Audit Log"
        subtitle="Chronological trail of sign-ins, dispatches, incidents, patrols, field reports and user updates."
        actions={
          <button
            type="button"
            onClick={() => setNonce((n) => n + 1)}
            className="vd-btn vd-btn-secondary"
          >
            <RefreshCw size={16} strokeWidth={1.75} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        }
      />

      <section className="vd-surface" style={{ padding: '16px' }}>
        {loading ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px' }}>
            <progress aria-label="Loading audit log" />
            <span style={{ color: 'var(--text-muted)', fontSize: '0.86rem' }}>Loading audit log...</span>
          </div>
        ) : error ? (
          <div role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '12px' }}>
            <span style={{ color: 'var(--rose-danger)', fontWeight: 600 }}>{error}</span>
            <button type="button" onClick={() => setNonce((n) => n + 1)} className="vd-btn vd-btn-secondary">
              <RefreshCw size={16} strokeWidth={1.75} aria-hidden="true" />
              <span>Retry</span>
            </button>
          </div>
        ) : entries.length === 0 ? (
          <div style={{ padding: '16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
            <p style={{ color: 'var(--text-muted)', margin: 0, fontSize: '0.88rem' }}>
              No audit entries recorded yet.
            </p>
            <button type="button" onClick={() => setNonce((n) => n + 1)} className="vd-btn vd-btn-secondary">
              <RefreshCw size={16} strokeWidth={1.75} aria-hidden="true" />
              <span>Check again</span>
            </button>
          </div>
        ) : (
          <div className="table-wrapper">
            <table className="vd-table">
              <thead>
                <tr>
                  <th scope="col">Time</th>
                  <th scope="col">User</th>
                  <th scope="col">Role</th>
                  <th scope="col">Action</th>
                  <th scope="col">Target</th>
                  <th scope="col">Detail</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id}>
                    <td data-label="Time" className="vd-mono" style={{ fontSize: '0.78rem', whiteSpace: 'nowrap' }}>
                      {e.at.slice(0, 19).replace('T', ' ')}
                    </td>
                    <td data-label="User" className="vd-mono" style={{ fontWeight: 500 }}>
                      {e.username}
                    </td>
                    <td data-label="Role" style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                      {e.role}
                    </td>
                    <td data-label="Action">
                      <StatusDot
                        label={e.action}
                        tone={e.action.includes('DISPATCH') || e.action.includes('CREATE') ? 'fire' : 'forest'}
                        mono
                      />
                    </td>
                    <td data-label="Target" className="vd-mono" style={{ fontSize: '0.78rem' }}>
                      {[e.targetType, e.targetId].filter(Boolean).join(': ') || '—'}
                    </td>
                    <td data-label="Detail" style={{ color: 'var(--text-muted)' }}>
                      {e.detail || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
