import React from 'react';
import { Truck, Shield, Navigation, Clock, CheckCircle2, AlertCircle, UserCheck } from 'lucide-react';
import { MOCK_DISPATCH_UNITS } from '../../services/incidentService';

export const MissionsPage: React.FC = () => {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Title Panel */}
      <div className="glass-panel" style={{
        padding: '20px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <Truck size={26} color="var(--emerald-primary)" />
          <div>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-main)', margin: 0 }}>
              Field Operations & Tactical Unit Missions
            </h2>
            <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: 0 }}>
              Active ground hotshots, aerial water tankers, and autonomous Sentinel drone patrols
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '10px' }}>
          <span className="badge badge-safe">4 UNITS ON MISSION</span>
          <span className="badge badge-ai">1 READY ON STANDBY</span>
        </div>
      </div>

      {/* Grid of Active Deployment Units */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
        gap: '16px',
      }}>
        {MOCK_DISPATCH_UNITS.map((unit) => (
          <div key={unit.id} className="glass-panel" style={{
            padding: '20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
            borderLeft: `4px solid ${unit.status === 'DEPLOYED' ? 'var(--emerald-primary)' : 'var(--amber-warning)'}`,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: '0.7rem', fontFamily: 'var(--font-mono)', color: 'var(--text-dim)' }}>
                {unit.id}
              </span>
              <span className={unit.status === 'DEPLOYED' ? 'badge badge-safe' : 'badge badge-warning'}>
                {unit.status}
              </span>
            </div>

            <div>
              <h3 style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-main)', margin: 0 }}>
                {unit.name}
              </h3>
              <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: '2px 0 0 0' }}>
                Unit Type: <span style={{ color: 'var(--cyan-ai)', fontWeight: 600 }}>{unit.type}</span>
              </p>
            </div>

            <div style={{
              background: 'rgba(0, 0, 0, 0.25)',
              padding: '10px 12px',
              borderRadius: 'var(--radius-sm)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '0.8rem',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <UserCheck size={14} color="var(--emerald-primary)" />
                <span>{unit.personnelCount} Personnel</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--amber-warning)', fontWeight: 700 }}>
                <Clock size={14} />
                ETA: {unit.etaMinutes} mins
              </div>
            </div>

            <div style={{ display: 'flex', gap: '8px' }}>
              <button style={{
                flex: 1,
                background: 'rgba(255, 255, 255, 0.05)',
                border: '1px solid var(--border-glass)',
                color: 'var(--text-main)',
                padding: '6px',
                borderRadius: 'var(--radius-sm)',
                fontSize: '0.75rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}>
                RADIO COMM LINK
              </button>
              <button style={{
                flex: 1,
                background: 'rgba(16, 185, 129, 0.15)',
                border: '1px solid rgba(16, 185, 129, 0.3)',
                color: 'var(--emerald-primary)',
                padding: '6px',
                borderRadius: 'var(--radius-sm)',
                fontSize: '0.75rem',
                fontWeight: 700,
                cursor: 'pointer',
              }}>
                TRACK GPS TELEMETRY
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
