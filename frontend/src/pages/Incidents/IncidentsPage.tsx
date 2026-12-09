import React, { useState, useEffect, useMemo } from 'react';
import {
  Search,
  Truck,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';
import { PageHeader } from '../../components/ui/PageHeader';
import { StatusDot } from '../../components/ui/StatusDot';
import { SkeletonCard } from '../../components/ui/Skeleton';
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
    <div className="vd-page">
      <PageHeader
        title="Forest Emergency Incidents"
        subtitle="Active wildfire incidents scoped to your area, conformal evaluation details, and dispatch actions."
        actions={
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-glass)',
                padding: '0 10px',
                borderRadius: 'var(--radius-sm)',
                height: '36px',
                width: '220px',
              }}
            >
              <Search size={16} strokeWidth={1.75} color="var(--text-dim)" aria-hidden="true" />
              <input
                type="text"
                aria-label="Search incidents"
                placeholder="Search sector, code, title..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  padding: 0,
                  color: 'var(--text-main)',
                  fontSize: '0.84rem',
                  outline: 'none',
                  width: '100%',
                }}
              />
            </div>

            <div style={{ display: 'flex', gap: '4px' }} role="group" aria-label="Filter by severity">
              {['ALL', 'CRITICAL', 'WARNING', 'MODERATE'].map((sev) => (
                <button
                  key={sev}
                  type="button"
                  aria-pressed={selectedSeverity === sev}
                  onClick={() => setSelectedSeverity(sev)}
                  className={selectedSeverity === sev ? 'vd-btn vd-btn-primary' : 'vd-btn vd-btn-secondary'}
                  style={{ minHeight: '36px', padding: '0 10px', fontSize: '0.76rem' }}
                >
                  {sev}
                </button>
              ))}
            </div>
          </div>
        }
      />

      {loading && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '20px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <SkeletonCard lines={3} minHeight={116} />
            <SkeletonCard lines={3} minHeight={116} />
          </div>
          <SkeletonCard lines={6} minHeight={260} />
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
                    className="vd-surface"
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      padding: '16px',
                      cursor: 'pointer',
                      borderColor: isSelected ? 'var(--emerald-primary)' : 'var(--border-glass)',
                      borderLeftWidth: isSelected ? '3px' : '1px',
                      background: isSelected ? 'var(--bg-card)' : 'var(--bg-surface)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '10px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: '8px', flexWrap: 'wrap' }}>
                      <span className="vd-mono" style={{ fontWeight: 600, fontSize: '0.92rem', color: 'var(--text-main)' }}>
                        {inc.codeName}
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <StatusDot
                          label={inc.status}
                          tone={inc.status === 'RESOLVED' || inc.status === 'CONTAINED' ? 'forest' : 'water'}
                        />
                        <StatusDot
                          label={inc.severity}
                          tone={inc.severity === 'CRITICAL' ? 'fire' : inc.severity === 'WARNING' ? 'warning' : 'forest'}
                        />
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
                        fontSize: '0.76rem',
                        color: 'var(--text-dim)',
                        paddingTop: '8px',
                        borderTop: '1px solid var(--border-glass)',
                      }}
                    >
                      <span>{inc.location.sector}</span>
                      <span style={{ color: 'var(--rose-danger)', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                        AI Risk: {inc.aiRisk.riskScorePercent}%
                      </span>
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
                    title={evaluating ? 'Re-evaluation in progress' : undefined}
                    onClick={() => handleReevaluate(selectedIncident)}
                    className="vd-btn vd-btn-secondary"
                  >
                    <RefreshCw size={16} strokeWidth={1.75} aria-hidden="true" />
                    <span>{evaluating ? 'Re-evaluating...' : 'Re-evaluate'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={isSelectedClosed}
                    title={isSelectedClosed ? 'Incident already closed' : undefined}
                    onClick={() => onOpenDispatch(selectedIncident)}
                    className="vd-btn vd-btn-primary"
                  >
                    <Truck size={16} strokeWidth={1.75} aria-hidden="true" />
                    <span>Dispatch units</span>
                  </button>

                  <button
                    type="button"
                    disabled={isSelectedClosed || resolving}
                    title={isSelectedClosed ? 'Incident already closed' : undefined}
                    onClick={() => handleResolve(selectedIncident)}
                    className="vd-btn vd-btn-secondary"
                  >
                    <CheckCircle2 size={16} strokeWidth={1.75} aria-hidden="true" />
                    <span>{resolving ? 'Resolving...' : isSelectedClosed ? selectedIncident.status : 'Resolve'}</span>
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
