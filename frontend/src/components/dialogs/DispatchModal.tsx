import React, { useState } from 'react';
import { X, Truck, Check, AlertCircle, Clock } from 'lucide-react';
import { EmergencyIncident, DispatchUnit } from '../../types/incident';
import { MOCK_DISPATCH_UNITS } from '../../services/incidentService';

interface DispatchModalProps {
  incident: EmergencyIncident | null;
  onClose: () => void;
  onConfirmDispatch: (incidentId: string, unitId: string, notes: string) => void;
}

export const DispatchModal: React.FC<DispatchModalProps> = ({
  incident,
  onClose,
  onConfirmDispatch,
}) => {
  const [selectedUnitId, setSelectedUnitId] = useState<string>(MOCK_DISPATCH_UNITS[0].id);
  const [officerNotes, setOfficerNotes] = useState<string>('Establish primary perimeter firebreak along north sector ridge.');
  const [isSubmitted, setIsSubmitted] = useState<boolean>(false);

  if (!incident) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitted(true);
    setTimeout(() => {
      onConfirmDispatch(incident.id, selectedUnitId, officerNotes);
      setIsSubmitted(false);
      onClose();
    }, 1200);
  };

  return (
    <div style={{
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
    }}>
      <div className="glass-panel" style={{
        width: '100%',
        maxWidth: '560px',
        padding: '28px',
        display: 'flex',
        flexDirection: 'column',
        gap: '20px',
        border: '1px solid rgba(16, 185, 129, 0.4)',
        boxShadow: '0 0 40px rgba(16, 185, 129, 0.2)',
      }}>
        {/* Modal Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{
              padding: '10px',
              borderRadius: '12px',
              background: 'rgba(16, 185, 129, 0.15)',
              border: '1px solid rgba(16, 185, 129, 0.3)',
            }}>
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
        <div style={{
          padding: '12px 16px',
          borderRadius: 'var(--radius-sm)',
          background: 'rgba(239, 68, 68, 0.08)',
          borderLeft: '3px solid var(--rose-danger)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          fontSize: '0.82rem',
        }}>
          <div>
            <div style={{ fontWeight: 700, color: 'var(--text-main)' }}>{incident.title}</div>
            <div style={{ color: 'var(--text-dim)', fontSize: '0.75rem' }}>AI Fire Risk Score: {incident.aiRisk.riskScorePercent}%</div>
          </div>
          <span className="badge badge-critical">{incident.severity}</span>
        </div>

        {/* Dispatch Form */}
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div>
            <label style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-muted)', display: 'block', marginBottom: '8px' }}>
              SELECT AVAILABLE EMERGENCY UNIT
            </label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {MOCK_DISPATCH_UNITS.map((unit) => {
                const isSelected = selectedUnitId === unit.id;
                return (
                  <div
                    key={unit.id}
                    onClick={() => setSelectedUnitId(unit.id)}
                    style={{
                      padding: '12px',
                      borderRadius: 'var(--radius-sm)',
                      background: isSelected ? 'rgba(16, 185, 129, 0.12)' : 'rgba(255, 255, 255, 0.03)',
                      border: `1px solid ${isSelected ? 'var(--emerald-primary)' : 'var(--border-glass)'}`,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      fontSize: '0.85rem',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, color: isSelected ? 'var(--emerald-primary)' : 'var(--text-main)' }}>
                        {unit.name}
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>
                        {unit.type} • {unit.personnelCount} Personnel
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      <Clock size={14} color="var(--amber-warning)" />
                      ETA {unit.etaMinutes} mins
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <label style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-muted)', display: 'block', marginBottom: '6px' }}>
              OFFICER TACTICAL DIRECTIVE & INSTRUCTIONS
            </label>
            <textarea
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
              disabled={isSubmitted}
              style={{
                flex: 2,
                background: isSubmitted ? 'var(--emerald-primary)' : 'linear-gradient(90deg, #10b981 0%, #06b6d4 100%)',
                color: '#090d16',
                border: 'none',
                padding: '10px',
                borderRadius: 'var(--radius-sm)',
                fontWeight: 800,
                fontSize: '0.9rem',
                cursor: 'pointer',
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
                  <span>AUTHORIZE IMMEDIATE DISPATCH</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
