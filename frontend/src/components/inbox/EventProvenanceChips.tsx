import React from 'react';
import { toPercent } from '../../utils/mlFormatting';

interface EventProvenanceChipsProps {
  sourceId: string;
  modelVersion: string | null;
  confidence: number | null;
  confidenceLow: number | null;
  confidenceHigh: number | null;
  scored?: boolean;
}

export const EventProvenanceChips: React.FC<EventProvenanceChipsProps> = ({
  sourceId,
  modelVersion,
  confidence,
  confidenceLow,
  confidenceHigh,
  scored,
}) => {
  const sourceLabel = modelVersion ? modelVersion : sourceId;
  const isScoring = scored === false;
  const confText =
    !isScoring && confidence != null
      ? confidenceLow != null && confidenceHigh != null
        ? `${toPercent(confidence)} [${Math.round(confidenceLow * 100)}–${Math.round(
            confidenceHigh * 100
          )}]`
        : toPercent(confidence)
      : null;

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '5px',
      }}
    >
      <span
        title={`Source: ${sourceId}${modelVersion ? ` (${modelVersion})` : ''}`}
        style={{
          fontFamily: 'var(--font-mono)',
          fontSize: '0.68rem',
          padding: '1px 6px',
          borderRadius: '4px',
          border: '1px solid var(--border-glass)',
          background: 'var(--bg-surface)',
          color: 'var(--text-muted)',
        }}
      >
        {sourceLabel}
      </span>
      {isScoring ? (
        <span
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: '0.68rem',
            padding: '1px 6px',
            borderRadius: '4px',
            border: '1px solid var(--amber-warning)',
            background: 'var(--amber-tint)',
            color: 'var(--amber-warning)',
          }}
        >
          Scoring…
        </span>
      ) : (
        confText && (
          <span
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: '0.68rem',
              padding: '1px 6px',
              borderRadius: '4px',
              border: '1px solid var(--border-glass)',
              background: 'var(--bg-subtle)',
              color: 'var(--text-main)',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {confText}
          </span>
        )
      )}
    </span>
  );
};
