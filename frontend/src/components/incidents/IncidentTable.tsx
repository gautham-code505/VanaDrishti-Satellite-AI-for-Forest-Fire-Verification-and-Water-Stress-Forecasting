import React from 'react';
import { ChevronRight } from 'lucide-react';
import { StatusDot } from '../ui/StatusDot';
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
    <div
      className="vd-surface"
      style={{
        padding: '20px',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
        <h3 style={{ fontSize: '0.96rem', fontWeight: 700, color: 'var(--text-main)', margin: 0 }}>
          Active Incident Stream
        </h3>
        <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
          {incidents.length} incident{incidents.length === 1 ? '' : 's'}
        </span>
      </div>

      {incidents.length === 0 ? (
        <p style={{ fontSize: '0.86rem', color: 'var(--text-muted)', margin: 0 }}>
          No incidents recorded for this reserve.
        </p>
      ) : (
        <div className="table-wrapper">
          <table className="vd-table">
            <thead>
              <tr>
                <th scope="col">Incident Code</th>
                <th scope="col">Location / Sector</th>
                <th scope="col">Severity</th>
                <th scope="col" className="vd-num">AI Risk</th>
                <th scope="col" className="vd-num">Units</th>
                <th scope="col">Action</th>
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
                      background: isSelected ? 'var(--bg-card-hover)' : undefined,
                      cursor: 'pointer',
                    }}
                  >
                    <td data-label="Code">
                      <div className="vd-mono" style={{ fontWeight: 600, color: 'var(--text-main)' }}>
                        {inc.codeName}
                      </div>
                      <div className="vd-mono" style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>
                        {inc.id}
                      </div>
                    </td>

                    <td data-label="Location">
                      <div>{inc.location.sector}</div>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-dim)' }}>
                        {inc.affectedAreaHectares} ha
                      </div>
                    </td>

                    <td data-label="Severity">
                      <StatusDot
                        label={inc.severity}
                        tone={
                          inc.severity === 'CRITICAL'
                            ? 'fire'
                            : inc.severity === 'WARNING'
                              ? 'warning'
                              : 'forest'
                        }
                      />
                    </td>

                    <td
                      data-label="AI Risk"
                      className="vd-num vd-mono"
                      style={{
                        fontWeight: 600,
                        color: inc.aiRisk.riskScorePercent > 80 ? 'var(--rose-danger)' : 'var(--amber-warning)',
                      }}
                    >
                      {inc.aiRisk.riskScorePercent}%
                    </td>

                    <td data-label="Units" className="vd-num" style={{ fontVariantNumeric: 'tabular-nums' }}>
                      {inc.dispatchedUnitsCount}
                    </td>

                    <td data-label="Action">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectIncident(inc);
                        }}
                        className="vd-btn vd-btn-secondary"
                        style={{ minHeight: '30px', padding: '0 10px', fontSize: '0.76rem' }}
                      >
                        <span>Inspect</span>
                        <ChevronRight size={14} strokeWidth={1.75} aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
