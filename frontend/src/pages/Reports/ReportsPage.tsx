import React, { useEffect, useState } from 'react';
import { FileText, Droplets, Flame, ShieldCheck, AlertTriangle, RefreshCw } from 'lucide-react';
import { AIReportItem, fetchReports } from '../../services/incidentService';

export const ReportsPage: React.FC = () => {
  const [reports, setReports] = useState<AIReportItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState<number>(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchReports()
      .then((data) => {
        if (cancelled) return;
        setReports(data);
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Header */}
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
          <FileText size={26} color="var(--cyan-ai)" />
          <div>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-main)', margin: 0 }}>
              Tactical Analytics &amp; Post-Mortem Intelligence
            </h2>
            <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: 0 }}>
              Evaluated ML benchmarks and post-incident reports from resolved operations
            </p>
          </div>
        </div>
      </div>

      {/* Evaluated Model Metrics (from paper) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
        <div className="glass-panel" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>
              FIRE VERIFIER (ROC-AUC)
            </span>
            <Flame size={18} color="var(--rose-danger)" />
          </div>
          <div style={{ fontSize: '1.8rem', fontWeight: 800, color: 'var(--cyan-ai)', margin: '8px 0' }}>
            0.676
          </div>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>
            Rule engine baseline: 0.511
          </span>
        </div>

        <div className="glass-panel" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>
              WATER FORECAST (C-INDEX)
            </span>
            <Droplets size={18} color="var(--cyan-ai)" />
          </div>
          <div style={{ fontSize: '1.8rem', fontWeight: 800, color: 'var(--emerald-primary)', margin: '8px 0' }}>
            0.743
          </div>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>
            Climatology baseline: 0.708
          </span>
        </div>

        <div className="glass-panel" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>
              RESOLVED INCIDENT REPORTS
            </span>
            <ShieldCheck size={18} color="var(--amber-warning)" />
          </div>
          <div style={{ fontSize: '1.8rem', fontWeight: 800, color: 'var(--text-main)', margin: '8px 0' }}>
            {loading ? '...' : reports.length}
          </div>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            Compiled post-incident summaries
          </span>
        </div>
      </div>

      {/* Post Mortem Logs Table */}
      <div className="glass-panel" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <h3 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-main)' }}>
          Resolved Incident Reports
        </h3>

        {loading && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 0', color: 'var(--text-muted)' }}>
            <progress aria-label="Loading reports" />
            <span>Loading post-incident reports...</span>
          </div>
        )}

        {!loading && error && (
          <div
            role="alert"
            style={{
              padding: '12px 14px',
              borderRadius: 'var(--radius-sm)',
              background: 'rgba(239, 68, 68, 0.12)',
              border: '1px solid rgba(239, 68, 68, 0.4)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              flexWrap: 'wrap',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <AlertTriangle size={15} color="var(--rose-danger)" aria-hidden="true" />
              {error}
            </span>
            <button
              type="button"
              onClick={() => setNonce((n) => n + 1)}
              style={{
                minHeight: '28px',
                padding: '4px 10px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid rgba(228, 87, 46, 0.45)',
                background: 'rgba(228, 87, 46, 0.14)',
                color: 'var(--text-main)',
                fontSize: '0.75rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
              }}
            >
              <RefreshCw size={12} aria-hidden="true" /> Retry
            </button>
          </div>
        )}

        {!loading && !error && reports.length === 0 && (
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', padding: '12px 0' }}>
            No resolved incidents yet
          </p>
        )}

        {!loading && !error && reports.length > 0 && (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem', textAlign: 'left' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-glass)', color: 'var(--text-muted)' }}>
                  <th scope="col" style={{ padding: '10px' }}>DATE</th>
                  <th scope="col" style={{ padding: '10px' }}>INCIDENT CODE</th>
                  <th scope="col" style={{ padding: '10px' }}>AREA (HA)</th>
                  <th scope="col" style={{ padding: '10px' }}>EFFECTIVENESS</th>
                  <th scope="col" style={{ padding: '10px' }}>OUTCOME</th>
                  <th scope="col" style={{ padding: '10px' }}>SUMMARY</th>
                </tr>
              </thead>
              <tbody>
                {reports.map((report) => (
                  <tr
                    key={report.id ?? `${report.incidentId}-${report.generatedAt}`}
                    style={{ borderBottom: '1px solid var(--border-glass)' }}
                  >
                    <td style={{ padding: '10px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                      {report.generatedAt.slice(0, 10)}
                    </td>
                    <td style={{ padding: '10px', fontWeight: 700, color: 'var(--text-main)' }}>
                      {report.codeName}
                    </td>
                    <td style={{ padding: '10px' }}>{report.affectedAreaHectares}</td>
                    <td style={{ padding: '10px', color: 'var(--cyan-ai)', fontWeight: 700 }}>
                      {report.dispatchEffectivenessRating}
                    </td>
                    <td style={{ padding: '10px' }}>
                      <span className="badge badge-safe">{report.outcome}</span>
                    </td>
                    <td style={{ padding: '10px', color: 'var(--text-muted)' }}>
                      {report.executiveSummary}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
