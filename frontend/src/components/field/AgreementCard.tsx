import React, { useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { StatusDot } from '../ui/StatusDot';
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
    <section className="vd-surface" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
        <h3 style={{ fontSize: '0.96rem', fontWeight: 700, margin: 0 }}>
          Model vs. Field Staff Agreement
        </h3>

        {!loading && data && (
          <StatusDot
            label={
              pct !== null
                ? `Model vs field staff: ${pct}% agree, n = ${data.n}`
                : 'Model vs field staff: n = 0 (no completed checks yet)'
            }
            tone={pct !== null && pct >= 70 ? 'forest' : 'neutral'}
          />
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
            background: 'var(--rose-tint)',
            border: '1px solid var(--rose-danger)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            fontSize: '0.82rem',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <AlertTriangle size={16} strokeWidth={1.75} color="var(--rose-danger)" aria-hidden="true" />
            {error}
          </span>
          <button type="button" onClick={() => setNonce((n) => n + 1)} className="vd-btn vd-btn-secondary">
            <RefreshCw size={15} strokeWidth={1.75} aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {!loading && !error && data && (
        <div className="table-wrapper">
          <table className="vd-table">
            <caption className="visually-hidden">3 by 2 confusion matrix of model label vs field verdict</caption>
            <thead>
              <tr>
                <th scope="col">Model Label</th>
                <th scope="col" className="vd-num">Staff: Fire</th>
                <th scope="col" className="vd-num">Staff: No Fire</th>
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
                <tr key={row.key}>
                  <th scope="row" style={{ fontWeight: 600 }}>
                    {row.label}
                  </th>
                  <td className="vd-num vd-mono" style={{ fontWeight: 600, color: 'var(--rose-danger)' }}>
                    {data.matrix[row.key].FIRE}
                  </td>
                  <td className="vd-num vd-mono" style={{ fontWeight: 600, color: 'var(--emerald-primary)' }}>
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
