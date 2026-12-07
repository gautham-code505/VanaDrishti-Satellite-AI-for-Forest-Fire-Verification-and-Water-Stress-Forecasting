import React, { useMemo, useState } from 'react';
import { Flame, RefreshCw, AlertTriangle } from 'lucide-react';
import { AlertLabel, VerifiedAlert } from '../../types/ml';
import { ALERT_LABEL_META, toPercent } from '../../utils/mlFormatting';

interface VerifiedAlertsListProps {
  alerts: VerifiedAlert[];
  selectedAlertId: string | null;
  onSelectAlert: (alert: VerifiedAlert) => void;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

type LabelFilter = 'all' | AlertLabel;

export const VerifiedAlertsList: React.FC<VerifiedAlertsListProps> = ({
  alerts,
  selectedAlertId,
  onSelectAlert,
  loading,
  error,
  onRetry,
}) => {
  const [filter, setFilter] = useState<LabelFilter>('all');

  const counts = useMemo(() => {
    const c = { all: alerts.length, verified: 0, uncertain: 0, likely_false: 0 };
    for (const a of alerts) {
      c[a.label] += 1;
    }
    return c;
  }, [alerts]);

  const filtered = useMemo(
    () => (filter === 'all' ? alerts : alerts.filter((a) => a.label === filter)),
    [alerts, filter]
  );

  return (
    <section
      aria-label="Verified Satellite Fire Alerts"
      className="glass-panel"
      style={{
        padding: '20px',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Flame size={18} color="var(--rose-danger)" aria-hidden="true" />
          <h3 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-main)', margin: 0 }}>
            ML Verified Satellite Fire Alerts
          </h3>
        </div>

        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }} role="group" aria-label="Filter alerts by verification label">
          {(
            [
              { id: 'all', label: `All (${counts.all})` },
              { id: 'verified', label: `Verified (${counts.verified})` },
              { id: 'uncertain', label: `Uncertain (${counts.uncertain})` },
              { id: 'likely_false', label: `Likely False (${counts.likely_false})` },
            ] as Array<{ id: LabelFilter; label: string }>
          ).map((item) => {
            const active = filter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(item.id)}
                style={{
                  minHeight: '28px',
                  padding: '4px 10px',
                  borderRadius: 'var(--radius-sm)',
                  border: `1px solid ${active ? 'var(--emerald-primary)' : 'var(--border-glass)'}`,
                  background: active ? 'rgba(16, 185, 129, 0.16)' : 'rgba(255, 255, 255, 0.04)',
                  color: active ? 'var(--emerald-primary)' : 'var(--text-muted)',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {loading && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '16px 0', color: 'var(--text-muted)' }}>
          <progress aria-label="Loading verified fire alerts" />
          <span style={{ fontSize: '0.85rem' }}>Loading ML verified fire alerts...</span>
        </div>
      )}

      {!loading && error && (
        <div
          role="alert"
          style={{
            padding: '14px',
            borderRadius: 'var(--radius-sm)',
            background: 'rgba(239, 68, 68, 0.12)',
            border: '1px solid rgba(239, 68, 68, 0.4)',
            color: 'var(--text-main)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.85rem' }}>
            <AlertTriangle size={16} color="var(--rose-danger)" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={onRetry}
            style={{
              minHeight: '30px',
              padding: '4px 12px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid rgba(239, 68, 68, 0.45)',
              background: 'rgba(239, 68, 68, 0.2)',
              color: '#fff',
              fontSize: '0.75rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <RefreshCw size={13} aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {!loading && !error && (
        <ul
          style={{
            listStyle: 'none',
            margin: 0,
            padding: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            maxHeight: '320px',
            overflowY: 'auto',
          }}
        >
          {filtered.map((alert) => {
            const meta = ALERT_LABEL_META[alert.label];
            const isSelected = alert.id === selectedAlertId;
            return (
              <li key={alert.id}>
                <button
                  type="button"
                  onClick={() => onSelectAlert(alert)}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '10px 14px',
                    borderRadius: 'var(--radius-sm)',
                    border: `1px solid ${isSelected ? meta.color : 'var(--border-glass)'}`,
                    background: isSelected ? meta.bgColor : 'rgba(255, 255, 255, 0.03)',
                    color: 'var(--text-main)',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    transition: 'var(--transition-fast)',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem', fontWeight: 700 }}>
                        {alert.id}
                      </span>
                      <span className={meta.badgeClass} style={{ fontSize: '0.65rem', padding: '2px 8px' }}>
                        {meta.text.replace('_', ' ')}
                      </span>
                    </div>
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      {alert.reserve} • {alert.date} • {alert.source}
                    </span>
                  </div>

                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <div style={{ fontFamily: 'var(--font-mono)', fontWeight: 800, fontSize: '0.92rem', color: meta.color }}>
                      {toPercent(alert.p_fire)}%
                    </div>
                    <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)' }}>
                      p_fire
                    </div>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
