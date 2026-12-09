import React from 'react';
import { LucideIcon } from 'lucide-react';

interface MetricCardProps {
  title: string;
  value: string | number;
  subtitle: string;
  icon?: LucideIcon;
  trend?: string;
  trendType?: 'positive' | 'negative' | 'neutral';
  accentColor?: string;
}

export const MetricCard: React.FC<MetricCardProps> = ({
  title,
  value,
  subtitle,
  trend,
  trendType = 'neutral',
  accentColor = 'var(--emerald-primary)',
}) => {
  const deltaColor =
    trendType === 'negative'
      ? 'var(--rose-danger)'
      : trendType === 'positive'
        ? 'var(--emerald-primary)'
        : 'var(--amber-warning)';

  return (
    <div
      className="vd-surface"
      style={{
        padding: '16px 20px',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <span
          aria-hidden="true"
          style={{
            width: '8px',
            height: '8px',
            borderRadius: '50%',
            background: accentColor,
            flexShrink: 0,
          }}
        />
        <span className="vd-small-caps">{title}</span>
      </div>

      <div
        style={{
          fontSize: '1.75rem',
          lineHeight: 1.15,
          fontWeight: 700,
          color: 'var(--text-main)',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {value}
      </div>

      <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
        <span>{subtitle}</span>
        {trend && (
          <>
            <span aria-hidden="true">·</span>
            <span style={{ color: deltaColor, fontWeight: 600 }}>{trend}</span>
          </>
        )}
      </div>
    </div>
  );
};
