import React, { useEffect, useState } from 'react';
import { History, RefreshCw } from 'lucide-react';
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div className="glass-panel" style={{ padding: '20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <History size={24} color="var(--emerald-primary)" />
          <div>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 800, margin: 0 }}>Audit Log</h2>
            <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: 0 }}>
              Every authentication, dispatch, incident, patrol, field report and user change
            </p>
          </div>
        </div>
        <button type="button" onClick={() => setNonce((n) => n + 1)} className="btn-primary" style={{ fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <RefreshCw size={13} /> Refresh
        </button>
      </div>

      <section className="glass-panel" style={{ padding: '20px' }}>
        {loading ? (
          <progress aria-label="Loading audit log" />
        ) : error ? (
          <div role="alert" style={{ color: 'var(--rose-danger)', fontWeight: 600 }}>{error}</div>
        ) : entries.length === 0 ? (
          <p style={{ color: 'var(--text-muted)', margin: 0 }}>No audit entries recorded yet.</p>
        ) : (
          <div className="table-wrapper">
            <table className="tanker-table">
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-glass)', color: 'var(--text-muted)' }}>
                  <th scope="col" style={{ padding: '8px 10px' }}>Time</th>
                  <th scope="col" style={{ padding: '8px 10px' }}>User</th>
                  <th scope="col" style={{ padding: '8px 10px' }}>Role</th>
                  <th scope="col" style={{ padding: '8px 10px' }}>Action</th>
                  <th scope="col" style={{ padding: '8px 10px' }}>Target</th>
                  <th scope="col" style={{ padding: '8px 10px' }}>Detail</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id} style={{ borderBottom: '1px solid var(--border-glass)' }}>
                    <td data-label="Time" style={{ padding: '10px', fontFamily: 'var(--font-mono)', fontSize: '0.75rem' }}>
                      {e.at.slice(0, 19).replace('T', ' ')}
                    </td>
                    <td data-label="User" style={{ padding: '10px', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                      {e.username}
                    </td>
                    <td data-label="Role" style={{ padding: '10px', fontSize: '0.78rem' }}>{e.role}</td>
                    <td data-label="Action" style={{ padding: '10px' }}>
                      <span className="badge badge-ai">{e.action}</span>
                    </td>
                    <td data-label="Target" style={{ padding: '10px', fontFamily: 'var(--font-mono)', fontSize: '0.76rem' }}>
                      {[e.targetType, e.targetId].filter(Boolean).join(': ') || '—'}
                    </td>
                    <td data-label="Detail" style={{ padding: '10px', color: 'var(--text-muted)' }}>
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
