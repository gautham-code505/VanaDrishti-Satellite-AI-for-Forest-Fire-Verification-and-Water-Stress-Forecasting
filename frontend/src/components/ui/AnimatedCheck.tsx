import React from 'react';

interface AnimatedCheckProps {
  label?: string;
}

export const AnimatedCheck: React.FC<AnimatedCheckProps> = ({
  label = 'Report sent',
}) => (
  <div
    role="status"
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: '8px',
      padding: '8px 12px',
      borderRadius: 'var(--radius-sm)',
      background: 'var(--emerald-tint)',
      border: '1px solid var(--emerald-primary)',
      color: 'var(--emerald-primary)',
      fontSize: '0.86rem',
      fontWeight: 600,
    }}
  >
    <svg
      width="18"
      height="18"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <circle
        cx="10"
        cy="10"
        r="8.5"
        stroke="currentColor"
        strokeWidth="1.5"
        opacity="0.35"
      />
      <path
        className="vd-check-stroke"
        d="M5.5 10.3L8.6 13.4L14.8 7.2"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
    <span>{label}</span>
  </div>
);
