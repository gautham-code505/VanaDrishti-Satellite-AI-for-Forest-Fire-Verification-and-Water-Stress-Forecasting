import React, { useState } from 'react';
import { Flame, Shield, Radio, Navigation, Eye, Layers } from 'lucide-react';
import { EmergencyIncident } from '../../types/incident';

interface TacticalMapProps {
  incidents: EmergencyIncident[];
  onSelectIncident: (incident: EmergencyIncident) => void;
  selectedIncidentId: string;
}

export const TacticalMap: React.FC<TacticalMapProps> = ({
  incidents,
  onSelectIncident,
  selectedIncidentId,
}) => {
  const [activeLayer, setActiveLayer] = useState<'thermal' | 'wind' | 'units'>('thermal');

  return (
    <div className="glass-panel" style={{
      height: '100%',
      minHeight: '440px',
      padding: '20px',
      display: 'flex',
      flexDirection: 'column',
      gap: '14px',
      position: 'relative',
      overflow: 'hidden',
    }}>
      {/* Map Control Bar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', zIndex: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Navigation size={18} color="var(--emerald-primary)" />
          <h3 style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-main)' }}>
            Tactical GIS Grid • Sector Alpha (Sierra Nevada Region)
          </h3>
        </div>

        {/* Map Layer Toggles */}
        <div style={{
          display: 'flex',
          gap: '4px',
          background: 'rgba(0, 0, 0, 0.4)',
          padding: '4px',
          borderRadius: 'var(--radius-sm)',
          border: '1px solid var(--border-glass)',
        }}>
          <button
            onClick={() => setActiveLayer('thermal')}
            style={{
              background: activeLayer === 'thermal' ? 'var(--rose-danger)' : 'transparent',
              color: activeLayer === 'thermal' ? '#fff' : 'var(--text-muted)',
              border: 'none',
              padding: '4px 10px',
              borderRadius: '4px',
              fontSize: '0.75rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <Flame size={12} /> Thermal FLIR
          </button>
          <button
            onClick={() => setActiveLayer('wind')}
            style={{
              background: activeLayer === 'wind' ? 'var(--amber-warning)' : 'transparent',
              color: activeLayer === 'wind' ? '#000' : 'var(--text-muted)',
              border: 'none',
              padding: '4px 10px',
              borderRadius: '4px',
              fontSize: '0.75rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <Layers size={12} /> Wind Vectors
          </button>
          <button
            onClick={() => setActiveLayer('units')}
            style={{
              background: activeLayer === 'units' ? 'var(--cyan-ai)' : 'transparent',
              color: activeLayer === 'units' ? '#000' : 'var(--text-muted)',
              border: 'none',
              padding: '4px 10px',
              borderRadius: '4px',
              fontSize: '0.75rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <Shield size={12} /> Units Grid
          </button>
        </div>
      </div>

      {/* Simulated Tactical Radar / Topographic Grid Canvas Visual */}
      <div style={{
        flex: 1,
        borderRadius: 'var(--radius-sm)',
        background: '#060a12',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        position: 'relative',
        overflow: 'hidden',
        backgroundImage: `
          radial-gradient(circle at 50% 50%, rgba(16, 185, 129, 0.08) 0%, transparent 70%),
          linear-gradient(rgba(255, 255, 255, 0.03) 1px, transparent 1px),
          linear-gradient(90deg, rgba(255, 255, 255, 0.03) 1px, transparent 1px)
        `,
        backgroundSize: '100% 100%, 40px 40px, 40px 40px',
      }}>
        {/* Radar Sweep Effect */}
        <div style={{
          position: 'absolute',
          top: '-50%',
          left: '-50%',
          width: '200%',
          height: '200%',
          background: 'conic-gradient(from 0deg at 50% 50%, rgba(16, 185, 129, 0.12) 0deg, transparent 60deg, transparent 360deg)',
          animation: 'radarScan 10s linear infinite',
          pointerEvents: 'none',
        }} />

        {/* Map Coordinates Legend Overlay */}
        <div style={{
          position: 'absolute',
          bottom: '12px',
          left: '12px',
          fontSize: '0.7rem',
          fontFamily: 'var(--font-mono)',
          color: 'var(--emerald-primary)',
          background: 'rgba(0, 0, 0, 0.6)',
          padding: '4px 10px',
          borderRadius: '4px',
          border: '1px solid rgba(16, 185, 129, 0.3)',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
        }}>
          <Radio size={12} color="var(--emerald-primary)" />
          <span>GRID 37.7749° N, 119.4194° W • ELEV 1840M</span>
        </div>

        {/* Interactive Hotspot Incident Pins */}
        {incidents.map((inc, index) => {
          const isSelected = inc.id === selectedIncidentId;
          const positions = [
            { top: '32%', left: '55%' },
            { top: '65%', left: '78%' },
            { top: '48%', left: '28%' },
          ];
          const pos = positions[index % positions.length];

          return (
            <div
              key={inc.id}
              onClick={() => onSelectIncident(inc)}
              style={{
                position: 'absolute',
                top: pos.top,
                left: pos.left,
                transform: 'translate(-50%, -50%)',
                cursor: 'pointer',
                zIndex: 20,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              {/* Flame Radar Pulse */}
              <div style={{
                width: isSelected ? '42px' : '32px',
                height: isSelected ? '42px' : '32px',
                borderRadius: '50%',
                background: inc.severity === 'CRITICAL' ? 'rgba(239, 68, 68, 0.25)' : 'rgba(245, 158, 11, 0.25)',
                border: `2px solid ${inc.severity === 'CRITICAL' ? 'var(--rose-danger)' : 'var(--amber-warning)'}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: isSelected ? '0 0 25px var(--rose-danger)' : '0 0 10px rgba(0, 0, 0, 0.5)',
                transition: 'var(--transition-fast)',
              }}>
                <Flame size={isSelected ? 22 : 16} color={inc.severity === 'CRITICAL' ? 'var(--rose-danger)' : 'var(--amber-warning)'} />
              </div>

              {/* Pin Label */}
              <div style={{
                background: 'rgba(9, 13, 22, 0.9)',
                border: `1px solid ${isSelected ? 'var(--emerald-primary)' : 'var(--border-glass)'}`,
                padding: '2px 8px',
                borderRadius: '4px',
                fontSize: '0.65rem',
                fontWeight: 700,
                color: isSelected ? 'var(--emerald-primary)' : 'var(--text-main)',
                whiteSpace: 'nowrap',
              }}>
                {inc.codeName} ({inc.aiRisk.riskScorePercent}%)
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
