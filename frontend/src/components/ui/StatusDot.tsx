import React from 'react';

export type StatusTone = 'fire' | 'warning' | 'forest' | 'water' | 'neutral';

const TONE_COLOR: Record<StatusTone, string> = {
  fire: 'var(--fire-dot)',
  warning: 'var(--amber-dot)',
  forest: 'var(--emerald-primary)',
  water: 'var(--water-dot)',
  neutral: 'var(--neutral-grey)',
};

interface StatusDotProps {
  label: string;
  tone?: StatusTone;
  mono?: boolean;
}

export const StatusDot: React.FC<StatusDotProps> = ({
  label,
  tone = 'neutral',
  mono = false,
}) => {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '8px',
        fontSize: '0.82rem',
        fontWeight: 500,
        color: 'var(--text-main)',
        fontFamily: mono ? 'var(--font-mono)' : undefined,
        whiteSpace: 'nowrap',
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: '8px',
          height: '8px',
          borderRadius: '50%',
          background: TONE_COLOR[tone],
          flexShrink: 0,
        }}
      />
      <span>{label}</span>
    </span>
  );
};
