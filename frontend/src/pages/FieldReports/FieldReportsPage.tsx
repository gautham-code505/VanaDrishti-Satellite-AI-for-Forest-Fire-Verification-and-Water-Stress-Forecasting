import React, { FormEvent, useEffect, useMemo, useState } from 'react';
import { ClipboardCheck, RefreshCw, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { MlDataState } from '../../hooks/useMlData';
import { createFieldReport, listFieldReports } from '../../services/fieldService';
import { FieldReport, FireVerdict, WaterVerdict } from '../../types/auth';
import { AgreementCard } from '../../components/field/AgreementCard';

interface FieldReportsPageProps {
  mlData: MlDataState;
  filterAlertId?: string | null;
  onClearFilterAlert?: () => void;
}

export const FieldReportsPage: React.FC<FieldReportsPageProps> = ({
  mlData,
  filterAlertId = null,
  onClearFilterAlert,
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
      await createFieldReport(
        reportKind === 'FIRE'
          ? { kind: 'FIRE', alertId: targetId, verdict, note }
          : { kind: 'WATER', cellId: targetId, verdict, note }
      );
      setNote('');
      setRefreshNonce((n) => n + 1);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to file report.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div className="glass-panel" style={{ padding: '20px', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <ClipboardCheck size={24} color="var(--emerald-primary)" />
          <div>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 800, margin: 0 }}>
              {role === 'FIELD_STAFF' ? 'Report Fire / Water' : 'Field Reports'}
            </h2>
            <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: 0 }}>
              Ground-truth verification checks logged by beat staff and range officers
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '6px' }}>
          {(['ALL', 'FIRE', 'WATER'] as const).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={kindFilter === k}
              onClick={() => setKindFilter(k)}
              style={{
                padding: '6px 12px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-glass)',
                background: kindFilter === k ? 'var(--emerald-primary)' : 'var(--bg-surface)',
                color: kindFilter === k ? '#FFFFFF' : 'var(--text-main)',
                fontSize: '0.76rem',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {k}
            </button>
          ))}
        </div>
      </div>

      {filterAlertId && (
        <div className="glass-panel" style={{ padding: '12px 16px', borderColor: 'var(--cyan-ai)', background: 'var(--cyan-glow)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
          <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>
            Filtered to alert <strong style={{ fontFamily: 'var(--font-mono)' }}>{filterAlertId}</strong> (for field verification)
          </span>
          {onClearFilterAlert && (
            <button
              type="button"
              onClick={onClearFilterAlert}
              style={{
                padding: '4px 10px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-glass)',
                background: 'var(--bg-surface)',
                color: 'var(--text-main)',
                fontSize: '0.75rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              <X size={13} /> Clear alert filter
            </button>
          )}
        </div>
      )}

      {showAgreement && (
        <AgreementCard reserve={user?.reserve ?? undefined} refreshTrigger={refreshNonce} />
      )}

      {canReport && (
        <form onSubmit={handleSubmit} className="glass-panel" style={{ padding: '18px', display: 'grid', gap: '12px' }}>
          <h3 style={{ fontSize: '0.98rem', fontWeight: 700, margin: 0 }}>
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
        </form>
      )}

      {/* Field Reports Table */}
      <section className="glass-panel" style={{ padding: '20px' }}>
        {loading ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <progress aria-label="Loading field reports" />
            <span style={{ color: 'var(--text-muted)' }}>Loading field reports...</span>
          </div>
        ) : error ? (
          <div role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
            <span>{error}</span>
            <button type="button" onClick={() => setRefreshNonce((n) => n + 1)} className="btn-primary" style={{ fontSize: '0.78rem' }}>
              <RefreshCw size={13} /> Retry
            </button>
          </div>
        ) : displayedReports.length === 0 ? (
          <p style={{ fontSize: '0.86rem', color: 'var(--text-muted)', margin: 0 }}>
            No field reports filed yet{filterAlertId ? ` for ${filterAlertId}` : ''}.
          </p>
        ) : (
          <div className="table-wrapper">
            <table className="tanker-table">
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-glass)', color: 'var(--text-muted)' }}>
                  <th scope="col" style={{ padding: '8px 10px' }}>Time</th>
                  <th scope="col" style={{ padding: '8px 10px' }}>Kind</th>
                  <th scope="col" style={{ padding: '8px 10px' }}>Target</th>
                  <th scope="col" style={{ padding: '8px 10px' }}>Verdict</th>
                  <th scope="col" style={{ padding: '8px 10px' }}>Reserve</th>
                  <th scope="col" style={{ padding: '8px 10px' }}>Staff</th>
                  <th scope="col" style={{ padding: '8px 10px' }}>Note</th>
                </tr>
              </thead>
              <tbody>
                {displayedReports.map((r) => (
                  <tr key={r.id} style={{ borderBottom: '1px solid var(--border-glass)' }}>
                    <td data-label="Time" style={{ padding: '10px', fontFamily: 'var(--font-mono)', fontSize: '0.75rem' }}>
                      {r.createdAt.slice(0, 19).replace('T', ' ')}
                    </td>
                    <td data-label="Kind" style={{ padding: '10px', fontWeight: 700 }}>{r.kind}</td>
                    <td data-label="Target" style={{ padding: '10px', fontFamily: 'var(--font-mono)' }}>
                      {r.alertId ?? r.cellId ?? r.incidentId ?? '—'}
                    </td>
                    <td data-label="Verdict" style={{ padding: '10px' }}>
                      <span className={r.verdict === 'FIRE' || r.verdict === 'DRY' ? 'badge badge-critical' : r.verdict === 'LOW' ? 'badge badge-warning' : 'badge badge-safe'}>
                        {r.verdict}
                      </span>
                    </td>
                    <td data-label="Reserve" style={{ padding: '10px' }}>{r.reserve ?? '—'}</td>
                    <td data-label="Staff" style={{ padding: '10px', fontFamily: 'var(--font-mono)', fontSize: '0.76rem' }}>
                      {r.username}
                    </td>
                    <td data-label="Note" style={{ padding: '10px', color: 'var(--text-muted)' }}>{r.note || '—'}</td>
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
