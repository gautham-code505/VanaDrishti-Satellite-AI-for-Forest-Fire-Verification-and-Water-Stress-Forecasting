import React, { useState, useEffect, useMemo } from 'react';
import {
  ShieldAlert,
  Search,
  Flame,
  MapPin,
  Truck,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';
import { fetchIncidents, resolveIncident, triggerEvaluateIncident } from '../../services/incidentService';
import { EmergencyIncident } from '../../types/incident';
import { formatLat, formatLng } from '../../utils/mlFormatting';
import { ConfidenceMethodBadge } from '../../components/incidents/ConfidenceMethodBadge';

interface IncidentsPageProps {
  onOpenDispatch: (incident: EmergencyIncident) => void;
  refreshTrigger?: number;
  onIncidentUpdated?: () => void;
}

export const IncidentsPage: React.FC<IncidentsPageProps> = ({
  onOpenDispatch,
  refreshTrigger = 0,
  onIncidentUpdated,
}) => {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedSeverity, setSelectedSeverity] = useState<string>('ALL');
  const [incidentsList, setIncidentsList] = useState<EmergencyIncident[]>([]);
  const [selectedIncident, setSelectedIncident] = useState<EmergencyIncident | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [evaluating, setEvaluating] = useState<boolean>(false);
  const [resolving, setResolving] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [nonce, setNonce] = useState<number>(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    fetchIncidents()
      .then((data) => {
        if (cancelled) return;
        setIncidentsList(data);
        setSelectedIncident((prev) => {
          if (data.length === 0) return null;
          if (prev) {
            return data.find((i) => i.id === prev.id) ?? data[0];
          }
          return data[0];
        });
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Unable to load incidents.');
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [refreshTrigger, nonce]);

  const filteredIncidents = useMemo(
    () =>
      incidentsList.filter((inc) => {
        const q = searchQuery.toLowerCase();
        const matchesSearch =
          inc.title.toLowerCase().includes(q) ||
          inc.codeName.toLowerCase().includes(q) ||
          inc.location.sector.toLowerCase().includes(q);
        const matchesSeverity =
          selectedSeverity === 'ALL' || inc.severity === selectedSeverity;
        return matchesSearch && matchesSeverity;
      }),
    [incidentsList, searchQuery, selectedSeverity]
  );

  // Clear detail panel if the selected incident is filtered out.
  useEffect(() => {
    if (
      selectedIncident &&
      !filteredIncidents.some((inc) => inc.id === selectedIncident.id)
    ) {
      setSelectedIncident(null);
    }
  }, [filteredIncidents, selectedIncident]);

  const handleResolve = async (incident: EmergencyIncident) => {
    setResolving(true);
    setActionError(null);
    try {
      await resolveIncident(incident.id, 'RESOLVED');
      setNonce((n) => n + 1);
      onIncidentUpdated?.();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to resolve incident.');
    } finally {
      setResolving(false);
    }
  };

  const handleReevaluate = async (incident: EmergencyIncident) => {
    setEvaluating(true);
    setActionError(null);
    try {
      const updated = await triggerEvaluateIncident(incident.id);
      setIncidentsList((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setSelectedIncident(updated);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to re-evaluate incident.');
    } finally {
      setEvaluating(false);
    }
  };

  const isSelectedClosed =
    selectedIncident?.status === 'RESOLVED' || selectedIncident?.status === 'CONTAINED';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Header Controls & Filter Bar */}
      <div
        className="glass-panel"
        style={{
          padding: '16px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '16px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <ShieldAlert size={24} color="var(--rose-danger)" />
          <div>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-main)', margin: 0 }}>
              Forest Emergency Incidents Command
            </h2>
            <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: 0 }}>
              Real-time wildfire tracking &amp; FLIR drone anomaly feeds
            </p>
          </div>
        </div>

        {/* Search & Severity Filters */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border-glass)',
              padding: '6px 12px',
              borderRadius: 'var(--radius-sm)',
              width: '240px',
            }}
          >
            <Search size={16} color="var(--text-dim)" />
            <input
              type="text"
              aria-label="Search incidents"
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

          <div style={{ display: 'flex', gap: '4px' }}>
            {['ALL', 'CRITICAL', 'WARNING', 'MODERATE'].map((sev) => (
              <button
                key={sev}
                type="button"
                aria-pressed={selectedSeverity === sev}
                onClick={() => setSelectedSeverity(sev)}
                style={{
                  background:
                    selectedSeverity === sev
                      ? sev === 'CRITICAL'
                        ? 'var(--rose-danger)'
                        : sev === 'WARNING'
                          ? 'var(--amber-warning)'
                          : 'var(--emerald-primary)'
                      : 'var(--bg-subtle)',
                  color:
                    selectedSeverity === sev
                      ? '#ffffff'
                      : 'var(--text-main)',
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

      {loading && (
        <div className="glass-panel" style={{ padding: '24px', display: 'flex', alignItems: 'center', gap: '12px', color: 'var(--text-muted)' }}>
          <progress aria-label="Loading incidents" />
          <span>Loading incidents...</span>
        </div>
      )}

      {!loading && loadError && (
        <div
          role="alert"
          className="glass-panel"
          style={{
            padding: '16px 20px',
            borderColor: 'var(--rose-danger)',
            background: 'rgba(239, 68, 68, 0.12)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => setNonce((n) => n + 1)}
            style={{
              minHeight: '30px',
              padding: '4px 12px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid rgba(239, 68, 68, 0.45)',
              background: 'rgba(239, 68, 68, 0.22)',
              color: '#fff',
              fontSize: '0.78rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <RefreshCw size={13} aria-hidden="true" /> Retry
          </button>
        </div>
      )}

      {/* Main Grid: Incident List & Detailed Inspection View */}
      {!loading && !loadError && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '20px' }}>
          {/* Left Column: Incidents Cards Feed */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {filteredIncidents.length === 0 ? (
              <div className="glass-panel" style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)' }}>
                No incidents match
              </div>
            ) : (
              filteredIncidents.map((inc) => {
                const isSelected = selectedIncident?.id === inc.id;
                return (
                  <button
                    key={inc.id}
                    type="button"
                    onClick={() => {
                      setActionError(null);
                      setSelectedIncident(inc);
                    }}
                    className="glass-panel"
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      padding: '16px',
                      cursor: 'pointer',
                      border: `1px solid ${isSelected ? 'var(--emerald-primary)' : 'var(--border-glass)'}`,
                      background: isSelected ? 'rgba(16, 185, 129, 0.06)' : 'var(--bg-card)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '10px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Flame size={18} color={inc.severity === 'CRITICAL' ? 'var(--rose-danger)' : 'var(--amber-warning)'} />
                        <span style={{ fontWeight: 800, fontSize: '0.95rem', color: 'var(--text-main)' }}>
                          {inc.codeName}
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span className="badge badge-ai" style={{ fontSize: '0.65rem' }}>
                          {inc.status}
                        </span>
                        <span
                          className={
                            inc.severity === 'CRITICAL'
                              ? 'badge badge-critical'
                              : inc.severity === 'WARNING'
                                ? 'badge badge-warning'
                                : 'badge badge-safe'
                          }
                        >
                          {inc.severity}
                        </span>
                      </div>
                    </div>

                    <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>
                      {inc.title}
                    </p>

                    <div
                      style={{
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        fontSize: '0.75rem',
                        color: 'var(--text-dim)',
                        paddingTop: '6px',
                        borderTop: '1px solid rgba(255, 255, 255, 0.05)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <MapPin size={12} color="var(--cyan-ai)" />
                        {inc.location.sector}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--rose-danger)', fontWeight: 700 }}>
                        AI Risk: {inc.aiRisk.riskScorePercent}%
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Right Column: Detailed Telemetry Inspector */}
          {selectedIncident ? (
            <div className="glass-panel" style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
                <div>
                  <span style={{ fontSize: '0.75rem', color: 'var(--cyan-ai)', fontWeight: 700 }}>
                    DETAILED SECTOR TELEMETRY • {selectedIncident.status}
                  </span>
                  <h3 style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--text-main)', margin: '4px 0 0 0' }}>
                    {selectedIncident.codeName}
                  </h3>
                </div>

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    disabled={evaluating}
                    onClick={() => handleReevaluate(selectedIncident)}
                    style={{
                      background: 'rgba(6, 182, 212, 0.16)',
                      color: 'var(--cyan-ai)',
                      border: '1px solid rgba(6, 182, 212, 0.4)',
                      padding: '8px 14px',
                      borderRadius: 'var(--radius-sm)',
                      fontWeight: 800,
                      fontSize: '0.78rem',
                      cursor: evaluating ? 'wait' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    <span>{evaluating ? 'Re-evaluating...' : 'Re-evaluate'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={isSelectedClosed}
                    onClick={() => onOpenDispatch(selectedIncident)}
                    style={{
                      background: isSelectedClosed
                        ? 'var(--bg-subtle)'
                        : 'var(--emerald-primary)',
                      color: isSelectedClosed ? 'var(--text-muted)' : '#ffffff',
                      border: 'none',
                      padding: '8px 14px',
                      borderRadius: 'var(--radius-sm)',
                      fontWeight: 800,
                      fontSize: '0.78rem',
                      cursor: isSelectedClosed ? 'not-allowed' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <Truck size={15} />
                    <span>DISPATCH UNITS</span>
                  </button>

                  <button
                    type="button"
                    disabled={isSelectedClosed || resolving}
                    onClick={() => handleResolve(selectedIncident)}
                    style={{
                      background: isSelectedClosed
                        ? 'rgba(16, 185, 129, 0.14)'
                        : 'rgba(16, 185, 129, 0.2)',
                      color: 'var(--emerald-primary)',
                      border: '1px solid rgba(16, 185, 129, 0.45)',
                      padding: '8px 14px',
                      borderRadius: 'var(--radius-sm)',
                      fontWeight: 800,
                      fontSize: '0.78rem',
                      cursor: isSelectedClosed || resolving ? 'not-allowed' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <CheckCircle2 size={15} />
                    <span>{resolving ? 'RESOLVING...' : isSelectedClosed ? selectedIncident.status : 'RESOLVE'}</span>
                  </button>
                </div>
              </div>

              <ConfidenceMethodBadge aiRisk={selectedIncident.aiRisk} />

              {actionError && (
                <div
                  role="alert"
                  style={{
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'rgba(228, 87, 46, 0.12)',
                    border: '1px solid rgba(228, 87, 46, 0.45)',
                    color: 'var(--text-main)',
                    fontSize: '0.8rem',
                  }}
                >
                  {actionError}
                </div>
              )}

              <div
                style={{
                  background: 'var(--bg-subtle)',
                  padding: '14px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-glass)',
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: '12px',
                  fontSize: '0.8rem',
                }}
              >
                <div>
                  <span style={{ color: 'var(--text-dim)' }}>GPS Coordinates:</span>
                  <div style={{ fontWeight: 600, color: 'var(--text-main)', fontFamily: 'var(--font-mono)' }}>
                    {formatLat(selectedIncident.location.lat)}, {formatLng(selectedIncident.location.lng)}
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
              <div
                style={{
                  padding: '14px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'rgba(6, 182, 212, 0.08)',
                  borderLeft: '3px solid var(--cyan-ai)',
                  fontSize: '0.85rem',
                }}
              >
                <div style={{ fontWeight: 700, color: 'var(--cyan-ai)', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '6px' }}>
                  <AlertTriangle size={14} /> AI Decision Intelligence Note
                </div>
                <p style={{ margin: 0, color: 'var(--text-main)' }}>
                  {selectedIncident.aiRisk.aiExplanation}
                </p>
              </div>
            </div>
          ) : (
            <div className="glass-panel" style={{ padding: '24px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
              {filteredIncidents.length === 0
                ? 'No incidents match the current filter.'
                : 'Select an incident to view telemetry.'}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
