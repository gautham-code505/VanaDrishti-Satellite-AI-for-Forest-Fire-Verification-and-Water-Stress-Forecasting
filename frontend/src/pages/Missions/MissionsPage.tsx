import React, { useEffect, useState } from 'react';
import { Clock, UserCheck, AlertTriangle, RefreshCw } from 'lucide-react';
import { PageHeader } from '../../components/ui/PageHeader';
import { StatusDot } from '../../components/ui/StatusDot';
import { SkeletonCard } from '../../components/ui/Skeleton';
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
    <div className="vd-page">
      <PageHeader
        title="Dispatch & Tactical Units"
        subtitle="Active ground hotshots, aerial water tankers, and drone reconnaissance crews."
        actions={
          <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
            <StatusDot label={`${deployedCount} deployed`} tone="fire" />
            <StatusDot label={`${standbyCount} standby`} tone="forest" />
          </div>
        }
      />

      {loading && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '16px' }}>
          <SkeletonCard lines={3} minHeight={132} />
          <SkeletonCard lines={3} minHeight={132} />
          <SkeletonCard lines={3} minHeight={132} />
        </div>
      )}

      {!loading && error && (
        <div
          role="alert"
          className="vd-surface"
          style={{
            padding: '16px',
            borderColor: 'var(--rose-danger)',
            background: 'var(--rose-tint)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
            <AlertTriangle size={16} strokeWidth={1.75} color="var(--rose-danger)" aria-hidden="true" />
            {error}
          </span>
          <button type="button" onClick={() => setNonce((n) => n + 1)} className="vd-btn vd-btn-secondary">
            <RefreshCw size={16} strokeWidth={1.75} aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {!loading && !error && units.length === 0 && (
        <div className="vd-surface" style={{ padding: '20px', color: 'var(--text-muted)' }}>
          No tactical units registered yet.
        </div>
      )}

      {!loading && !error && units.length > 0 && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
            gap: '16px',
          }}
        >
          {units.map((unit) => (
            <div
              key={unit.id}
              className="vd-surface"
              style={{
                padding: '16px 20px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span className="vd-mono" style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>
                  {unit.id}
                </span>
                <StatusDot
                  label={unit.status}
                  tone={unit.status === 'DEPLOYED' ? 'fire' : 'forest'}
                />
              </div>

              <div>
                <h3 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-main)', margin: 0 }}>
                  {unit.name}
                </h3>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: '4px 0 0' }}>
                  Type: <span className="vd-mono">{unit.type}</span>
                  {unit.assignedIncidentId ? ` · Assigned: ${unit.assignedIncidentId}` : ''}
                </p>
              </div>

              <div
                style={{
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border-glass)',
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-sm)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: '0.8rem',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <UserCheck size={16} strokeWidth={1.75} color="var(--emerald-primary)" aria-hidden="true" />
                  <span>{unit.personnelCount} Personnel</span>
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: 'var(--amber-warning)', fontWeight: 600 }}>
                  <Clock size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span>ETA {unit.etaMinutes} min</span>
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
