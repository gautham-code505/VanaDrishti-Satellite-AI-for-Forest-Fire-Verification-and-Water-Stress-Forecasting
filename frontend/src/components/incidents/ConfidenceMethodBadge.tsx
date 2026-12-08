import React from 'react';
import { ShieldCheck, Info } from 'lucide-react';
import { AIRiskAnalysis } from '../../types/incident';
import { toPercent } from '../../utils/mlFormatting';

interface ConfidenceMethodBadgeProps {
  aiRisk: AIRiskAnalysis;
}

export const ConfidenceMethodBadge: React.FC<ConfidenceMethodBadgeProps> = ({ aiRisk }) => {
  const method = aiRisk.confidenceMethod ?? aiRisk.method;
  if (!method) return null;

  if (method === 'conformal') {
    const pct = toPercent(aiRisk.confidenceScore);
    const interval = aiRisk.confidenceInterval;
    const intervalText =
      Array.isArray(interval) && interval.length === 2
        ? ` [${toPercent(interval[0])}–${toPercent(interval[1])}%]`
        : '';
    const alertText = aiRisk.matchedAlertId ? `, alert ${aiRisk.matchedAlertId}` : '';

    return (
      <span
        className="badge badge-safe"
        style={{ textTransform: 'none', letterSpacing: '0.01em', fontSize: '0.72rem' }}
      >
        <ShieldCheck size={13} aria-hidden="true" />
        <span>
          Verified by fire model: {pct}%{intervalText}{alertText}
        </span>
      </span>
    );
  }

  if (method === 'data_completeness') {
    return (
      <span
        className="badge badge-warning"
        style={{ textTransform: 'none', letterSpacing: '0.01em', fontSize: '0.72rem' }}
      >
        <Info size={13} aria-hidden="true" />
        <span>Confidence from data completeness</span>
      </span>
    );
  }

  return (
    <span
      className="badge badge-ai"
      style={{ textTransform: 'none', letterSpacing: '0.01em', fontSize: '0.72rem' }}
    >
      <span>{method}</span>
    </span>
  );
};
