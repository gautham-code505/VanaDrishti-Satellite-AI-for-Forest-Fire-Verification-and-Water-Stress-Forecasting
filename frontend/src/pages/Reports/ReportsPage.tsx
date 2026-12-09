import React, { useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { PageHeader } from '../../components/ui/PageHeader';
import { StatusDot } from '../../components/ui/StatusDot';
import { MetricCard } from '../../components/cards/MetricCard';
import { SkeletonTable } from '../../components/ui/Skeleton';
import { AIReportItem, fetchReports } from '../../services/incidentService';
import { fetchEvents } from '../../services/eventsService';

export const ReportsPage: React.FC = () => {
  const [reports, setReports] = useState<AIReportItem[]>([]);
  const [openEventsCount, setOpenEventsCount] = useState<number>(0);
  const [seasonEventsCount, setSeasonEventsCount] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState<number>(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    Promise.all([
      fetchReports(),
      fetchEvents({ state: 'open', limit: 500 }).catch(() => ({ items: [], total: 0 })),
      fetchEvents({ limit: 500 }).catch(() => ({ items: [], total: 0 })),
    ])
      .then(([data, openRes, allRes]) => {
        if (cancelled) return;
        setReports(data);
        setOpenEventsCount(openRes.total);
        const totalWithMerged = allRes.items.reduce(
          (sum, ev) => sum + 1 + (ev.mergedCount || 0),
          0
        );
        setSeasonEventsCount(totalWithMerged || allRes.total);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Unable to load incident reports.');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [nonce]);

  return (
    <div className="vd-page">
      <PageHeader
        title="Reports & Model Benchmarks"
        subtitle="Evaluated ML benchmark metrics and post-incident reports from resolved operations."
        actions={
          <button
            type="button"
            onClick={() => setNonce((n) => n + 1)}
            className="vd-btn vd-btn-secondary"
          >
            <RefreshCw size={16} strokeWidth={1.75} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        }
      />

      {/* Evaluated Model Metrics (from paper) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
        <MetricCard
          title="Fire Verifier (ROC-AUC)"
          value="0.676"
          subtitle="Rule engine baseline: 0.511"
          accentColor="var(--fire-dot)"
        />
        <MetricCard
          title="Water Forecast (C-Index)"
          value="0.743"
          subtitle="Climatology baseline: 0.708"
          accentColor="var(--water-dot)"
        />
        <MetricCard
          title="Resolved Incident Reports"
          value={loading ? '…' : reports.length}
          subtitle={`${openEventsCount} open events · ${seasonEventsCount} season alerts`}
          accentColor="var(--emerald-primary)"
        />
      </div>

      {/* Post-Incident Archive Table */}
      <section className="vd-surface" style={{ padding: '16px' }}>
        <h3 style={{ fontSize: '0.96rem', fontWeight: 700, margin: '0 0 12px' }}>
          Resolved Operations Log
        </h3>

        {loading && (
          <SkeletonTable rows={4} cols={6} label="Loading reports" />
        )}

        {!loading && error && (
          <div
            role="alert"
            style={{
              padding: '12px 14px',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--rose-tint)',
              border: '1px solid var(--rose-danger)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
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

        {!loading && !error && reports.length === 0 && (
          <p style={{ fontSize: '0.86rem', color: 'var(--text-muted)', padding: '8px 0', margin: 0 }}>
            No resolved incidents yet. Resolve an active incident on the Incidents page to archive a report here.
          </p>
        )}

        {!loading && !error && reports.length > 0 && (
          <div className="table-wrapper">
            <table className="vd-table">
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Incident Code</th>
                  <th scope="col" className="vd-num">Area (Ha)</th>
                  <th scope="col">Effectiveness</th>
                  <th scope="col">Outcome</th>
                  <th scope="col">Summary</th>
                </tr>
              </thead>
              <tbody>
                {reports.map((report) => (
                  <tr key={report.id ?? `${report.incidentId}-${report.generatedAt}`}>
                    <td data-label="Date" className="vd-mono" style={{ color: 'var(--text-muted)' }}>
                      {report.generatedAt.slice(0, 10)}
                    </td>
                    <td data-label="Incident Code" className="vd-mono" style={{ fontWeight: 600 }}>
                      {report.codeName}
                    </td>
                    <td data-label="Area (Ha)" className="vd-num">
                      {report.affectedAreaHectares}
                    </td>
                    <td data-label="Effectiveness" style={{ fontWeight: 600, color: 'var(--cyan-ai)' }}>
                      {report.dispatchEffectivenessRating}
                    </td>
                    <td data-label="Outcome">
                      <StatusDot label={report.outcome} tone="forest" />
                    </td>
                    <td data-label="Summary" style={{ color: 'var(--text-muted)' }}>
                      {report.executiveSummary}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
