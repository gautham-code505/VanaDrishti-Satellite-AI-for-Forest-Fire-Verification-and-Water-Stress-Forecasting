import React, { useState, useEffect } from 'react';
import { ShieldAlert, Search, Filter, Plus, Flame, MapPin, Truck, AlertTriangle } from 'lucide-react';
import { MOCK_INCIDENTS, fetchIncidents } from '../../services/incidentService';
import { EmergencyIncident, SeverityLevel } from '../../types/incident';

interface IncidentsPageProps {
  onOpenDispatch: (incident: EmergencyIncident) => void;
}

export const IncidentsPage: React.FC<IncidentsPageProps> = ({ onOpenDispatch }) => {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedSeverity, setSelectedSeverity] = useState<string>('ALL');
  const [incidentsList, setIncidentsList] = useState<EmergencyIncident[]>(MOCK_INCIDENTS);
  const [selectedIncident, setSelectedIncident] = useState<EmergencyIncident | null>(MOCK_INCIDENTS[0]);

  useEffect(() => {
    fetchIncidents().then((data) => {
      setIncidentsList(data);
      if (data.length > 0) {
        setSelectedIncident(data[0]);
      }
    });
  }, []);

  const filteredIncidents = incidentsList.filter((inc) => {
    const matchesSearch = inc.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          inc.codeName.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          inc.location.sector.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesSeverity = selectedSeverity === 'ALL' || inc.severity === selectedSeverity;
    return matchesSearch && matchesSeverity;
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Header Controls & Filter Bar */}
      <div className="glass-panel" style={{
        padding: '16px 20px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '16px',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <ShieldAlert size={24} color="var(--rose-danger)" />
          <div>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-main)', margin: 0 }}>
              Forest Emergency Incidents Command
            </h2>
            <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: 0 }}>
              Real-time wildfire tracking & FLIR drone anomaly feeds
            </p>
          </div>
        </div>

        {/* Search & Severity Filters */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          {/* Search Box */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            background: 'rgba(0, 0, 0, 0.4)',
            border: '1px solid var(--border-glass)',
            padding: '6px 12px',
            borderRadius: 'var(--radius-sm)',
            width: '240px',
          }}>
            <Search size={16} color="var(--text-dim)" />
            <input
              type="text"
              placeholder="Search sector, code, title..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--text-main)',
                fontSize: '0.82rem',
                outline: 'none',
                width: '100%',
              }}
            />
          </div>

          {/* Severity Buttons */}
          <div style={{ display: 'flex', gap: '4px' }}>
            {['ALL', 'CRITICAL', 'WARNING', 'MODERATE'].map((sev) => (
              <button
                key={sev}
                onClick={() => setSelectedSeverity(sev)}
                style={{
                  background: selectedSeverity === sev ? (sev === 'CRITICAL' ? 'var(--rose-danger)' : sev === 'WARNING' ? 'var(--amber-warning)' : 'var(--cyan-ai)') : 'rgba(255, 255, 255, 0.04)',
                  color: selectedSeverity === sev && (sev === 'WARNING' || sev === 'ALL') ? '#000' : '#fff',
                  border: '1px solid var(--border-glass)',
                  padding: '6px 12px',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {sev}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Grid: Incident List & Detailed Inspection View */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
        {/* Left Column: Incidents Cards Feed */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {filteredIncidents.map((inc) => {
            const isSelected = selectedIncident?.id === inc.id;
            return (
              <div
                key={inc.id}
                onClick={() => setSelectedIncident(inc)}
                className="glass-panel"
                style={{
                  padding: '16px',
                  cursor: 'pointer',
                  border: `1px solid ${isSelected ? 'var(--emerald-primary)' : 'var(--border-glass)'}`,
                  background: isSelected ? 'rgba(16, 185, 129, 0.06)' : 'var(--bg-card)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Flame size={18} color={inc.severity === 'CRITICAL' ? 'var(--rose-danger)' : 'var(--amber-warning)'} />
                    <span style={{ fontWeight: 800, fontSize: '0.95rem', color: 'var(--text-main)' }}>
                      {inc.codeName}
                    </span>
                  </div>
                  <span className={inc.severity === 'CRITICAL' ? 'badge badge-critical' : inc.severity === 'WARNING' ? 'badge badge-warning' : 'badge badge-safe'}>
                    {inc.severity}
                  </span>
                </div>

                <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>
                  {inc.title}
                </p>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--text-dim)', paddingTop: '6px', borderTop: '1px solid rgba(255, 255, 255, 0.05)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <MapPin size={12} color="var(--cyan-ai)" />
                    {inc.location.sector}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--rose-danger)', fontWeight: 700 }}>
                    AI Risk: {inc.aiRisk.riskScorePercent}%
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Right Column: Detailed Telemetry Inspector */}
        {selectedIncident ? (
          <div className="glass-panel" style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <span style={{ fontSize: '0.75rem', color: 'var(--cyan-ai)', fontWeight: 700 }}>DETAILED SECTOR TELEMETRY</span>
                <h3 style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--text-main)', margin: '4px 0 0 0' }}>
                  {selectedIncident.codeName}
                </h3>
              </div>
              <button
                onClick={() => onOpenDispatch(selectedIncident)}
                style={{
                  background: 'linear-gradient(90deg, #10b981 0%, #06b6d4 100%)',
                  color: '#090d16',
                  border: 'none',
                  padding: '8px 16px',
                  borderRadius: 'var(--radius-sm)',
                  fontWeight: 800,
                  fontSize: '0.8rem',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <Truck size={16} />
                <span>DISPATCH UNITS</span>
              </button>
            </div>

            <div style={{
              background: 'rgba(0, 0, 0, 0.25)',
              padding: '14px',
              borderRadius: 'var(--radius-sm)',
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '12px',
              fontSize: '0.8rem',
            }}>
              <div>
                <span style={{ color: 'var(--text-dim)' }}>GPS Coordinates:</span>
                <div style={{ fontWeight: 600, color: 'var(--text-main)', fontFamily: 'var(--font-mono)' }}>
                  {selectedIncident.location.lat}° N, {selectedIncident.location.lng}° W
                </div>
              </div>
              <div>
                <span style={{ color: 'var(--text-dim)' }}>Elevation:</span>
                <div style={{ fontWeight: 600, color: 'var(--text-main)' }}>
                  {selectedIncident.location.altitudeMeters} Meters
                </div>
              </div>
              <div>
                <span style={{ color: 'var(--text-dim)' }}>Affected Area:</span>
                <div style={{ fontWeight: 600, color: 'var(--amber-warning)' }}>
                  {selectedIncident.affectedAreaHectares} Hectares
                </div>
              </div>
              <div>
                <span style={{ color: 'var(--text-dim)' }}>Dispatched Crews:</span>
                <div style={{ fontWeight: 600, color: 'var(--emerald-primary)' }}>
                  {selectedIncident.dispatchedUnitsCount} Tactical Teams
                </div>
              </div>
            </div>

            {/* AI Explanation Callout */}
            <div style={{
              padding: '14px',
              borderRadius: 'var(--radius-sm)',
              background: 'rgba(6, 182, 212, 0.08)',
              borderLeft: '3px solid var(--cyan-ai)',
              fontSize: '0.85rem',
            }}>
              <div style={{ fontWeight: 700, color: 'var(--cyan-ai)', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '6px' }}>
                <AlertTriangle size={14} /> AI Decision Intelligence Note
              </div>
              <p style={{ margin: 0, color: 'var(--text-main)' }}>{selectedIncident.aiRisk.aiExplanation}</p>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
};
