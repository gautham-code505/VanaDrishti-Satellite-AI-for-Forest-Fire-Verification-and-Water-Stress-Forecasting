import React, { useEffect, useState } from 'react';
import { Flame, RefreshCw, AlertTriangle } from 'lucide-react';
import { AlertYearFilter, AlertLabelFilter } from '../../hooks/useMlData';
import { VerifiedAlert } from '../../types/ml';
import { ALERT_LABEL_META, toPercent } from '../../utils/mlFormatting';

interface VerifiedAlertsListProps {
  alerts: VerifiedAlert[];
  selectedAlertId: string | null;
  onSelectAlert: (alert: VerifiedAlert) => void;
  alertYear: AlertYearFilter;
  onChangeYear: (year: AlertYearFilter) => void;
  alertLabel: AlertLabelFilter;
  onChangeLabel: (label: AlertLabelFilter) => void;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

const YEAR_OPTIONS: Array<{ value: AlertYearFilter; label: string }> = [
  { value: '2025', label: '2025 (Default)' },
  { value: '2024', label: '2024' },
  { value: '2023', label: '2023' },
  { value: '2022', label: '2022' },
  { value: '2021', label: '2021' },
  { value: '2020', label: '2020' },
  { value: '2019', label: '2019' },
  { value: 'all', label: 'All (2019–2025)' },
];

const PAGE_SIZE = 200;

export const VerifiedAlertsList: React.FC<VerifiedAlertsListProps> = ({
  alerts,
  selectedAlertId,
  onSelectAlert,
  alertYear,
  onChangeYear,
  alertLabel,
  onChangeLabel,
  loading,
  error,
  onRetry,
}) => {
  const [visibleLimit, setVisibleLimit] = useState<number>(PAGE_SIZE);

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [alertYear, alertLabel]);

  const visibleAlerts = alerts.slice(0, visibleLimit);
  const remaining = Math.max(0, alerts.length - visibleAlerts.length);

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
            ML Verified Satellite Fire Alerts ({alerts.length})
          </h3>
        </div>

        {/* Season / Year selector */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <label
            htmlFor="alert-year-select"
            style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}
          >
            Season
          </label>
          <select
            id="alert-year-select"
            className="vd-select"
            value={alertYear}
            onChange={(e) => {
              onChangeYear(e.target.value as AlertYearFilter);
            }}
          >
            {YEAR_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Label filter */}
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }} role="group" aria-label="Filter alerts by verification label">
        {(
          [
            { id: 'all', label: 'All Labels' },
            { id: 'verified', label: 'Verified' },
            { id: 'uncertain', label: 'Uncertain' },
            { id: 'likely_false', label: 'Likely False' },
          ] as Array<{ id: AlertLabelFilter; label: string }>
        ).map((item) => {
          const active = alertLabel === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              onClick={() => {
                onChangeLabel(item.id);
              }}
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

      {loading && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '16px 0', color: 'var(--text-muted)' }}>
          <progress aria-label="Loading verified fire alerts" />
          <span style={{ fontSize: '0.85rem' }}>Loading verified fire alerts...</span>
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

      {!loading && !error && alerts.length === 0 && (
        <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', padding: '12px 0' }}>
          No fire alerts match the selected season and label filter.
        </p>
      )}

      {!loading && !error && alerts.length > 0 && (
        <>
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
            {visibleAlerts.map((alert) => {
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

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
            <span style={{ fontSize: '0.74rem', color: 'var(--text-dim)' }}>
              Showing {visibleAlerts.length} of {alerts.length} alerts
            </span>
            {remaining > 0 && (
              <button
                type="button"
                onClick={() => setVisibleLimit((n) => n + PAGE_SIZE)}
                style={{
                  minHeight: '28px',
                  padding: '4px 12px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-glass)',
                  background: 'rgba(255, 255, 255, 0.06)',
                  color: 'var(--cyan-ai)',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Show more ({Math.min(PAGE_SIZE, remaining)} more)
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
};
