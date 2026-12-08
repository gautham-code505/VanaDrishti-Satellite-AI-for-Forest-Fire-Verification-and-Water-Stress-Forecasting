import React, { useEffect, useState } from 'react';
import { X, Truck, Check, AlertTriangle, Clock } from 'lucide-react';
import { EmergencyIncident, DispatchUnit } from '../../types/incident';
import { fetchUnits } from '../../services/incidentService';

interface DispatchModalProps {
  incident: EmergencyIncident | null;
  onClose: () => void;
  onConfirmDispatch: (incidentId: string, unitId: string, notes: string) => Promise<void>;
}

export const DispatchModal: React.FC<DispatchModalProps> = ({
  incident,
  onClose,
  onConfirmDispatch,
}) => {
  const [units, setUnits] = useState<DispatchUnit[]>([]);
  const [unitsLoading, setUnitsLoading] = useState<boolean>(true);
  const [unitsError, setUnitsError] = useState<string | null>(null);
  const [selectedUnitId, setSelectedUnitId] = useState<string>('');
  const [officerNotes, setOfficerNotes] = useState<string>(
    'Establish primary perimeter firebreak along downwind buffer.'
  );
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitted, setIsSubmitted] = useState<boolean>(false);

  useEffect(() => {
    if (!incident) return;
    let cancelled = false;
    setUnitsLoading(true);
    setUnitsError(null);
    setSubmitError(null);
    setIsSubmitted(false);

    fetchUnits()
      .then((data) => {
        if (cancelled) return;
        setUnits(data);
        const firstStandby = data.find((u) => u.status === 'STANDBY');
        setSelectedUnitId(firstStandby?.id ?? '');
        setUnitsLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setUnitsError(err instanceof Error ? err.message : 'Unable to load dispatch units.');
        setUnitsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [incident]);

  if (!incident) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUnitId || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await onConfirmDispatch(incident.id, selectedUnitId, officerNotes);
      setIsSubmitted(true);
      setTimeout(() => {
        setIsSubmitted(false);
        setSubmitting(false);
        onClose();
      }, 650);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to dispatch unit.');
      setSubmitting(false);
    }
  };

  const hasStandbyUnit = units.some((u) => u.status === 'STANDBY');

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        background: 'rgba(0, 0, 0, 0.75)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 100,
        padding: '20px',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Emergency Tactical Unit Dispatch"
        className="glass-panel"
        style={{
          width: '100%',
          maxWidth: '560px',
          maxHeight: '90vh',
          overflowY: 'auto',
          padding: '28px',
          display: 'flex',
          flexDirection: 'column',
          gap: '20px',
          border: '1px solid rgba(16, 185, 129, 0.4)',
          boxShadow: '0 0 40px rgba(16, 185, 129, 0.2)',
        }}
      >
        {/* Modal Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                padding: '10px',
                borderRadius: '12px',
                background: 'rgba(16, 185, 129, 0.15)',
                border: '1px solid rgba(16, 185, 129, 0.3)',
              }}
            >
              <Truck size={24} color="var(--emerald-primary)" />
            </div>
            <div>
              <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--text-main)' }}>
                Emergency Tactical Unit Dispatch
              </h3>
              <p style={{ fontSize: '0.75rem', color: 'var(--emerald-primary)', margin: 0 }}>
                {incident.codeName} • {incident.location.sector}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close dispatch modal"
            onClick={onClose}
            style={{
              background: 'rgba(255, 255, 255, 0.05)',
              border: 'none',
              borderRadius: '8px',
              color: 'var(--text-muted)',
              cursor: 'pointer',
              padding: '6px',
            }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Incident Summary Mini Card */}
        <div
          style={{
            padding: '12px 16px',
            borderRadius: 'var(--radius-sm)',
            background: 'rgba(239, 68, 68, 0.08)',
            borderLeft: '3px solid var(--rose-danger)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            fontSize: '0.82rem',
          }}
        >
          <div>
            <div style={{ fontWeight: 700, color: 'var(--text-main)' }}>{incident.title}</div>
            <div style={{ color: 'var(--text-dim)', fontSize: '0.75rem' }}>
              AI Fire Risk Score: {incident.aiRisk.riskScorePercent}%
            </div>
          </div>
          <span className="badge badge-critical">{incident.severity}</span>
        </div>

        {/* Dispatch Form */}
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div>
            <label style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-muted)', display: 'block', marginBottom: '8px' }}>
              SELECT AVAILABLE EMERGENCY UNIT
            </label>

            {unitsLoading && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 0', color: 'var(--text-muted)' }}>
                <progress aria-label="Loading dispatch units" />
                <span style={{ fontSize: '0.8rem' }}>Loading units...</span>
              </div>
            )}

            {!unitsLoading && unitsError && (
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
                {unitsError}
              </div>
            )}

            {!unitsLoading && !unitsError && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {units.map((unit) => {
                  const isDeployed = unit.status === 'DEPLOYED';
                  const isSelected = !isDeployed && selectedUnitId === unit.id;
                  return (
                    <button
                      key={unit.id}
                      type="button"
                      disabled={isDeployed}
                      onClick={() => {
                        if (!isDeployed) setSelectedUnitId(unit.id);
                      }}
                      style={{
                        width: '100%',
                        textAlign: 'left',
                        padding: '12px',
                        borderRadius: 'var(--radius-sm)',
                        background: isSelected
                          ? 'rgba(16, 185, 129, 0.12)'
                          : isDeployed
                            ? 'rgba(255, 255, 255, 0.015)'
                            : 'rgba(255, 255, 255, 0.03)',
                        border: `1px solid ${isSelected ? 'var(--emerald-primary)' : 'var(--border-glass)'}`,
                        cursor: isDeployed ? 'not-allowed' : 'pointer',
                        opacity: isDeployed ? 0.55 : 1,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        fontSize: '0.85rem',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 700, color: isSelected ? 'var(--emerald-primary)' : 'var(--text-main)' }}>
                          {unit.name}
                        </div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>
                          {unit.type} • {unit.personnelCount} Personnel
                          {isDeployed
                            ? ` • DEPLOYED (${unit.assignedIncidentId ?? 'assigned'})`
                            : ` • ${unit.status}`}
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.75rem', color: 'var(--text-muted)', flexShrink: 0 }}>
                        <Clock size={14} color="var(--amber-warning)" />
                        ETA {unit.etaMinutes} mins
                      </div>
                    </button>
                  );
                })}
                {!hasStandbyUnit && (
                  <p style={{ fontSize: '0.78rem', color: 'var(--amber-warning)', margin: '4px 0 0' }}>
                    All units are currently deployed. Resolve an incident to release a unit to standby.
                  </p>
                )}
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="dispatch-notes-textarea"
              style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-muted)', display: 'block', marginBottom: '6px' }}
            >
              OFFICER TACTICAL DIRECTIVE &amp; INSTRUCTIONS
            </label>
            <textarea
              id="dispatch-notes-textarea"
              value={officerNotes}
              onChange={(e) => setOfficerNotes(e.target.value)}
              rows={3}
              style={{
                width: '100%',
                background: 'rgba(0, 0, 0, 0.4)',
                border: '1px solid var(--border-glass)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-main)',
                padding: '10px',
                fontSize: '0.85rem',
                fontFamily: 'var(--font-sans)',
                resize: 'none',
              }}
            />
          </div>

          {submitError && (
            <div
              role="alert"
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                background: 'rgba(239, 68, 68, 0.14)',
                border: '1px solid rgba(239, 68, 68, 0.45)',
                color: '#fff',
                fontSize: '0.8rem',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <AlertTriangle size={15} color="var(--rose-danger)" aria-hidden="true" />
              <span>{submitError}</span>
            </div>
          )}

          {/* Action Buttons */}
          <div style={{ display: 'flex', gap: '12px', marginTop: '6px' }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                flex: 1,
                background: 'transparent',
                border: '1px solid var(--border-glass)',
                color: 'var(--text-muted)',
                padding: '10px',
                borderRadius: 'var(--radius-sm)',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              CANCEL
            </button>

            <button
              type="submit"
              disabled={!selectedUnitId || submitting || isSubmitted || unitsLoading}
              style={{
                flex: 2,
                background: !selectedUnitId
                  ? 'rgba(148, 163, 184, 0.25)'
                  : isSubmitted
                    ? 'var(--emerald-primary)'
                    : 'linear-gradient(90deg, #10b981 0%, #06b6d4 100%)',
                color: !selectedUnitId ? 'var(--text-muted)' : '#090d16',
                border: 'none',
                padding: '10px',
                borderRadius: 'var(--radius-sm)',
                fontWeight: 800,
                fontSize: '0.9rem',
                cursor: !selectedUnitId || submitting ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
              }}
            >
              {isSubmitted ? (
                <>
                  <Check size={18} />
                  <span>DISPATCH CONFIRMED!</span>
                </>
              ) : (
                <>
                  <Truck size={18} />
                  <span>{submitting ? 'DISPATCHING...' : 'AUTHORIZE IMMEDIATE DISPATCH'}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
