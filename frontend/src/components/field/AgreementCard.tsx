import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw } from 'lucide-react';
import { AgreementSummary } from '../../types/auth';
import { fetchFieldAgreement } from '../../services/fieldService';

interface AgreementCardProps {
  reserve?: string;
  refreshTrigger?: number;
}

export const AgreementCard: React.FC<AgreementCardProps> = ({
  reserve,
  refreshTrigger = 0,
}) => {
  const [data, setData] = useState<AgreementSummary | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState<number>(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchFieldAgreement(reserve)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Unable to load agreement summary.');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reserve, refreshTrigger, nonce]);

  const pct =
    data && data.agreement !== null ? Math.round(data.agreement * 100) : null;

  return (
    <section className="glass-panel" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <CheckCircle2 size={18} color="var(--emerald-primary)" aria-hidden="true" />
          <h3 style={{ fontSize: '1rem', fontWeight: 700, margin: 0 }}>
            Model vs. Field Staff Agreement
          </h3>
        </div>

        {!loading && data && (
          <span className="badge badge-safe" style={{ fontSize: '0.75rem', textTransform: 'none' }}>
            {pct !== null
              ? `Model vs field staff: ${pct}% agree, n = ${data.n}`
              : 'Model vs field staff: n = 0 (no completed checks yet)'}
          </span>
        )}
      </div>

      {loading && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--text-muted)' }}>
          <progress aria-label="Loading field agreement" />
          <span style={{ fontSize: '0.84rem' }}>Loading agreement matrix...</span>
        </div>
      )}

      {!loading && error && (
        <div
          role="alert"
          style={{
            padding: '10px 12px',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--rose-glow)',
            border: '1px solid var(--rose-danger)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            fontSize: '0.82rem',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <AlertTriangle size={15} color="var(--rose-danger)" aria-hidden="true" />
            {error}
          </span>
          <button type="button" onClick={() => setNonce((n) => n + 1)} className="btn-primary" style={{ fontSize: '0.75rem', padding: '4px 10px' }}>
            <RefreshCw size={12} aria-hidden="true" /> Retry
          </button>
        </div>
      )}

      {!loading && !error && data && (
        <div className="table-wrapper">
          <table className="tanker-table" style={{ fontSize: '0.82rem' }}>
            <caption className="visually-hidden">3 by 2 confusion matrix of model label vs field verdict</caption>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border-glass)', color: 'var(--text-muted)' }}>
                <th scope="col" style={{ padding: '8px 10px' }}>Model Label</th>
                <th scope="col" style={{ padding: '8px 10px' }}>Staff: Fire</th>
                <th scope="col" style={{ padding: '8px 10px' }}>Staff: No Fire</th>
              </tr>
            </thead>
            <tbody>
              {(
                [
                  { key: 'verified', label: 'Verified (fire)' },
                  { key: 'uncertain', label: 'Uncertain' },
                  { key: 'likely_false', label: 'Likely false (no fire)' },
                ] as const
              ).map((row) => (
                <tr key={row.key} style={{ borderBottom: '1px solid var(--border-glass)' }}>
                  <th scope="row" style={{ padding: '8px 10px', fontWeight: 700 }}>
                    {row.label}
                  </th>
                  <td style={{ padding: '8px 10px', fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--rose-danger)' }}>
                    {data.matrix[row.key].FIRE}
                  </td>
                  <td style={{ padding: '8px 10px', fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--emerald-primary)' }}>
                    {data.matrix[row.key].NO_FIRE}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
