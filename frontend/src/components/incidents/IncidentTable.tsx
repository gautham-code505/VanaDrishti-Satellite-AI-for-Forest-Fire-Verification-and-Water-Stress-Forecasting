import React from 'react';
import { ShieldAlert, Flame, MapPin, Truck, ChevronRight } from 'lucide-react';
import { EmergencyIncident } from '../../types/incident';

interface IncidentTableProps {
  incidents: EmergencyIncident[];
  selectedIncidentId: string;
  onSelectIncident: (incident: EmergencyIncident) => void;
}

export const IncidentTable: React.FC<IncidentTableProps> = ({
  incidents,
  selectedIncidentId,
  onSelectIncident,
}) => {
  return (
    <div className="glass-panel" style={{
      padding: '20px',
      display: 'flex',
      flexDirection: 'column',
      gap: '16px',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <ShieldAlert size={20} color="var(--rose-danger)" />
          <h3 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-main)' }}>
            Active Incident & Emergency Stream
          </h3>
        </div>
        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
          Showing {incidents.length} Emergency Incidents
        </span>
      </div>

      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.82rem' }}>
          <thead>
            <tr style={{ borderBottom: '1px solid var(--border-glass)', color: 'var(--text-muted)' }}>
              <th style={{ padding: '10px 12px', fontWeight: 600 }}>INCIDENT CODE</th>
              <th style={{ padding: '10px 12px', fontWeight: 600 }}>LOCATION / SECTOR</th>
              <th style={{ padding: '10px 12px', fontWeight: 600 }}>SEVERITY</th>
              <th style={{ padding: '10px 12px', fontWeight: 600 }}>AI RISK SCORE</th>
              <th style={{ padding: '10px 12px', fontWeight: 600 }}>UNITS DISPATCHED</th>
              <th style={{ padding: '10px 12px', fontWeight: 600 }}>ACTION</th>
            </tr>
          </thead>
          <tbody>
            {incidents.map((inc) => {
              const isSelected = inc.id === selectedIncidentId;
              return (
                <tr
                  key={inc.id}
                  onClick={() => onSelectIncident(inc)}
                  style={{
                    borderBottom: '1px solid rgba(255, 255, 255, 0.04)',
                    background: isSelected ? 'rgba(16, 185, 129, 0.08)' : 'transparent',
                    cursor: 'pointer',
                    transition: 'var(--transition-fast)',
                  }}
                >
                  <td style={{ padding: '12px' }}>
                    <div style={{ fontWeight: 700, color: 'var(--text-main)' }}>{inc.codeName}</div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>{inc.id}</div>
                  </td>

                  <td style={{ padding: '12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--text-main)' }}>
                      <MapPin size={14} color="var(--cyan-ai)" />
                      {inc.location.sector}
                    </div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>
                      {inc.affectedAreaHectares} Hectares Affected
                    </div>
                  </td>

                  <td style={{ padding: '12px' }}>
                    <span className={inc.severity === 'CRITICAL' ? 'badge badge-critical' : inc.severity === 'WARNING' ? 'badge badge-warning' : 'badge badge-safe'}>
                      {inc.severity}
                    </span>
                  </td>

                  <td style={{ padding: '12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700, color: inc.aiRisk.riskScorePercent > 80 ? 'var(--rose-danger)' : 'var(--amber-warning)' }}>
                      <Flame size={14} />
                      {inc.aiRisk.riskScorePercent}%
                    </div>
                  </td>

                  <td style={{ padding: '12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--text-main)' }}>
                      <Truck size={14} color="var(--emerald-primary)" />
                      {inc.dispatchedUnitsCount} Teams Active
                    </div>
                  </td>

                  <td style={{ padding: '12px' }}>
                    <button style={{
                      background: 'rgba(255, 255, 255, 0.05)',
                      border: '1px solid var(--border-glass)',
                      padding: '4px 10px',
                      borderRadius: 'var(--radius-sm)',
                      color: 'var(--text-main)',
                      fontSize: '0.75rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                    }}>
                      <span>INSPECT</span>
                      <ChevronRight size={14} />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
