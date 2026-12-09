import React, { useRef } from 'react';
import { LucideIcon } from 'lucide-react';
import { useCountUp } from '../../hooks/useMotion';
import { SkeletonBlock } from '../ui/Skeleton';

interface MetricCardProps {
  title: string;
  value: string | number;
  subtitle: string;
  icon?: LucideIcon;
  trend?: string;
  trendType?: 'positive' | 'negative' | 'neutral';
  accentColor?: string;
  loading?: boolean;
  staggerIndex?: number;
}

export const MetricCard: React.FC<MetricCardProps> = ({
  title,
  value,
  subtitle,
  trend,
  trendType = 'neutral',
  accentColor = 'var(--emerald-primary)',
  loading = false,
  staggerIndex,
}) => {
  const deltaColor =
    trendType === 'negative'
      ? 'var(--rose-danger)'
      : trendType === 'positive'
        ? 'var(--emerald-primary)'
        : 'var(--amber-warning)';

  const isLoading = loading || value === '…' || value === '...';
  const numericValue =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value.trim())
        ? Number(value)
        : null;

  const hasCountedRef = useRef(false);
  const animatedNumber = useCountUp(
    numericValue,
    !isLoading && numericValue !== null,
    600
  );
  if (!isLoading && numericValue !== null) {
    hasCountedRef.current = true;
  }

  let formattedValue: string | number = value;
  if (numericValue !== null && !isLoading) {
    const isInt = Number.isInteger(numericValue);
    formattedValue = isInt
      ? Math.round(animatedNumber).toLocaleString()
      : animatedNumber.toFixed(1);
  }

  return (
    <div
      className="vd-surface vd-stagger-item"
      style={{
        padding: '16px 20px',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        ['--stagger-index' as string]: staggerIndex ?? 0,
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

      {isLoading ? (
        <SkeletonBlock width="72px" height="32px" style={{ margin: '2px 0' }} />
      ) : (
        <div
          style={{
            fontSize: '1.75rem',
            lineHeight: 1.15,
            fontWeight: 700,
            color: 'var(--text-main)',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {formattedValue}
        </div>
      )}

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
