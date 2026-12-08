import React, { useState } from 'react';
import {
  BrainCircuit,
  AlertTriangle,
  Wind,
  Droplets,
  Compass,
  CheckCircle2,
  ChevronRight,
  RefreshCw,
} from 'lucide-react';
import { EmergencyIncident } from '../../types/incident';
import { triggerEvaluateIncident } from '../../services/incidentService';

interface AIRiskExplainerProps {
  incident: EmergencyIncident;
  onOpenDispatch?: (incident: EmergencyIncident) => void;
  onIncidentEvaluated?: (updated: EmergencyIncident) => void;
}

function formatConfidenceMethod(method?: string): string | null {
  if (method === 'conformal') return 'Verifier (conformal)';
  if (method === 'data_completeness') return 'Data completeness';
  return method || null;
}

export const AIRiskExplainer: React.FC<AIRiskExplainerProps> = ({
  incident,
  onOpenDispatch,
  onIncidentEvaluated,
}) => {
  const [evaluating, setEvaluating] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);
  const { aiRisk, weather } = incident;

  const isClosed = incident.status === 'RESOLVED' || incident.status === 'CONTAINED';
  const methodLabel = formatConfidenceMethod(aiRisk.confidenceMethod ?? aiRisk.method);

  const handleEvaluate = async () => {
    setEvaluating(true);
    setEvalError(null);
    try {
      const updated = await triggerEvaluateIncident(incident.id);
      onIncidentEvaluated?.(updated);
    } catch (err) {
      setEvalError(err instanceof Error ? err.message : 'Failed to evaluate incident.');
    } finally {
      setEvaluating(false);
    }
  };

  return (
    <div
      className="glass-panel"
      style={{
        padding: '24px',
        display: 'flex',
        flexDirection: 'column',
        gap: '18px',
        border: '1px solid rgba(6, 182, 212, 0.3)',
        boxShadow: '0 0 25px rgba(6, 182, 212, 0.12)',
      }}
    >
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div
            style={{
              padding: '8px',
              borderRadius: '10px',
              background: 'rgba(6, 182, 212, 0.15)',
              border: '1px solid rgba(6, 182, 212, 0.3)',
            }}
          >
            <BrainCircuit size={22} color="var(--cyan-ai)" />
          </div>
          <div>
            <h3 style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-main)' }}>
              Explainable AI Risk Engine
            </h3>
            <span style={{ fontSize: '0.75rem', color: 'var(--cyan-ai)' }}>
              {incident.codeName} • Model Confidence {(aiRisk.confidenceScore * 100).toFixed(0)}%
              {methodLabel ? ` (${methodLabel})` : ''}
            </span>
          </div>
        </div>

        <span className="badge badge-ai">
          {incident.location.sector.split(' - ')[0].toUpperCase()}
        </span>
      </div>

      {evalError && (
        <div
          role="alert"
          style={{
            padding: '10px 12px',
            borderRadius: 'var(--radius-sm)',
            background: 'rgba(239, 68, 68, 0.14)',
            border: '1px solid rgba(239, 68, 68, 0.4)',
            color: '#fff',
            fontSize: '0.8rem',
          }}
        >
          {evalError}
        </div>
      )}

      {/* Risk Gauge Progress Bar */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', fontWeight: 600 }}>
          <span style={{ color: 'var(--text-muted)' }}>WILDFIRE SPREAD INDEX</span>
          <span style={{ color: 'var(--rose-danger)', fontWeight: 800, fontSize: '1.1rem' }}>
            {aiRisk.riskScorePercent} / 100 ({incident.severity})
          </span>
        </div>
        <div
          style={{
            height: '10px',
            borderRadius: '9999px',
            background: 'rgba(255, 255, 255, 0.08)',
            overflow: 'hidden',
            position: 'relative',
          }}
        >
          <div
            style={{
              height: '100%',
              width: `${aiRisk.riskScorePercent}%`,
              background: 'linear-gradient(90deg, #f59e0b 0%, #ef4444 100%)',
              borderRadius: '9999px',
              boxShadow: '0 0 12px rgba(239, 68, 68, 0.8)',
              transition: 'width 1s ease-in-out',
            }}
          />
        </div>
      </div>

      {/* Environmental Factors Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, 1fr)',
          gap: '12px',
          background: 'rgba(0, 0, 0, 0.2)',
          padding: '12px',
          borderRadius: 'var(--radius-sm)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Wind size={16} color="var(--amber-warning)" />
          <div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>WIND SPEED</div>
            <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-main)' }}>
              {weather.windSpeedKmh} km/h ({weather.windDirection})
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Droplets size={16} color="var(--cyan-ai)" />
          <div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>HUMIDITY</div>
            <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-main)' }}>
              {weather.humidityPercent}% DRY
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Compass size={16} color="var(--rose-danger)" />
          <div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>SPREAD VECTOR</div>
            <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--rose-danger)' }}>
              {aiRisk.spreadVector.split(' ')[0]}
            </div>
          </div>
        </div>
      </div>

      {/* Natural Language AI Explanation */}
      <div
        style={{
          padding: '14px',
          borderRadius: 'var(--radius-sm)',
          background: 'rgba(6, 182, 212, 0.06)',
          borderLeft: '3px solid var(--cyan-ai)',
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
        }}
      >
        <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--cyan-ai)', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <AlertTriangle size={14} />
          PRIMARY RISK FACTOR
        </div>
        <p style={{ fontSize: '0.85rem', color: 'var(--text-main)', margin: 0 }}>
          {aiRisk.aiExplanation}
        </p>
      </div>

      {/* Recommended Officer Action */}
      <div
        style={{
          padding: '14px',
          borderRadius: 'var(--radius-sm)',
          background: 'rgba(16, 185, 129, 0.08)',
          border: '1px solid rgba(16, 185, 129, 0.25)',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}
      >
        <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--emerald-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <CheckCircle2 size={14} />
          RECOMMENDED TACTICAL RESPONSE
        </div>
        <p style={{ fontSize: '0.85rem', color: 'var(--text-main)', margin: 0, fontWeight: 500 }}>
          {aiRisk.recommendedAction}
        </p>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginTop: '4px' }}>
          <button
            type="button"
            disabled={isClosed || !onOpenDispatch}
            onClick={() => onOpenDispatch?.(incident)}
            style={{
              background: isClosed ? 'rgba(148, 163, 184, 0.25)' : 'var(--emerald-primary)',
              color: isClosed ? 'var(--text-muted)' : '#090d16',
              border: 'none',
              padding: '8px 16px',
              borderRadius: 'var(--radius-sm)',
              fontWeight: 700,
              fontSize: '0.8rem',
              cursor: isClosed ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              transition: 'var(--transition-fast)',
            }}
          >
            <span>{isClosed ? `STATUS: ${incident.status}` : 'EXECUTE RECOMMENDED DISPATCH'}</span>
            <ChevronRight size={16} />
          </button>

          <button
            type="button"
            disabled={evaluating}
            onClick={handleEvaluate}
            style={{
              background: 'rgba(6, 182, 212, 0.16)',
              color: 'var(--cyan-ai)',
              border: '1px solid rgba(6, 182, 212, 0.4)',
              padding: '8px 14px',
              borderRadius: 'var(--radius-sm)',
              fontWeight: 700,
              fontSize: '0.8rem',
              cursor: evaluating ? 'wait' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <RefreshCw size={14} aria-hidden="true" />
            <span>{evaluating ? 'EVALUATING...' : 'EVALUATE'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
