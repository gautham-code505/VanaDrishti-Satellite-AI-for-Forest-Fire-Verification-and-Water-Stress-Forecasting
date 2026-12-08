import React, { useEffect, useState } from 'react';
import { Truck, Clock, UserCheck, AlertTriangle, RefreshCw } from 'lucide-react';
import { DispatchUnit } from '../../types/incident';
import { fetchUnits } from '../../services/incidentService';

interface MissionsPageProps {
  refreshTrigger?: number;
}

export const MissionsPage: React.FC<MissionsPageProps> = ({ refreshTrigger = 0 }) => {
  const [units, setUnits] = useState<DispatchUnit[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState<number>(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchUnits()
      .then((data) => {
        if (cancelled) return;
        setUnits(data);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Unable to load dispatch units.');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [refreshTrigger, nonce]);

  const deployedCount = units.filter((u) => u.status === 'DEPLOYED').length;
  const standbyCount = units.filter((u) => u.status === 'STANDBY').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Title Panel */}
      <div
        className="glass-panel"
        style={{
          padding: '20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <Truck size={26} color="var(--emerald-primary)" />
          <div>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-main)', margin: 0 }}>
              Field Operations &amp; Tactical Unit Missions
            </h2>
            <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: 0 }}>
              Active ground hotshots, aerial water tankers, and autonomous Sentinel drone patrols
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <span className="badge badge-safe">{deployedCount} UNITS ON MISSION</span>
          <span className="badge badge-ai">{standbyCount} READY ON STANDBY</span>
        </div>
      </div>

      {loading && (
        <div className="glass-panel" style={{ padding: '24px', display: 'flex', alignItems: 'center', gap: '12px', color: 'var(--text-muted)' }}>
          <progress aria-label="Loading dispatch units" />
          <span>Loading dispatch units...</span>
        </div>
      )}

      {!loading && error && (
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
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
            <AlertTriangle size={16} color="var(--rose-danger)" aria-hidden="true" />
            {error}
          </span>
          <button
            type="button"
            onClick={() => setNonce((n) => n + 1)}
            style={{
              minHeight: '30px',
              padding: '4px 12px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid rgba(228, 87, 46, 0.45)',
              background: 'rgba(228, 87, 46, 0.14)',
              color: 'var(--text-main)',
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

      {/* Grid of Active Deployment Units */}
      {!loading && !error && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
            gap: '16px',
          }}
        >
          {units.map((unit) => (
            <div
              key={unit.id}
              className="glass-panel"
              style={{
                padding: '20px',
                display: 'flex',
                flexDirection: 'column',
                gap: '14px',
                borderLeft: `4px solid ${unit.status === 'DEPLOYED' ? 'var(--emerald-primary)' : 'var(--amber-warning)'}`,
              }}
            >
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
                  {unit.assignedIncidentId ? ` • Assigned: ${unit.assignedIncidentId}` : ''}
                </p>
              </div>

              <div
                style={{
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border-glass)',
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-sm)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: '0.8rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <UserCheck size={14} color="var(--emerald-primary)" />
                  <span>{unit.personnelCount} Personnel</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--amber-warning)', fontWeight: 700 }}>
                  <Clock size={14} />
                  ETA: {unit.etaMinutes} mins
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
