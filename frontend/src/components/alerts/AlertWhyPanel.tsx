import React from 'react';
import { BrainCircuit, Calendar, MapPin, Satellite, X } from 'lucide-react';
import { VerifiedAlert } from '../../types/ml';
import { ALERT_LABEL_META, toPercent } from '../../utils/mlFormatting';

interface AlertWhyPanelProps {
  alert: VerifiedAlert | null;
  onClose?: () => void;
}

export const AlertWhyPanel: React.FC<AlertWhyPanelProps> = ({ alert, onClose }) => {
  if (!alert) {
    return (
      <aside
        aria-label="Alert Verification Explanation"
        className="glass-panel"
        style={{
          padding: '24px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          alignItems: 'center',
          textAlign: 'center',
          gap: '10px',
          minHeight: '300px',
          border: '1px solid rgba(6, 182, 212, 0.25)',
        }}
      >
        <BrainCircuit size={28} color="var(--cyan-ai)" aria-hidden="true" />
        <h3 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-main)' }}>
          Select a Fire Alert
        </h3>
        <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', maxWidth: '280px' }}>
          Click any alert pin on the Western Ghats map or an alert in the stream to inspect its conformal confidence range and top 3 ML reasons.
        </p>
      </aside>
    );
  }

  const meta = ALERT_LABEL_META[alert.label];
  const pFirePct = toPercent(alert.p_fire);
  const ciLowPct = toPercent(alert.ci_low);
  const ciHighPct = toPercent(alert.ci_high);
  const spanWidth = Math.max(2, ciHighPct - ciLowPct);

  return (
    <aside
      aria-label={`Why panel for alert ${alert.id}`}
      className="glass-panel"
      style={{
        padding: '20px',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        border: `1px solid ${meta.borderColor}`,
        boxShadow: `0 0 24px ${meta.bgColor}`,
      }}
    >
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
          <div
            style={{
              padding: '8px',
              borderRadius: '10px',
              background: meta.bgColor,
              border: `1px solid ${meta.borderColor}`,
              flexShrink: 0,
            }}
          >
            <BrainCircuit size={20} color={meta.color} aria-hidden="true" />
          </div>
          <div style={{ minWidth: 0 }}>
            <h3 style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--text-main)', margin: 0 }}>
              Fire Verification &ldquo;Why&rdquo; Panel
            </h3>
            <span style={{ fontSize: '0.75rem', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)', wordBreak: 'break-all' }}>
              {alert.id}
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span className={meta.badgeClass}>{meta.text.replace('_', ' ')}</span>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Why panel"
              style={{
                background: 'rgba(255, 255, 255, 0.06)',
                border: '1px solid var(--border-glass)',
                color: 'var(--text-muted)',
                borderRadius: '6px',
                minWidth: '28px',
                minHeight: '28px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Metadata strip: date, reserve, source */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(115px, 1fr))',
          gap: '12px',
          background: 'rgba(0, 0, 0, 0.25)',
          padding: '12px',
          borderRadius: 'var(--radius-sm)',
          border: '1px solid var(--border-glass)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
          <Calendar size={15} color="var(--cyan-ai)" aria-hidden="true" style={{ flexShrink: 0 }} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)', fontWeight: 700 }}>DATE</div>
            <div
              title={alert.date}
              style={{
                fontSize: '0.82rem',
                fontWeight: 700,
                fontFamily: 'var(--font-mono)',
                color: 'var(--text-main)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {alert.date}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
          <MapPin size={15} color="var(--emerald-primary)" aria-hidden="true" style={{ flexShrink: 0 }} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)', fontWeight: 700 }}>RESERVE</div>
            <div
              title={alert.reserve}
              style={{
                fontSize: '0.82rem',
                fontWeight: 700,
                color: 'var(--text-main)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {alert.reserve}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
          <Satellite size={15} color="var(--amber-warning)" aria-hidden="true" style={{ flexShrink: 0 }} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)', fontWeight: 700 }}>SOURCE</div>
            <div
              title={alert.source}
              style={{
                fontSize: '0.82rem',
                fontWeight: 700,
                color: 'var(--text-main)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {alert.source}
            </div>
          </div>
        </div>
      </div>

      {/* p_fire and 90% conformal interval bar */}
      <div
        style={{
          padding: '14px',
          borderRadius: 'var(--radius-sm)',
          background: 'rgba(255, 255, 255, 0.03)',
          border: '1px solid var(--border-glass)',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.04em' }}>
            FIRE PROBABILITY (p_fire)
          </span>
          <span style={{ fontSize: '1.35rem', fontWeight: 800, color: meta.color, fontFamily: 'var(--font-mono)' }}>
            {pFirePct}%
          </span>
        </div>

        {/* Horizontal track from 0% to 100% with ci_low..ci_high band and tick at p_fire */}
        <div
          role="img"
          aria-label={`Fire probability ${pFirePct}%, 90% conformal interval ${ciLowPct}% to ${ciHighPct}%`}
          style={{
            position: 'relative',
            height: '16px',
            borderRadius: '9999px',
            background: 'rgba(255, 255, 255, 0.08)',
            border: '1px solid var(--border-glass)',
          }}
        >
          {/* Conformal interval range bar */}
          <div
            style={{
              position: 'absolute',
              top: '2px',
              bottom: '2px',
              left: `${ciLowPct}%`,
              width: `${spanWidth}%`,
              borderRadius: '9999px',
              background: meta.bgColor,
              border: `1px solid ${meta.color}`,
            }}
          />
          {/* Point estimate tick at p_fire */}
          <div
            style={{
              position: 'absolute',
              top: '-3px',
              bottom: '-3px',
              left: `${pFirePct}%`,
              width: '4px',
              transform: 'translateX(-50%)',
              borderRadius: '2px',
              background: '#ffffff',
              boxShadow: `0 0 8px ${meta.color}`,
            }}
          />
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: '0.72rem',
            fontFamily: 'var(--font-mono)',
            color: 'var(--text-muted)',
          }}
        >
          <span>0%</span>
          <span style={{ color: 'var(--text-main)', fontWeight: 600 }}>
            90% CI: {ciLowPct}% – {ciHighPct}%
          </span>
          <span>100%</span>
        </div>
      </div>

      {/* Top 3 SHAP Reasons */}
      <div
        style={{
          padding: '14px',
          borderRadius: 'var(--radius-sm)',
          background: 'rgba(6, 182, 212, 0.06)',
          borderLeft: `3px solid ${meta.color}`,
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}
      >
        <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--cyan-ai)', letterSpacing: '0.04em' }}>
          TOP 3 MODEL REASONS (SHAP)
        </div>
        <ul
          style={{
            margin: 0,
            paddingLeft: '18px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            fontSize: '0.84rem',
            color: 'var(--text-main)',
          }}
        >
          {alert.top_reasons.map((reason, idx) => (
            <li key={`${alert.id}-reason-${idx}`}>{reason}</li>
          ))}
        </ul>
      </div>
    </aside>
  );
};
