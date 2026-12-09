import React, { useEffect, useState } from 'react';
import { X, Truck, Check, AlertTriangle, Clock, Shield } from 'lucide-react';
import { SkeletonCard } from '../ui/Skeleton';
import { useAuth } from '../../contexts/AuthContext';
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
  const { role } = useAuth();
  const isDirector = role === 'FIELD_DIRECTOR';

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

  const isUnitDisabled = (unit: DispatchUnit): boolean => {
    if (unit.status === 'DEPLOYED') return true;
    if (unit.type === 'AERIAL_TANKER' && !isDirector) return true;
    return false;
  };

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
        const firstSelectable = data.find(
          (u) => u.status === 'STANDBY' && !(u.type === 'AERIAL_TANKER' && !isDirector)
        );
        setSelectedUnitId(firstSelectable?.id ?? '');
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
  }, [incident, isDirector]);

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

  const hasSelectableUnit = units.some((u) => !isUnitDisabled(u));

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        background: 'rgba(27, 31, 29, 0.55)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1200,
        padding: '20px',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Unit Dispatch"
        className="glass-panel"
        style={{
          width: '100%',
          maxWidth: '560px',
          maxHeight: '90vh',
          overflowY: 'auto',
          padding: '24px',
          background: 'var(--bg-surface)',
          display: 'flex',
          flexDirection: 'column',
          gap: '18px',
          border: '1px solid var(--border-strong)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <h3 style={{ fontFamily: 'var(--font-serif)', fontSize: '1.15rem', fontWeight: 600, color: 'var(--text-main)', margin: 0 }}>
              Unit Dispatch
            </h3>
            <p className="vd-mono" style={{ fontSize: '0.76rem', color: 'var(--text-muted)', margin: '2px 0 0' }}>
              {incident.codeName} · {incident.location.sector}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close dispatch modal"
            onClick={onClose}
            className="vd-icon-btn"
          >
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        {/* Incident Summary Mini Card */}
        <div
          style={{
            padding: '12px 14px',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--rose-glow)',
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
            <div style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>
              Risk Score: {incident.aiRisk.riskScorePercent}%
            </div>
          </div>
          <span className="badge badge-critical">{incident.severity}</span>
        </div>

        {/* Dispatch Form */}
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div>
            <label style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-muted)', display: 'block', marginBottom: '8px' }}>
              SELECT AVAILABLE UNIT
            </label>

            {unitsLoading && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <SkeletonCard lines={2} minHeight={58} />
                <SkeletonCard lines={2} minHeight={58} />
              </div>
            )}

            {!unitsLoading && unitsError && (
              <div
                role="alert"
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--rose-glow)',
                  border: '1px solid var(--rose-danger)',
                  color: 'var(--text-main)',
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
                  const needsDirector = unit.type === 'AERIAL_TANKER' && !isDirector;
                  const disabled = isDeployed || needsDirector;
                  const isSelected = !disabled && selectedUnitId === unit.id;
                  const isAerialAuthority = unit.type === 'AERIAL_TANKER' && isDirector && !isDeployed;
                  return (
                    <button
                      key={unit.id}
                      type="button"
                      disabled={disabled}
                      title={
                        isDeployed
                          ? `Unit deployed on ${unit.assignedIncidentId ?? 'another incident'}`
                          : needsDirector
                            ? 'Needs Field Director'
                            : isAerialAuthority
                              ? 'Director authority required — aerial tanker unlocked'
                              : undefined
                      }
                      onClick={() => {
                        if (!disabled) setSelectedUnitId(unit.id);
                      }}
                      style={{
                        width: '100%',
                        textAlign: 'left',
                        padding: '12px',
                        borderRadius: 'var(--radius-sm)',
                        background: isSelected
                          ? 'var(--emerald-tint)'
                          : disabled
                            ? 'var(--bg-subtle)'
                            : 'var(--bg-card)',
                        border: isSelected
                          ? '2px solid var(--emerald-primary)'
                          : isAerialAuthority
                            ? '1.5px solid var(--emerald-primary)'
                            : '1px solid var(--border-glass)',
                        cursor: disabled ? 'not-allowed' : 'pointer',
                        opacity: disabled ? 0.6 : 1,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        fontSize: '0.84rem',
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 700, color: isSelected || isAerialAuthority ? 'var(--emerald-primary)' : 'var(--text-main)' }}>
                            {unit.name}
                          </span>
                          {isAerialAuthority && (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                fontSize: '0.7rem',
                                fontWeight: 600,
                                color: 'var(--emerald-primary)',
                                padding: '1px 6px',
                                borderRadius: '4px',
                                border: '1px solid var(--emerald-primary)',
                                background: 'var(--emerald-tint)',
                              }}
                            >
                              <Shield size={12} strokeWidth={1.75} aria-hidden="true" />
                              Director authority
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                          {unit.type} • {unit.personnelCount} Personnel
                          {isDeployed
                            ? ` • DEPLOYED (${unit.assignedIncidentId ?? 'assigned'})`
                            : needsDirector
                              ? ' • Needs Field Director'
                              : ` • ${unit.status}`}
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.75rem', color: 'var(--text-muted)', flexShrink: 0 }}>
                        <Clock size={14} strokeWidth={1.75} color="var(--amber-warning)" aria-hidden="true" />
                        ETA {unit.etaMinutes} min
                      </div>
                    </button>
                  );
                })}
                {!hasSelectableUnit && (
                  <p style={{ fontSize: '0.78rem', color: 'var(--amber-warning)', margin: '4px 0 0' }}>
                    No eligible standby unit is available for your role.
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
              OFFICER TACTICAL DIRECTIVE
            </label>
            <textarea
              id="dispatch-notes-textarea"
              value={officerNotes}
              onChange={(e) => setOfficerNotes(e.target.value)}
              rows={3}
              style={{
                width: '100%',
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
                background: 'var(--rose-glow)',
                border: '1px solid var(--rose-danger)',
                color: 'var(--text-main)',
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
          <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
            <button
              type="button"
              onClick={onClose}
              className="vd-btn vd-btn-secondary"
              style={{ flex: 1 }}
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={!selectedUnitId || submitting || isSubmitted || unitsLoading}
              title={!selectedUnitId ? 'Select an available unit first' : undefined}
              className="vd-btn vd-btn-primary"
              style={{ flex: 2 }}
            >
              {isSubmitted ? (
                <>
                  <Check size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span>Dispatch confirmed</span>
                </>
              ) : (
                <>
                  <Truck size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span>{submitting ? 'Dispatching...' : 'Authorize dispatch'}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
