import React from 'react';

interface SkeletonProps {
  width?: string | number;
  height?: string | number;
  borderRadius?: string;
  style?: React.CSSProperties;
}

export const SkeletonBlock: React.FC<SkeletonProps> = ({
  width = '100%',
  height = '14px',
  borderRadius = '4px',
  style,
}) => (
  <span
    aria-hidden="true"
    className="vd-skeleton"
    style={{
      display: 'block',
      width,
      height,
      borderRadius,
      ...style,
    }}
  />
);

export const SkeletonCard: React.FC<{ lines?: number; minHeight?: number }> = ({
  lines = 3,
  minHeight = 96,
}) => (
  <div
    aria-hidden="true"
    className="vd-surface"
    style={{
      padding: '16px 20px',
      minHeight,
      display: 'flex',
      flexDirection: 'column',
      gap: '10px',
    }}
  >
    <SkeletonBlock width="45%" height="12px" />
    {Array.from({ length: Math.max(1, lines - 1) }).map((_, idx) => (
      <SkeletonBlock
        key={idx}
        width={idx === 0 ? '70%' : '88%'}
        height={idx === 0 ? '24px' : '12px'}
      />
    ))}
  </div>
);

export const SkeletonTable: React.FC<{ rows?: number; cols?: number; label?: string }> = ({
  rows = 5,
  cols = 5,
  label = 'Loading table data',
}) => (
  <div role="status" aria-label={label} style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '8px 0' }}>
    <span className="visually-hidden">{label}</span>
    {Array.from({ length: rows }).map((_, rIdx) => (
      <div
        key={rIdx}
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
          gap: '12px',
          alignItems: 'center',
          minHeight: '36px',
          borderBottom: '1px solid var(--border-glass)',
          paddingBottom: '8px',
        }}
      >
        {Array.from({ length: cols }).map((__, cIdx) => (
          <SkeletonBlock
            key={cIdx}
            width={cIdx === 0 ? '60%' : cIdx === cols - 1 ? '45%' : '80%'}
            height="14px"
          />
        ))}
      </div>
    ))}
  </div>
);
