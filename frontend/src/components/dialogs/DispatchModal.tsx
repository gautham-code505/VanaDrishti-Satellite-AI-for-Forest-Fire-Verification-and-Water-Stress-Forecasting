import React, { useEffect, useState } from 'react';
import { X, Truck, Check, AlertTriangle, Clock } from 'lucide-react';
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
        zIndex: 100,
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
          border: '1px solid var(--border-glass)',
          boxShadow: '0 12px 32px rgba(27, 31, 29, 0.22)',
        }}
      >
        {/* Modal Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                padding: '9px',
                borderRadius: '10px',
                background: 'var(--emerald-glow)',
                color: 'var(--emerald-primary)',
              }}
            >
              <Truck size={22} />
            </div>
            <div>
              <h3 style={{ fontSize: '1.12rem', fontWeight: 800, color: 'var(--text-main)' }}>
                Unit Dispatch
              </h3>
              <p style={{ fontSize: '0.75rem', color: 'var(--emerald-primary)', margin: 0, fontWeight: 600 }}>
                {incident.codeName} • {incident.location.sector}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close dispatch modal"
            onClick={onClose}
            style={{
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border-glass)',
              borderRadius: '8px',
              color: 'var(--text-muted)',
              cursor: 'pointer',
              padding: '6px',
            }}
          >
            <X size={18} />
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
                  return (
                    <button
                      key={unit.id}
                      type="button"
                      disabled={disabled}
                      title={needsDirector ? 'Needs Field Director' : undefined}
                      onClick={() => {
                        if (!disabled) setSelectedUnitId(unit.id);
                      }}
                      style={{
                        width: '100%',
                        textAlign: 'left',
                        padding: '12px',
                        borderRadius: 'var(--radius-sm)',
                        background: isSelected
                          ? 'var(--emerald-glow)'
                          : disabled
                            ? 'var(--bg-subtle)'
                            : 'var(--bg-card)',
                        border: `1px solid ${isSelected ? 'var(--emerald-primary)' : 'var(--border-glass)'}`,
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
                        <div style={{ fontWeight: 700, color: isSelected ? 'var(--emerald-primary)' : 'var(--text-main)' }}>
                          {unit.name}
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
                        <Clock size={14} color="var(--amber-warning)" />
                        ETA {unit.etaMinutes} mins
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
          <div style={{ display: 'flex', gap: '12px', marginTop: '4px' }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                flex: 1,
                background: 'var(--bg-subtle)',
                border: '1px solid var(--border-glass)',
                color: 'var(--text-main)',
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
              className="btn-primary"
              style={{
                flex: 2,
                padding: '10px',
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
                  <span>{submitting ? 'DISPATCHING...' : 'AUTHORIZE DISPATCH'}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
