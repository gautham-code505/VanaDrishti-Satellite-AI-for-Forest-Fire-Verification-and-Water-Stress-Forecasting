import React, { FormEvent, useEffect, useMemo, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { PageHeader } from '../../components/ui/PageHeader';
import { StatusDot } from '../../components/ui/StatusDot';
import { SkeletonTable } from '../../components/ui/Skeleton';
import { useAuth } from '../../contexts/AuthContext';
import { MlDataState } from '../../hooks/useMlData';
import { createFieldReport, listFieldReports } from '../../services/fieldService';
import { FieldReport, FireVerdict, WaterVerdict } from '../../types/auth';
import { AgreementCard } from '../../components/field/AgreementCard';

interface FieldReportsPageProps {
  mlData: MlDataState;
  filterAlertId?: string | null;
  onClearFilterAlert?: () => void;
  onOpenEventInInbox?: (eventId: string) => void;
}

export const FieldReportsPage: React.FC<FieldReportsPageProps> = ({
  mlData,
  filterAlertId = null,
  onClearFilterAlert,
  onOpenEventInInbox,
}) => {
  const { user, role } = useAuth();
  const [reports, setReports] = useState<FieldReport[]>([]);
  const [kindFilter, setKindFilter] = useState<'ALL' | 'FIRE' | 'WATER'>('ALL');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState<number>(0);

  // New report form (for reporters)
  const canReport = role === 'FIELD_DIRECTOR' || role === 'RANGE_OFFICER' || role === 'FIELD_STAFF';
  const showAgreement = role === 'ANALYST' || role === 'FIELD_DIRECTOR';

  const [reportKind, setReportKind] = useState<'FIRE' | 'WATER'>('FIRE');
  const [targetId, setTargetId] = useState<string>(filterAlertId ?? '');
  const [verdict, setVerdict] = useState<FireVerdict | WaterVerdict>('FIRE');
  const [note, setNote] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [recentReportId, setRecentReportId] = useState<string | null>(null);
  const [recentLinkedEventId, setRecentLinkedEventId] = useState<string | null>(null);

  useEffect(() => {
    if (filterAlertId) {
      setReportKind('FIRE');
      setTargetId(filterAlertId);
    }
  }, [filterAlertId]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    listFieldReports(kindFilter === 'ALL' ? undefined : { kind: kindFilter })
      .then((rows) => {
        if (cancelled) return;
        setReports(rows);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Unable to load field reports.');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [kindFilter, refreshNonce]);

  const alertOptions = useMemo(() => mlData.seasonAlerts.slice(0, 50), [mlData.seasonAlerts]);
  const cellOptions = useMemo(
    () => (mlData.waterGrid?.features ?? []).map((f) => f.properties).slice(0, 80),
    [mlData.waterGrid]
  );

  useEffect(() => {
    if (reportKind === 'FIRE') {
      setVerdict('FIRE');
      if (!targetId && alertOptions.length > 0) setTargetId(alertOptions[0].id);
    } else {
      setVerdict('OK');
      if (cellOptions.length > 0) setTargetId(cellOptions[0].cell_id);
    }
  }, [reportKind]);

  const displayedReports = useMemo(() => {
    if (!filterAlertId) return reports;
    return reports.filter((r) => r.alertId === filterAlertId);
  }, [reports, filterAlertId]);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!targetId) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const created = await createFieldReport(
        reportKind === 'FIRE'
          ? { kind: 'FIRE', alertId: targetId, verdict, note }
          : { kind: 'WATER', cellId: targetId, verdict, note }
      );
      setRecentReportId(created.id);
      setRecentLinkedEventId(created.eventId ?? null);
      window.setTimeout(() => setRecentReportId(null), 1100);
      setNote('');
      setRefreshNonce((n) => n + 1);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to file report.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="vd-page">
      <PageHeader
        title={role === 'FIELD_STAFF' ? 'Report Fire / Water' : 'Field Reports'}
        subtitle="Ground-truth verification checks logged by beat staff and range officers."
        actions={
          <div style={{ display: 'flex', gap: '6px' }} role="group" aria-label="Filter report kind">
            {(['ALL', 'FIRE', 'WATER'] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kindFilter === k}
                onClick={() => setKindFilter(k)}
                className={kindFilter === k ? 'vd-btn vd-btn-primary' : 'vd-btn vd-btn-secondary'}
              >
                {k}
              </button>
            ))}
          </div>
        }
      />

      {filterAlertId && (
        <div className="vd-surface" style={{ padding: '12px 16px', borderColor: 'var(--cyan-ai)', background: 'var(--cyan-tint)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.84rem', fontWeight: 500 }}>
            Filtered to alert <strong className="vd-mono">{filterAlertId}</strong> (for field verification)
          </span>
          {onClearFilterAlert && (
            <button
              type="button"
              onClick={onClearFilterAlert}
              className="vd-btn vd-btn-secondary"
              style={{ minHeight: '30px', padding: '0 10px', fontSize: '0.78rem' }}
            >
              <X size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>Clear alert filter</span>
            </button>
          )}
        </div>
      )}

      {showAgreement && (
        <AgreementCard reserve={user?.reserve ?? undefined} refreshTrigger={refreshNonce} />
      )}

      {canReport && (
        <form onSubmit={handleSubmit} className="vd-surface" style={{ padding: '20px', display: 'grid', gap: '12px' }}>
          <h3 style={{ fontSize: '0.96rem', fontWeight: 700, margin: 0 }}>
            File Field Verification Report
          </h3>
          {reportKind === 'WATER' && (
            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--cyan-ai)' }}>
              Never type exact water locations, 1 km cells only.
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <label htmlFor="fr-kind" style={{ fontSize: '0.75rem', fontWeight: 700 }}>Kind</label>
              <select
                id="fr-kind"
                className="vd-select"
                value={reportKind}
                onChange={(e) => setReportKind(e.target.value as 'FIRE' | 'WATER')}
              >
                <option value="FIRE">FIRE (Alert check)</option>
                <option value="WATER">WATER (1 km cell)</option>
              </select>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <label htmlFor="fr-target" style={{ fontSize: '0.75rem', fontWeight: 700 }}>
                {reportKind === 'FIRE' ? 'Alert ID' : '1 km Cell ID'}
              </label>
              {reportKind === 'FIRE' ? (
                <select id="fr-target" className="vd-select" value={targetId} onChange={(e) => setTargetId(e.target.value)}>
                  {filterAlertId && !alertOptions.some((a) => a.id === filterAlertId) && (
                    <option value={filterAlertId}>{filterAlertId}</option>
                  )}
                  {alertOptions.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.id} ({a.reserve} · {a.date})
                    </option>
                  ))}
                </select>
              ) : (
                <select id="fr-target" className="vd-select" value={targetId} onChange={(e) => setTargetId(e.target.value)}>
                  {cellOptions.map((c) => (
                    <option key={c.cell_id} value={c.cell_id}>
                      {c.cell_id} ({c.reserve})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <label htmlFor="fr-verdict" style={{ fontSize: '0.75rem', fontWeight: 700 }}>Verdict</label>
              <select
                id="fr-verdict"
                className="vd-select"
                value={verdict}
                onChange={(e) => setVerdict(e.target.value as FireVerdict | WaterVerdict)}
              >
                {reportKind === 'FIRE' ? (
                  <>
                    <option value="FIRE">FIRE</option>
                    <option value="NO_FIRE">NO_FIRE</option>
                    <option value="CANNOT_REACH">CANNOT_REACH</option>
                  </>
                ) : (
                  <>
                    <option value="OK">OK</option>
                    <option value="LOW">LOW</option>
                    <option value="DRY">DRY</option>
                  </>
                )}
              </select>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <input
              aria-label="Field report note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={500}
              placeholder="Optional note (no water coordinates)..."
              style={{ flex: 1, minWidth: '220px' }}
            />
            <button type="submit" disabled={submitting || !targetId} className="btn-primary">
              {submitting ? 'Submitting...' : 'Submit Report'}
            </button>
          </div>

          {submitError && (
            <div role="alert" style={{ padding: '8px 12px', borderRadius: 'var(--radius-sm)', background: 'var(--rose-glow)', border: '1px solid var(--rose-danger)', fontSize: '0.82rem' }}>
              {submitError}
            </div>
          )}
          {recentLinkedEventId && (
            <div
              role="status"
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--emerald-primary)',
                background: 'var(--emerald-tint)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                fontSize: '0.82rem',
              }}
            >
              <span>
                Report filed · Linked to event{' '}
                <strong className="vd-mono">{recentLinkedEventId}</strong>
              </span>
              {onOpenEventInInbox && (
                <button
                  type="button"
                  className="vd-btn vd-btn-secondary"
                  style={{ height: '28px', padding: '0 10px', fontSize: '0.76rem' }}
                  onClick={() => onOpenEventInInbox(recentLinkedEventId)}
                >
                  Open in Inbox
                </button>
              )}
            </div>
          )}
        </form>
      )}

          {/* Field Reports Table */}
      <section className="vd-surface" style={{ padding: '16px' }}>
        {loading ? (
          <SkeletonTable rows={5} cols={7} label="Loading field reports" />
        ) : error ? (
          <div role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', padding: '12px' }}>
            <span>{error}</span>
            <button type="button" onClick={() => setRefreshNonce((n) => n + 1)} className="vd-btn vd-btn-secondary">
              <RefreshCw size={16} strokeWidth={1.75} aria-hidden="true" />
              <span>Retry</span>
            </button>
          </div>
        ) : displayedReports.length === 0 ? (
          <div style={{ padding: '16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
            <p style={{ fontSize: '0.86rem', color: 'var(--text-muted)', margin: 0 }}>
              No field reports filed yet{filterAlertId ? ` for ${filterAlertId}` : ''}.
            </p>
            {filterAlertId && onClearFilterAlert && (
              <button type="button" onClick={onClearFilterAlert} className="vd-btn vd-btn-secondary">
                Show all reports
              </button>
            )}
          </div>
        ) : (
          <div className="table-wrapper">
            <table className="vd-table">
              <thead>
                <tr>
                  <th scope="col">Time</th>
                  <th scope="col">Kind</th>
                  <th scope="col">Target</th>
                  <th scope="col">Verdict</th>
                  <th scope="col">Reserve</th>
                  <th scope="col">Staff</th>
                  <th scope="col">Event</th>
                  <th scope="col">Note</th>
                </tr>
              </thead>
              <tbody>
                {displayedReports.map((r) => (
                  <tr key={r.id} className={recentReportId === r.id ? 'vd-row-new' : undefined}>
                    <td data-label="Time" className="vd-mono" style={{ fontSize: '0.78rem', whiteSpace: 'nowrap' }}>
                      {r.createdAt.slice(0, 19).replace('T', ' ')}
                    </td>
                    <td data-label="Kind" style={{ fontWeight: 600 }}>{r.kind}</td>
                    <td data-label="Target" className="vd-mono">
                      {r.alertId ?? r.cellId ?? r.incidentId ?? '—'}
                    </td>
                    <td data-label="Verdict">
                      <StatusDot
                        label={r.verdict}
                        tone={
                          r.verdict === 'FIRE' || r.verdict === 'DRY'
                            ? 'fire'
                            : r.verdict === 'LOW' || r.verdict === 'CANNOT_REACH'
                              ? 'warning'
                              : 'forest'
                        }
                        mono
                      />
                    </td>
                    <td data-label="Reserve">{r.reserve ?? '—'}</td>
                    <td data-label="Staff" className="vd-mono" style={{ fontSize: '0.78rem' }}>
                      {r.username}
                    </td>
                    <td data-label="Event">
                      {r.eventId ? (
                        onOpenEventInInbox ? (
                          <button
                            type="button"
                            onClick={() => onOpenEventInInbox(r.eventId!)}
                            style={{
                              background: 'none',
                              border: 'none',
                              padding: 0,
                              color: 'var(--emerald-primary)',
                              fontWeight: 600,
                              fontSize: '0.78rem',
                              cursor: 'pointer',
                              textDecoration: 'underline',
                            }}
                          >
                            Linked to event ({r.eventId})
                          </button>
                        ) : (
                          <span className="vd-mono" style={{ fontSize: '0.76rem', color: 'var(--emerald-primary)' }}>
                            Linked to event ({r.eventId})
                          </span>
                        )
                      ) : (
                        <span style={{ color: 'var(--text-muted)', fontSize: '0.76rem' }}>—</span>
                      )}
                    </td>
                    <td data-label="Note" style={{ color: 'var(--text-muted)' }}>{r.note || '—'}</td>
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
