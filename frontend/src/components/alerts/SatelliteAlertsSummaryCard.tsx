import React, { useEffect, useMemo, useState } from 'react';
import { loadVerifiedAlerts } from '../../services/mlData';
import type { ReserveName, VerifiedAlert } from '../../types/ml';
import { StatusDot } from '../ui/StatusDot';

interface SatelliteAlertsSummaryCardProps {
  reserve?: string | null;
  hasMockData?: boolean;
}

export const SatelliteAlertsSummaryCard: React.FC<SatelliteAlertsSummaryCardProps> = ({
  reserve,
  hasMockData = false,
}) => {
  const [alerts2025, setAlerts2025] = useState<VerifiedAlert[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    loadVerifiedAlerts({
      from: '2025-01-01',
      to: '2025-12-31',
      ...(reserve ? { reserve: reserve as ReserveName } : {}),
    })
      .then((list) => {
        if (!cancelled) setAlerts2025(list);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Unable to load 2025 satellite alerts.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reserve]);

  const totalAlerts2025 = alerts2025.length;
  const likelyFalse2025 = useMemo(
    () => alerts2025.filter((a) => a.label === 'likely_false').length,
    [alerts2025]
  );

  const areaLabel = reserve ?? 'All reserves';

  return (
    <section
      aria-label={`2025 Satellite Alerts Summary (${areaLabel})`}
      className="vd-surface"
      style={{
        padding: '16px 20px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '16px',
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <span className="vd-label-caps" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            2025 Satellite Alerts · {areaLabel}
          </span>
          {hasMockData && <StatusDot label="Demo data" tone="warning" />}
        </div>
        {loading ? (
          <span style={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}>
            Loading 2025 satellite alerts…
          </span>
        ) : error ? (
          <span style={{ fontSize: '0.86rem', color: 'var(--fire-alert)' }}>{error}</span>
        ) : (
          <p style={{ margin: 0, fontSize: '1.02rem', fontWeight: 600, color: 'var(--text-main)' }}>
            {totalAlerts2025} alerts, {likelyFalse2025} likely false
          </p>
        )}
      </div>

      {!loading && !error && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '24px', flexWrap: 'wrap' }}>
          <div>
            <div className="vd-label-caps" style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>
              Total Satellite Alerts
            </div>
            <div
              style={{
                fontSize: '1.5rem',
                fontWeight: 700,
                fontVariantNumeric: 'tabular-nums',
                color: 'var(--text-main)',
              }}
            >
              {totalAlerts2025}
            </div>
          </div>
          <div>
            <div className="vd-label-caps" style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>
              Likely false alerts
            </div>
            <div
              style={{
                fontSize: '1.5rem',
                fontWeight: 700,
                fontVariantNumeric: 'tabular-nums',
                color: 'var(--neutral-grey)',
              }}
            >
              {likelyFalse2025}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
