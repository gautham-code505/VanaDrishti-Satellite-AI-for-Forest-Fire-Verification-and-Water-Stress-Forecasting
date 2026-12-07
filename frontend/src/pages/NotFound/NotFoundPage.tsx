import React from 'react';
import { AlertOctagon, ArrowLeft } from 'lucide-react';

interface NotFoundPageProps {
  onReturnHome: () => void;
}

export const NotFoundPage: React.FC<NotFoundPageProps> = ({ onReturnHome }) => {
  return (
    <div style={{
      padding: '60px 20px',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      textAlign: 'center',
      gap: '16px',
    }}>
      <AlertOctagon size={64} color="var(--rose-danger)" />
      <h1 style={{ fontSize: '2.5rem', fontWeight: 800, color: 'var(--text-main)' }}>
        404 — SECTOR OUT OF BOUNDS
      </h1>
      <p style={{ color: 'var(--text-muted)', maxWidth: '400px' }}>
        The requested tactical coordinate or telemetry channel is outside current Western Ghats command bounds.
      </p>
      <button
        onClick={onReturnHome}
        style={{
          background: 'var(--emerald-primary)',
          color: '#090d16',
          border: 'none',
          padding: '10px 20px',
          borderRadius: 'var(--radius-sm)',
          fontWeight: 800,
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          marginTop: '10px',
        }}
      >
        <ArrowLeft size={18} />
        <span>RETURN TO COMMAND OVERVIEW</span>
      </button>
    </div>
  );
};
