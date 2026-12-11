import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Download, Printer, RefreshCw, WifiOff } from 'lucide-react';
import { PageHeader } from '../../components/ui/PageHeader';
import { MetricCard } from '../../components/cards/MetricCard';
import { SkeletonCard, SkeletonTable } from '../../components/ui/Skeleton';
import { useAuth } from '../../contexts/AuthContext';
import { ApiError, NetworkOfflineError } from '../../services/apiClient';
import {
  downloadMonthlyReportCsv,
  fetchMonthlyReport,
} from '../../services/eventsService';
import type { MonthlyReport } from '../../types/events';
import { RESERVES } from '../../utils/mlFormatting';
import { formatStressDriver } from '../../utils/stressFormatting';

function getCurrentMonthStr(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function getLastFinishedMonthStr(): string {
  const now = new Date();
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
}

function formatMonthTitle(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  const d = new Date(Date.UTC(y, m - 1, 1));
  return new Intl.DateTimeFormat('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(d);
}

function formatIssueDate(isoDate: string | null | undefined): string {
  if (!isoDate) return '—';
  const parsed = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(parsed);
}

function formatLocalDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export const ReportsPage: React.FC = () => {
  const { user, role } = useAuth();
  const isAnalyst = role === 'ANALYST';
  const maxMonth = useMemo(() => getCurrentMonthStr(), []);

  const [reserve, setReserve] = useState<string>(() => user?.reserve ?? RESERVES[0]);
  const [month, setMonth] = useState<string>(() => getLastFinishedMonthStr());
  const [report, setReport] = useState<MonthlyReport | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [offlineError, setOfflineError] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [downloadingCsv, setDownloadingCsv] = useState<boolean>(false);

  useEffect(() => {
    if (user?.reserve) {
      setReserve(user.reserve);
    }
  }, [user?.reserve]);

  const loadReport = useCallback(async () => {
    if (!reserve || !month) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setOfflineError(true);
      setLoading(false);
      return;
    }
    setLoading(true);
    setOfflineError(false);
    setError(null);
    try {
      const data = await fetchMonthlyReport(reserve, month);
      setReport(data);
    } catch (err) {
      if (err instanceof NetworkOfflineError) {
        setOfflineError(true);
      } else {
        setError(
          err instanceof ApiError
            ? err.detail
            : err instanceof Error
            ? err.message
            : 'Unable to load monthly report.'
        );
      }
      setReport(null);
    } finally {
      setLoading(false);
    }
  }, [reserve, month]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const handleDownloadCsv = async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setOfflineError(true);
      return;
    }
    setDownloadingCsv(true);
    setError(null);
    try {
      await downloadMonthlyReportCsv(reserve, month);
    } catch (err) {
      if (err instanceof NetworkOfflineError) {
        setOfflineError(true);
      } else {
        setError(
          err instanceof ApiError
            ? err.detail
            : err instanceof Error
            ? err.message
            : 'Unable to download CSV.'
        );
      }
    } finally {
      setDownloadingCsv(false);
    }
  };

  return (
    <div className="vd-page vd-report-page">
      <div className="no-print">
        <PageHeader
          title="Monthly Report"
          subtitle="Reserve operations summary, field verification outcomes, and event-level CSV/PDF export."
          actions={
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="vd-btn vd-btn-secondary"
                disabled={loading || downloadingCsv || offlineError}
                onClick={() => void handleDownloadCsv()}
              >
                <Download size={16} strokeWidth={1.75} aria-hidden="true" />
                <span>{downloadingCsv ? 'Downloading…' : 'Download CSV'}</span>
              </button>
              <button
                type="button"
                className="vd-btn vd-btn-primary"
                disabled={loading || !report}
                onClick={() => window.print()}
              >
                <Printer size={16} strokeWidth={1.75} aria-hidden="true" />
                <span>Download PDF</span>
              </button>
              <button
                type="button"
                className="vd-btn vd-btn-secondary"
                disabled={loading}
                onClick={() => void loadReport()}
              >
                <RefreshCw size={16} strokeWidth={1.75} aria-hidden="true" />
                <span>Refresh</span>
              </button>
            </div>
          }
        />
      </div>

      {/* Controls Bar (hidden when printing) */}
      <section
        aria-label="Report filters"
        className="vd-surface no-print"
        style={{
          padding: '12px 16px',
          display: 'flex',
          flexWrap: 'wrap',
          gap: '12px',
          alignItems: 'center',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <label htmlFor="report-reserve" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
            Reserve
          </label>
          {isAnalyst ? (
            <select
              id="report-reserve"
              className="vd-select"
              value={reserve}
              onChange={(e) => setReserve(e.target.value)}
              style={{ width: '180px', height: '36px' }}
            >
              {RESERVES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          ) : (
            <span
              id="report-reserve"
              className="vd-mono"
              style={{
                padding: '6px 10px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-glass)',
                background: 'var(--bg-card)',
                fontSize: '0.82rem',
                fontWeight: 600,
              }}
            >
              {reserve}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <label htmlFor="report-month" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
            Month
          </label>
          <input
            id="report-month"
            type="month"
            max={maxMonth}
            value={month}
            onChange={(e) => {
              if (e.target.value && e.target.value <= maxMonth) {
                setMonth(e.target.value);
              }
            }}
            className="vd-input"
            style={{ width: '165px', height: '36px' }}
          />
        </div>
      </section>

      {offlineError && (
        <div
          role="alert"
          className="vd-surface"
          style={{
            padding: '14px 16px',
            borderColor: 'var(--amber-warning)',
            background: 'var(--amber-tint)',
            color: 'var(--amber-warning)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            fontWeight: 600,
            fontSize: '0.88rem',
          }}
        >
          <WifiOff size={16} strokeWidth={1.75} aria-hidden="true" />
          <span>Reports need a connection</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="vd-surface"
          style={{
            padding: '12px 14px',
            borderColor: 'var(--rose-danger)',
            background: 'var(--rose-tint)',
            color: 'var(--rose-danger)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            fontSize: '0.84rem',
            fontWeight: 600,
          }}
        >
          <AlertTriangle size={16} strokeWidth={1.75} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <SkeletonCard lines={3} minHeight={100} />
          <SkeletonTable rows={4} cols={6} label="Loading monthly report" />
        </div>
      ) : report ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {/* Report Formal Header */}
          <section className="vd-surface vd-print-block" style={{ padding: '18px 20px' }}>
            <h2
              style={{
                margin: 0,
                fontFamily: 'var(--font-serif)',
                fontSize: '1.3rem',
                color: 'var(--text-main)',
              }}
            >
              VanaDrishti monthly report — {report.reserve}
              {report.rangeName ? `, ${report.rangeName}` : ''} — {formatMonthTitle(report.month)}
            </h2>
            <div
              style={{
                marginTop: '6px',
                display: 'flex',
                flexWrap: 'wrap',
                gap: '14px',
                fontSize: '0.8rem',
                color: 'var(--text-muted)',
              }}
            >
              <span>Generated: {formatLocalDateTime(report.generatedAt)}</span>
              <span>By: {report.generatedBy}</span>
              <span>Event states as at {formatLocalDateTime(report.generatedAt)}</span>
            </div>
          </section>

          {/* Notes (highlighted list) */}
          {report.notes.length > 0 && (
            <section
              aria-label="Report notes"
              className="vd-surface vd-print-block"
              style={{
                padding: '14px 18px',
                borderColor: 'var(--amber-warning)',
                background: 'var(--amber-tint)',
                color: 'var(--amber-warning)',
              }}
            >
              <h3 style={{ margin: '0 0 6px', fontSize: '0.84rem', fontWeight: 700 }}>
                Data &amp; Operational Notes
              </h3>
              <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '0.82rem' }}>
                {report.notes.map((n, idx) => (
                  <li key={idx}>{n}</li>
                ))}
              </ul>
            </section>
          )}

          {report.totals.events === 0 && (
            <div
              className="vd-surface vd-print-block"
              style={{ padding: '20px', fontSize: '0.92rem', color: 'var(--text-muted)', fontWeight: 500 }}
            >
              No events this month
            </div>
          )}

          {/* Totals Cards */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
              gap: '12px',
            }}
          >
            <MetricCard title="Total Events" value={report.totals.events} subtitle={`${report.totals.open} open`} accentColor="var(--emerald-primary)" />
            <MetricCard title="Resolved" value={report.totals.resolved} subtitle={`${report.totals.falseAlarm} false alarm`} accentColor="var(--emerald-primary)" />
            <MetricCard title="Field Checked" value={report.totals.verified} subtitle={`${report.totals.verdicts} verdicts`} accentColor="var(--water-dot)" />
            <MetricCard
              title="Median Response"
              value={report.totals.medianResponseHours != null ? `${report.totals.medianResponseHours}h` : '—'}
              subtitle={`${report.totals.photos} photos · ${report.totals.voiceNotes} voice`}
              accentColor="var(--amber-warning)"
            />
          </div>

          {/* By Type Table */}
          <section className="vd-surface vd-print-block" style={{ padding: '16px' }}>
            <h3 style={{ margin: '0 0 10px', fontSize: '0.94rem', fontWeight: 700 }}>Events by Type</h3>
            {report.byType.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' }}>No events this month</p>
            ) : (
              <div className="table-wrapper">
                <table className="vd-table">
                  <thead>
                    <tr>
                      <th scope="col">Type</th>
                      <th scope="col">Family</th>
                      <th scope="col" style={{ textAlign: 'right' }}>Events</th>
                      <th scope="col" style={{ textAlign: 'right' }}>Open</th>
                      <th scope="col" style={{ textAlign: 'right' }}>Resolved</th>
                      <th scope="col" style={{ textAlign: 'right' }}>False alarm</th>
                      <th scope="col" style={{ textAlign: 'right' }}>Verdicts</th>
                      <th scope="col" style={{ textAlign: 'right' }}>Median hrs</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.byType.map((row) => (
                      <tr key={row.type}>
                        <td data-label="Type" className="vd-mono">{row.type}</td>
                        <td data-label="Family">{row.family}</td>
                        <td data-label="Events" className="vd-mono" style={{ textAlign: 'right' }}>{row.events}</td>
                        <td data-label="Open" className="vd-mono" style={{ textAlign: 'right' }}>{row.open}</td>
                        <td data-label="Resolved" className="vd-mono" style={{ textAlign: 'right' }}>{row.resolved}</td>
                        <td data-label="False alarm" className="vd-mono" style={{ textAlign: 'right' }}>{row.falseAlarm}</td>
                        <td data-label="Verdicts" className="vd-mono" style={{ textAlign: 'right' }}>{row.verdicts}</td>
                        <td data-label="Median hrs" className="vd-mono" style={{ textAlign: 'right' }}>
                          {row.medianResponseHours != null ? row.medianResponseHours : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* By Range Table */}
          <section className="vd-surface vd-print-block" style={{ padding: '16px' }}>
            <h3 style={{ margin: '0 0 10px', fontSize: '0.94rem', fontWeight: 700 }}>Events by Range</h3>
            {report.byRange.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' }}>No range breakdown this month</p>
            ) : (
              <div className="table-wrapper">
                <table className="vd-table">
                  <thead>
                    <tr>
                      <th scope="col">Range</th>
                      <th scope="col" style={{ textAlign: 'right' }}>Events</th>
                      <th scope="col" style={{ textAlign: 'right' }}>Open</th>
                      <th scope="col" style={{ textAlign: 'right' }}>Verdicts</th>
                      <th scope="col" style={{ textAlign: 'right' }}>Median hrs</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.byRange.map((row) => (
                      <tr key={row.rangeName}>
                        <td data-label="Range" style={{ fontWeight: 600 }}>{row.rangeName}</td>
                        <td data-label="Events" className="vd-mono" style={{ textAlign: 'right' }}>{row.events}</td>
                        <td data-label="Open" className="vd-mono" style={{ textAlign: 'right' }}>{row.open}</td>
                        <td data-label="Verdicts" className="vd-mono" style={{ textAlign: 'right' }}>{row.verdicts}</td>
                        <td data-label="Median hrs" className="vd-mono" style={{ textAlign: 'right' }}>
                          {row.medianResponseHours != null ? row.medianResponseHours : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Family Summaries: Fire, Water, Clearing, Stress */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '14px' }}>
            <section className="vd-surface vd-print-block" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.82rem' }}>
              <h3 style={{ margin: '0 0 4px', fontSize: '0.92rem', fontWeight: 700 }}>Fire</h3>
              <div>Alerts: <strong className="vd-mono">{report.fire.alerts}</strong></div>
              <div>
                Model labels:{' '}
                <span className="vd-mono">
                  {report.fire.modelLabels.verified} verified · {report.fire.modelLabels.uncertain} uncertain · {report.fire.modelLabels.likely_false} likely false
                </span>
              </div>
              <div>Field checked: <strong className="vd-mono">{report.fire.fieldChecked}</strong></div>
              <div>
                Verdicts:{' '}
                <span className="vd-mono">{report.fire.fieldFire} FIRE · {report.fire.fieldNoFire} NO_FIRE</span>
              </div>
              <div>
                Model agreement:{' '}
                <strong className="vd-mono">
                  {report.fire.modelAgreement != null ? `${Math.round(report.fire.modelAgreement * 100)}%` : '—'}
                </strong>
              </div>
            </section>

            <section className="vd-surface vd-print-block" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.82rem' }}>
              <h3 style={{ margin: '0 0 4px', fontSize: '0.92rem', fontWeight: 700 }}>Water</h3>
              <div>Cells at risk: <strong className="vd-mono">{report.water.cellsAtRisk}</strong></div>
              <div>Cells checked: <strong className="vd-mono">{report.water.cellsChecked}</strong></div>
              <div>
                Verdicts:{' '}
                <span className="vd-mono">{report.water.dry} dry · {report.water.low} low · {report.water.ok} ok</span>
              </div>
            </section>

            <section className="vd-surface vd-print-block" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.82rem' }}>
              <h3 style={{ margin: '0 0 4px', fontSize: '0.92rem', fontWeight: 700 }}>Clearing</h3>
              <div>Alerts: <strong className="vd-mono">{report.clearing.alerts}</strong></div>
              <div>Total area: <strong className="vd-mono">{report.clearing.areaHa} ha</strong></div>
              <div>
                Outcomes:{' '}
                <span className="vd-mono">{report.clearing.cleared} cleared · {report.clearing.natural} natural · {report.clearing.unverified} unverified</span>
              </div>
            </section>

            {report.stress !== null && (() => {
              const mv = report.stress.modelVersion ?? '';
              const isMockStress = mv.endsWith('-mock') || mv.includes('@mock');
              const issueDateStr = report.stress.issueDate ?? null;
              const notFromThisMonth = Boolean(
                issueDateStr && !issueDateStr.startsWith(report.month)
              );
              return (
                <section className="vd-surface vd-print-block" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.82rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <h3 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 700 }}>Latest stress issue</h3>
                    {isMockStress && (
                      <span
                        style={{
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          padding: '1px 6px',
                          borderRadius: '4px',
                          border: '1px solid var(--amber-warning)',
                          background: 'var(--amber-tint)',
                          color: 'var(--amber-warning)',
                        }}
                      >
                        Sample data
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                    Issued {formatIssueDate(issueDateStr)} · period{' '}
                    <span className="vd-mono">{report.stress.period ?? '—'}</span>
                  </div>
                  {notFromThisMonth && (
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                      Not from this month: shown for reference.
                    </div>
                  )}
                  <div>Mean index: <strong className="vd-mono">{report.stress.index.toFixed(2)}</strong> ({report.stress.cells} cells)</div>
                  <div>
                    Severe / High:{' '}
                    <strong className="vd-mono">{report.stress.severe} severe · {report.stress.high} high</strong>
                  </div>
                  <div>Main driver: <strong>{formatStressDriver(report.stress.topComponent)}</strong></div>
                </section>
              );
            })()}
          </div>

          {/* Sources Table */}
          <section className="vd-surface vd-print-block" style={{ padding: '16px' }}>
            <h3 style={{ margin: '0 0 10px', fontSize: '0.94rem', fontWeight: 700 }}>Data Sources (Ingest Runs)</h3>
            {report.sources.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' }}>No ingest runs recorded in this month.</p>
            ) : (
              <div className="table-wrapper">
                <table className="vd-table">
                  <thead>
                    <tr>
                      <th scope="col">Source</th>
                      <th scope="col" style={{ textAlign: 'right' }}>Runs</th>
                      <th scope="col" style={{ textAlign: 'right' }}>OK</th>
                      <th scope="col" style={{ textAlign: 'right' }}>Failed</th>
                      <th scope="col">Last run</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.sources.map((s) => (
                      <tr key={s.id}>
                        <td data-label="Source" style={{ fontWeight: 600 }}>{s.name}</td>
                        <td data-label="Runs" className="vd-mono" style={{ textAlign: 'right' }}>{s.runs}</td>
                        <td data-label="OK" className="vd-mono" style={{ textAlign: 'right' }}>{s.ok}</td>
                        <td data-label="Failed" className="vd-mono" style={{ textAlign: 'right' }}>{s.failed}</td>
                        <td data-label="Last run" className="vd-mono" style={{ fontSize: '0.76rem' }}>
                          {formatLocalDateTime(s.lastRunAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Model Changes */}
          <section className="vd-surface vd-print-block" style={{ padding: '16px' }}>
            <h3 style={{ margin: '0 0 8px', fontSize: '0.94rem', fontWeight: 700 }}>Model Changes</h3>
            {report.modelChanges.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' }}>No model changes this month.</p>
            ) : (
              <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '0.82rem', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {report.modelChanges.map((mc, idx) => (
                  <li key={idx}>
                    <span className="vd-mono">{formatLocalDateTime(mc.at)}</span> ·{' '}
                    <strong>{mc.action}</strong> — {mc.detail}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Print-only footer */}
          <div className="vd-print-footer" aria-hidden="true">
            VanaDrishti · {report.reserve} · {report.month}
          </div>
        </div>
      ) : null}
    </div>
  );
};
