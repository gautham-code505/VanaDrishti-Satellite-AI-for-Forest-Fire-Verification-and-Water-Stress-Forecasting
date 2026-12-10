import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, FileText, RefreshCw, ShieldCheck, Upload, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { ApiError } from '../../services/apiClient';
import { fetchModels, promoteModel } from '../../services/eventsService';
import type { ModelComparison, ModelVersion, ModelVersionStatus } from '../../types/events';
import { StatusDot, StatusTone } from '../ui/StatusDot';
import { SkeletonCard, SkeletonTable } from '../ui/Skeleton';

const STATUS_TONE: Record<ModelVersionStatus, StatusTone> = {
  live: 'forest',
  shadow: 'warning',
  retired: 'neutral',
};

function formatDateTime(iso: string | null | undefined): string {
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

function fmtNum(val: number | null | undefined, digits = 3): string {
  return val == null || !Number.isFinite(val) ? '—' : val.toFixed(digits);
}

function fmtPct(val: number | null | undefined): string {
  return val == null || !Number.isFinite(val) ? '—' : `${Math.round(val * 100)}%`;
}

function fmtDelta(val: number | null | undefined): string {
  if (val == null || !Number.isFinite(val)) return '—';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(3)}`;
}

function parsePromoteError(err: unknown): string[] {
  if (err instanceof ApiError) {
    try {
      const parsed = JSON.parse(err.detail) as { message?: string; reasons?: string[] };
      if (Array.isArray(parsed?.reasons) && parsed.reasons.length > 0) {
        return parsed.reasons;
      }
      if (typeof parsed?.message === 'string') {
        return [parsed.message];
      }
    } catch {
      // plain string detail
    }
    return [err.detail];
  }
  return [err instanceof Error ? err.message : 'Promotion failed.'];
}

/** Plain markdown renderer using React elements only (no raw HTML injection). */
const PlainMarkdownCard: React.FC<{ markdown: string }> = ({ markdown }) => {
  const lines = markdown.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trimEnd();
    if (!line.trim()) {
      i += 1;
      continue;
    }

    if (line.startsWith('### ')) {
      blocks.push(
        <h5 key={`h3-${i}`} style={{ margin: '10px 0 4px', fontSize: '0.86rem', fontWeight: 700 }}>
          {line.slice(4)}
        </h5>
      );
      i += 1;
    } else if (line.startsWith('## ')) {
      blocks.push(
        <h4 key={`h2-${i}`} style={{ margin: '12px 0 6px', fontSize: '0.94rem', fontWeight: 700 }}>
          {line.slice(3)}
        </h4>
      );
      i += 1;
    } else if (line.startsWith('# ')) {
      blocks.push(
        <h3
          key={`h1-${i}`}
          style={{
            margin: '0 0 8px',
            fontFamily: 'var(--font-serif)',
            fontSize: '1.08rem',
            fontWeight: 700,
          }}
        >
          {line.slice(2)}
        </h3>
      );
      i += 1;
    } else if (line.startsWith('- ') || line.startsWith('* ')) {
      const items: string[] = [];
      while (i < lines.length && (lines[i].startsWith('- ') || lines[i].startsWith('* '))) {
        items.push(lines[i].slice(2));
        i += 1;
      }
      blocks.push(
        <ul
          key={`ul-${i}`}
          style={{ margin: '4px 0 8px', paddingLeft: '18px', fontSize: '0.82rem', color: 'var(--text-main)' }}
        >
          {items.map((item, idx) => (
            <li key={idx}>{item}</li>
          ))}
        </ul>
      );
    } else if (line.startsWith('|')) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        tableLines.push(lines[i].trim());
        i += 1;
      }
      const rows = tableLines
        .filter((l) => !/^\|[\s\-:|]+\|$/.test(l))
        .map((l) =>
          l
            .split('|')
            .slice(1, -1)
            .map((cell) => cell.trim())
        );
      if (rows.length > 0) {
        const [header, ...body] = rows;
        blocks.push(
          <div key={`tbl-${i}`} className="table-wrapper" style={{ margin: '6px 0' }}>
            <table className="vd-table">
              <thead>
                <tr>
                  {header.map((h, idx) => (
                    <th key={idx} scope="col">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {body.map((r, rIdx) => (
                  <tr key={rIdx}>
                    {r.map((c, cIdx) => (
                      <td key={cIdx} className="vd-mono" style={{ fontSize: '0.78rem' }}>
                        {c}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
    } else {
      blocks.push(
        <p key={`p-${i}`} style={{ margin: '4px 0', fontSize: '0.82rem', color: 'var(--text-muted)', lineHeight: 1.55 }}>
          {line}
        </p>
      );
      i += 1;
    }
  }

  return <div>{blocks}</div>;
};

export const ModelRegistrySection: React.FC = () => {
  const { role } = useAuth();
  const canPromote = role === 'FIELD_DIRECTOR' || role === 'ANALYST';

  const [versions, setVersions] = useState<ModelVersion[]>([]);
  const [comparison, setComparison] = useState<ModelComparison | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedVersion, setSelectedVersion] = useState<string | null>(null);

  // Promote dialog state
  const [promoteTarget, setPromoteTarget] = useState<string | null>(null);
  const [promoteReason, setPromoteReason] = useState<string>('');
  const [promoting, setPromoting] = useState<boolean>(false);
  const [promoteErrors, setPromoteErrors] = useState<string[]>([]);
  const [promoteSuccess, setPromoteSuccess] = useState<string | null>(null);

  const loadModels = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchModels('FIRE');
      setVersions(res.items);
      setComparison(res.comparison);
      setSelectedVersion((prev) => {
        if (prev && res.items.some((v) => v.version === prev)) return prev;
        const live = res.items.find((v) => v.status === 'live');
        return live?.version ?? res.items[0]?.version ?? null;
      });
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.detail
          : err instanceof Error
          ? err.message
          : 'Unable to load model versions.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadModels();
  }, [loadModels]);

  const activeCardModel =
    versions.find((v) => v.version === selectedVersion) ?? versions[0] ?? null;

  const handleOpenPromote = (version: string) => {
    setPromoteTarget(version);
    setPromoteReason('');
    setPromoteErrors([]);
  };

  const handleConfirmPromote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promoteTarget) return;
    const trimmed = promoteReason.trim();
    if (trimmed.length < 10) {
      setPromoteErrors(['Promotion reason must be at least 10 characters.']);
      return;
    }
    setPromoting(true);
    setPromoteErrors([]);
    try {
      await promoteModel(promoteTarget, trimmed);
      setPromoteSuccess(`Promoted ${promoteTarget} to live.`);
      setPromoteTarget(null);
      await loadModels();
    } catch (err) {
      setPromoteErrors(parsePromoteError(err));
    } finally {
      setPromoting(false);
    }
  };

  const labelPct =
    comparison && comparison.minLabels > 0
      ? Math.min(100, Math.round((comparison.n / comparison.minLabels) * 100))
      : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {promoteSuccess && (
        <div
          role="status"
          className="vd-surface"
          style={{
            padding: '10px 14px',
            borderColor: 'var(--emerald-primary)',
            background: 'var(--emerald-tint)',
            color: 'var(--emerald-primary)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            fontSize: '0.84rem',
            fontWeight: 600,
          }}
        >
          <CheckCircle2 size={16} strokeWidth={1.75} aria-hidden="true" />
          <span>{promoteSuccess}</span>
        </div>
      )}

      {/* 1. Model Versions Table */}
      <section className="vd-surface" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <div>
            <h3 style={{ fontSize: '0.96rem', fontWeight: 700, margin: 0 }}>
              Fire Verifier Model Versions
            </h3>
            <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              Live, shadow, and retired FIRE models registered via the learning loop.
            </p>
          </div>
          <button
            type="button"
            className="vd-btn vd-btn-secondary"
            onClick={() => void loadModels()}
            disabled={loading}
          >
            <RefreshCw size={15} strokeWidth={1.75} />
            <span>Refresh</span>
          </button>
        </div>

        {loading ? (
          <SkeletonTable rows={3} cols={6} label="Loading model versions" />
        ) : error ? (
          <div
            role="alert"
            style={{
              padding: '10px 12px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--rose-danger)',
              background: 'var(--rose-tint)',
              color: 'var(--rose-danger)',
              fontSize: '0.84rem',
            }}
          >
            {error}
          </div>
        ) : versions.length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-muted)' }}>
            No model versions registered yet.
          </p>
        ) : (
          <div className="table-wrapper">
            <table className="vd-table">
              <thead>
                <tr>
                  <th scope="col">Version</th>
                  <th scope="col">Status</th>
                  <th scope="col">Created</th>
                  <th scope="col">Promoted</th>
                  <th scope="col">Reason</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {versions.map((v) => {
                  const isSelected = v.version === selectedVersion;
                  const gatePassed = comparison?.gate.passed ?? false;
                  const gateTooltip =
                    comparison && !gatePassed
                      ? comparison.gate.reasons.join(' · ')
                      : 'Gate not passed';

                  return (
                    <tr
                      key={v.version}
                      style={{
                        background: isSelected ? 'var(--emerald-tint)' : undefined,
                      }}
                    >
                      <td data-label="Version" className="vd-mono" style={{ fontWeight: 600 }}>
                        {v.version}
                      </td>
                      <td data-label="Status">
                        <StatusDot label={v.status} tone={STATUS_TONE[v.status]} mono />
                      </td>
                      <td data-label="Created" className="vd-mono" style={{ fontSize: '0.76rem', whiteSpace: 'nowrap' }}>
                        {formatDateTime(v.createdAt)}
                      </td>
                      <td data-label="Promoted" style={{ fontSize: '0.78rem' }}>
                        {v.promotedAt ? (
                          <span>
                            {v.promotedBy ?? '—'} ·{' '}
                            <span className="vd-mono" style={{ color: 'var(--text-muted)' }}>
                              {formatDateTime(v.promotedAt)}
                            </span>
                          </span>
                        ) : (
                          <span style={{ color: 'var(--text-muted)' }}>—</span>
                        )}
                      </td>
                      <td data-label="Reason" style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {v.promoteReason || '—'}
                      </td>
                      <td data-label="Actions">
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="vd-btn vd-btn-secondary"
                            style={{ height: '30px', padding: '0 10px', fontSize: '0.76rem' }}
                            onClick={() => setSelectedVersion(v.version)}
                          >
                            <FileText size={13} strokeWidth={1.75} />
                            <span>Card</span>
                          </button>

                          {v.status === 'shadow' && canPromote && (
                            <button
                              type="button"
                              className="vd-btn vd-btn-primary"
                              style={{ height: '30px', padding: '0 10px', fontSize: '0.76rem' }}
                              disabled={!gatePassed}
                              title={!gatePassed ? gateTooltip : 'Promote shadow model to live'}
                              onClick={() => handleOpenPromote(v.version)}
                            >
                              <Upload size={13} strokeWidth={1.75} />
                              <span>Promote</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 2. Shadow vs Live Comparison Panel */}
      <section className="vd-surface" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <h3 style={{ fontSize: '0.96rem', fontWeight: 700, margin: 0 }}>
            Shadow vs live
          </h3>
          {comparison && (
            <span className="vd-mono" style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
              {comparison.shadowVersion} vs {comparison.liveVersion ?? 'none'}
            </span>
          )}
        </div>

        {loading ? (
          <SkeletonCard lines={4} minHeight={120} />
        ) : !comparison ? (
          <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-muted)' }}>
            No shadow model yet — run retrain
          </p>
        ) : (
          <>
            {/* Label Progress */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', fontSize: '0.82rem' }}>
                <strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {comparison.n} of {comparison.minLabels} field labels
                </strong>
                <span className="vd-mono" style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                  {comparison.nFire} / {comparison.minPerClass} fire · {comparison.nNoFire} /{' '}
                  {comparison.minPerClass} no-fire
                </span>
              </div>
              <div
                style={{
                  height: '8px',
                  borderRadius: '4px',
                  background: 'var(--bg-subtle)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: `${labelPct}%`,
                    background: comparison.gate.passed
                      ? 'var(--emerald-primary)'
                      : 'var(--amber-warning)',
                  }}
                />
              </div>
            </div>

            {/* Metrics Summary Grid */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
                gap: '10px',
              }}
            >
              <div style={{ padding: '10px 12px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-glass)', background: 'var(--bg-card)' }}>
                <div style={{ fontSize: '0.7rem', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
                  Brier (live vs shadow)
                </div>
                <div className="vd-mono" style={{ fontSize: '0.94rem', fontWeight: 700, marginTop: '4px' }}>
                  {fmtNum(comparison.brierLive)} vs {fmtNum(comparison.brierShadow)}
                </div>
              </div>

              <div style={{ padding: '10px 12px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-glass)', background: 'var(--bg-card)' }}>
                <div style={{ fontSize: '0.7rem', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
                  Brier gain (95% CI)
                </div>
                <div className="vd-mono" style={{ fontSize: '0.94rem', fontWeight: 700, marginTop: '4px' }}>
                  {fmtDelta(comparison.brierGain)}{' '}
                  <span style={{ fontSize: '0.76rem', fontWeight: 500, color: 'var(--text-muted)' }}>
                    [{fmtNum(comparison.brierGainLow)}, {fmtNum(comparison.brierGainHigh)}]
                  </span>
                </div>
              </div>

              <div style={{ padding: '10px 12px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-glass)', background: 'var(--bg-card)' }}>
                <div style={{ fontSize: '0.7rem', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
                  Agreement (live vs shadow)
                </div>
                <div className="vd-mono" style={{ fontSize: '0.94rem', fontWeight: 700, marginTop: '4px' }}>
                  {fmtPct(comparison.agreeLive)} vs {fmtPct(comparison.agreeShadow)}
                </div>
              </div>

              <div style={{ padding: '10px 12px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-glass)', background: 'var(--bg-card)' }}>
                <div style={{ fontSize: '0.7rem', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
                  Satellite ROC-AUC change
                </div>
                <div className="vd-mono" style={{ fontSize: '0.94rem', fontWeight: 700, marginTop: '4px' }}>
                  {fmtDelta(comparison.cvAucDelta)}
                </div>
              </div>
            </div>

            {/* Per-range table */}
            {comparison.byRange.length > 0 && (
              <div className="table-wrapper">
                <table className="vd-table">
                  <thead>
                    <tr>
                      <th scope="col">Range</th>
                      <th scope="col" style={{ textAlign: 'right' }}>n</th>
                      <th scope="col" style={{ textAlign: 'right' }}>Agree live</th>
                      <th scope="col" style={{ textAlign: 'right' }}>Agree shadow</th>
                    </tr>
                  </thead>
                  <tbody>
                    {comparison.byRange.map((r) => (
                      <tr key={r.rangeName}>
                        <td data-label="Range">{r.rangeName}</td>
                        <td data-label="n" className="vd-mono" style={{ textAlign: 'right' }}>
                          {r.n}
                        </td>
                        <td data-label="Agree live" className="vd-mono" style={{ textAlign: 'right' }}>
                          {fmtPct(r.agreeLive)}
                        </td>
                        <td data-label="Agree shadow" className="vd-mono" style={{ textAlign: 'right' }}>
                          {fmtPct(r.agreeShadow)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Gate Status */}
            {comparison.gate.passed ? (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--emerald-primary)',
                  background: 'var(--emerald-tint)',
                  color: 'var(--emerald-primary)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  fontSize: '0.84rem',
                  fontWeight: 600,
                }}
              >
                <ShieldCheck size={16} strokeWidth={1.75} />
                <span>Ready to promote</span>
              </div>
            ) : (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--amber-warning)',
                  background: 'var(--amber-tint)',
                  color: 'var(--amber-warning)',
                  fontSize: '0.82rem',
                }}
              >
                <div style={{ fontWeight: 700, marginBottom: '4px' }}>Promotion gate not met</div>
                <ul style={{ margin: 0, paddingLeft: '18px' }}>
                  {comparison.gate.reasons.map((reason, idx) => (
                    <li key={idx}>{reason}</li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </section>

      {/* 3. Model Card */}
      {activeCardModel && (
        <section className="vd-surface" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <h3 style={{ fontSize: '0.96rem', fontWeight: 700, margin: 0 }}>
              Model Card · <span className="vd-mono">{activeCardModel.version}</span>
            </h3>
            <StatusDot label={activeCardModel.status} tone={STATUS_TONE[activeCardModel.status]} mono />
          </div>
          {activeCardModel.card ? (
            <PlainMarkdownCard markdown={activeCardModel.card} />
          ) : (
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              No model card recorded for this version.
            </p>
          )}
        </section>
      )}

      {/* 4. Promote Dialog */}
      {promoteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="promote-dialog-title"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1200,
            background: 'rgba(0, 0, 0, 0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <form
            onSubmit={(e) => void handleConfirmPromote(e)}
            className="vd-surface"
            style={{
              width: '100%',
              maxWidth: '460px',
              padding: '20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <h3 id="promote-dialog-title" style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>
                Promote <span className="vd-mono">{promoteTarget}</span> to live
              </h3>
              <button
                type="button"
                aria-label="Close promote dialog"
                className="vd-btn vd-btn-secondary"
                style={{ height: '30px', padding: '0 8px' }}
                onClick={() => setPromoteTarget(null)}
              >
                <X size={15} strokeWidth={1.75} />
              </button>
            </div>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.82rem', fontWeight: 600 }}>
              <span>Promotion reason (min 10 characters)</span>
              <textarea
                required
                minLength={10}
                maxLength={500}
                rows={3}
                value={promoteReason}
                onChange={(e) => setPromoteReason(e.target.value)}
                placeholder="e.g. Held-out Brier gain +0.04 across 34 verified field checks."
                className="vd-input"
                style={{ width: '100%', padding: '8px 10px', height: 'auto' }}
              />
            </label>

            {promoteErrors.length > 0 && (
              <div
                role="alert"
                style={{
                  padding: '8px 10px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--rose-danger)',
                  background: 'var(--rose-tint)',
                  color: 'var(--rose-danger)',
                  fontSize: '0.8rem',
                }}
              >
                <ul style={{ margin: 0, paddingLeft: '16px' }}>
                  {promoteErrors.map((msg, idx) => (
                    <li key={idx}>{msg}</li>
                  ))}
                </ul>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                className="vd-btn vd-btn-secondary"
                onClick={() => setPromoteTarget(null)}
                disabled={promoting}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="vd-btn vd-btn-primary"
                disabled={promoting || promoteReason.trim().length < 10}
              >
                <Upload size={15} strokeWidth={1.75} />
                <span>{promoting ? 'Promoting…' : 'Confirm promote'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
