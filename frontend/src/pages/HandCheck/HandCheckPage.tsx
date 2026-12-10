import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { CheckCircle2, MapPin, WifiOff } from 'lucide-react';
import { PageHeader } from '../../components/ui/PageHeader';
import { SkeletonCard } from '../../components/ui/Skeleton';
import { ApiError, NetworkOfflineError } from '../../services/apiClient';
import {
  fetchHandCheckChipBlobUrl,
  fetchHandCheckNext,
  fetchHandCheckProgress,
  postHandCheckLabel,
} from '../../services/eventsService';
import type {
  HandCheckItem,
  HandCheckLabel,
  HandCheckProgress,
} from '../../types/events';

const HandCheckPinMap = lazy(() =>
  import('./HandCheckPinMap').then((m) => ({ default: m.HandCheckPinMap }))
);

const LABEL_BUTTONS: Array<{
  key: string;
  label: HandCheckLabel;
  text: string;
  variant: 'primary' | 'secondary' | 'destructive';
}> = [
  { key: '1', label: 'CLEARING', text: 'Clearing', variant: 'destructive' },
  { key: '2', label: 'BURN', text: 'Burn scar', variant: 'secondary' },
  {
    key: '3',
    label: 'SEASONAL',
    text: 'Seasonal (leaf fall, dry grass)',
    variant: 'secondary',
  },
  { key: '4', label: 'OTHER', text: 'Other', variant: 'secondary' },
  { key: '5', label: 'CANT_TELL', text: "Can't tell", variant: 'secondary' },
];

export const HandCheckPage: React.FC = () => {
  const [item, setItem] = useState<HandCheckItem | null>(null);
  const [progress, setProgress] = useState<HandCheckProgress | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [offlineError, setOfflineError] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [note, setNote] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);

  const [beforeUrl, setBeforeUrl] = useState<string | null>(null);
  const [afterUrl, setAfterUrl] = useState<string | null>(null);
  const [chipsError, setChipsError] = useState<string | null>(null);

  const loadNextAndProgress = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setOfflineError(true);
      setLoading(false);
      return;
    }
    setLoading(true);
    setOfflineError(false);
    setError(null);
    try {
      const [nextItem, prog] = await Promise.all([
        fetchHandCheckNext('CLEARING'),
        fetchHandCheckProgress('CLEARING'),
      ]);
      setItem(nextItem);
      setProgress(prog);
      setNote('');
    } catch (err) {
      if (err instanceof NetworkOfflineError) {
        setOfflineError(true);
      } else {
        setError(
          err instanceof ApiError
            ? err.detail
            : err instanceof Error
            ? err.message
            : 'Unable to load hand-check queue.'
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadNextAndProgress();
  }, [loadNextAndProgress]);

  // Fetch before/after Sentinel-2 chips with Bearer token and clean up blob URLs
  useEffect(() => {
    let cancelled = false;
    let urlA: string | null = null;
    let urlB: string | null = null;
    setBeforeUrl(null);
    setAfterUrl(null);
    setChipsError(null);

    if (!item) return;

    Promise.all([
      fetchHandCheckChipBlobUrl(item.id, 'before'),
      fetchHandCheckChipBlobUrl(item.id, 'after'),
    ])
      .then(([b, a]) => {
        if (cancelled) {
          URL.revokeObjectURL(b);
          URL.revokeObjectURL(a);
          return;
        }
        urlA = b;
        urlB = a;
        setBeforeUrl(b);
        setAfterUrl(a);
      })
      .catch((err) => {
        if (!cancelled) {
          setChipsError(err instanceof Error ? err.message : 'Unable to load chips.');
        }
      });

    return () => {
      cancelled = true;
      if (urlA) URL.revokeObjectURL(urlA);
      if (urlB) URL.revokeObjectURL(urlB);
    };
  }, [item?.id]);

  const handleLabel = useCallback(
    async (label: HandCheckLabel) => {
      if (!item || submitting) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setOfflineError(true);
        return;
      }
      setSubmitting(true);
      setError(null);
      setNotice(null);
      try {
        await postHandCheckLabel(item.id, label, note.trim());
        await loadNextAndProgress();
      } catch (err) {
        if (err instanceof NetworkOfflineError) {
          setOfflineError(true);
        } else if (err instanceof ApiError && err.status === 409) {
          setNotice(err.detail);
          await loadNextAndProgress();
        } else {
          setError(
            err instanceof ApiError
              ? err.detail
              : err instanceof Error
              ? err.message
              : 'Unable to submit label.'
          );
        }
      } finally {
        setSubmitting(false);
      }
    },
    [item, submitting, note, loadNextAndProgress]
  );

  // Keyboard shortcuts 1–5
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const match = LABEL_BUTTONS.find((b) => b.key === e.key);
      if (match && item && !submitting && !offlineError) {
        e.preventDefault();
        void handleLabel(match.label);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [item, submitting, offlineError, handleLabel]);

  const progressText = progress
    ? `Labelled once ${progress.labelled1} / ${progress.items} · twice ${
        progress.labelled2
      } · mine ${progress.mine} · agreement ${
        progress.agreement != null ? `${Math.round(progress.agreement * 100)}%` : '—'
      }`
    : 'Loading progress…';

  return (
    <div className="vd-page" style={{ maxWidth: '960px' }}>
      <PageHeader
        title="Hand Check (Clearing)"
        subtitle={progressText}
      />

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
          <span>Hand check needs a connection</span>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="vd-surface"
          style={{
            padding: '10px 14px',
            borderColor: 'var(--amber-warning)',
            background: 'var(--amber-tint)',
            color: 'var(--amber-warning)',
            fontSize: '0.84rem',
            fontWeight: 600,
          }}
        >
          {notice}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="vd-surface"
          style={{
            padding: '10px 14px',
            borderColor: 'var(--rose-danger)',
            background: 'var(--rose-tint)',
            color: 'var(--rose-danger)',
            fontSize: '0.84rem',
            fontWeight: 600,
          }}
        >
          {error}
        </div>
      )}

      {loading ? (
        <SkeletonCard lines={6} minHeight={260} />
      ) : !item && !offlineError ? (
        <div
          className="vd-surface"
          style={{
            padding: '28px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            color: 'var(--emerald-primary)',
            fontWeight: 600,
            fontSize: '1rem',
          }}
        >
          <CheckCircle2 size={20} strokeWidth={1.75} aria-hidden="true" />
          <span>All done — thank you</span>
        </div>
      ) : item ? (
        <div className="vd-surface" style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Before & After Chips */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
              gap: '14px',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-main)' }}>
                Before ({item.beforeDate})
              </div>
              {beforeUrl ? (
                <img
                  src={beforeUrl}
                  alt={`Before chip ${item.beforeDate}`}
                  style={{
                    width: '100%',
                    aspectRatio: '1 / 1',
                    objectFit: 'contain',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-glass)',
                    background: 'var(--bg-subtle)',
                  }}
                />
              ) : (
                <SkeletonCard lines={3} minHeight={200} />
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-main)' }}>
                After ({item.afterDate})
              </div>
              {afterUrl ? (
                <img
                  src={afterUrl}
                  alt={`After chip ${item.afterDate}`}
                  style={{
                    width: '100%',
                    aspectRatio: '1 / 1',
                    objectFit: 'contain',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-glass)',
                    background: 'var(--bg-subtle)',
                  }}
                />
              ) : (
                <SkeletonCard lines={3} minHeight={200} />
              )}
            </div>
          </div>

          {chipsError && (
            <div style={{ fontSize: '0.8rem', color: 'var(--rose-danger)' }}>{chipsError}</div>
          )}

          <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)', fontWeight: 500 }}>
            The yellow ring marks the alert. Judge only what changed inside it.
          </p>

          {/* Metadata + Small Map Pin */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: '14px',
              alignItems: 'center',
              padding: '12px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-glass)',
              background: 'var(--bg-card)',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.84rem' }}>
              <div>
                <strong>Reserve:</strong> {item.reserve}
              </div>
              <div>
                <strong>Alert date:</strong>{' '}
                <span className="vd-mono">{item.alertDate}</span>
              </div>
              <div>
                <strong>Area:</strong>{' '}
                <span className="vd-mono">{item.areaHa} ha</span>
              </div>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', color: 'var(--text-muted)' }}>
                <MapPin size={14} strokeWidth={1.75} aria-hidden="true" />
                <span className="vd-mono">
                  {item.lat.toFixed(3)}, {item.lng.toFixed(3)}
                </span>
              </div>
            </div>

            <Suspense fallback={<SkeletonCard lines={2} minHeight={160} />}>
              <HandCheckPinMap lat={item.lat} lng={item.lng} />
            </Suspense>
          </div>

          {/* Optional Note */}
          <input
            type="text"
            aria-label="Hand check note"
            placeholder="Optional note (max 300 chars)"
            value={note}
            maxLength={300}
            onChange={(e) => setNote(e.target.value)}
            className="vd-input"
            style={{ width: '100%', height: '38px' }}
          />

          {/* Five Big Label Buttons (Keyboard 1–5) */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
              gap: '10px',
            }}
          >
            {LABEL_BUTTONS.map((btn) => (
              <button
                key={btn.label}
                type="button"
                disabled={submitting || offlineError}
                onClick={() => void handleLabel(btn.label)}
                className={
                  btn.variant === 'destructive'
                    ? 'vd-btn vd-btn-destructive'
                    : 'vd-btn vd-btn-secondary'
                }
                style={{
                  minHeight: '48px',
                  justifyContent: 'space-between',
                  padding: '0 12px',
                  fontSize: '0.84rem',
                  fontWeight: 600,
                }}
              >
                <span style={{ textAlign: 'left' }}>{btn.text}</span>
                <kbd
                  className="vd-mono"
                  style={{
                    fontSize: '0.72rem',
                    padding: '1px 5px',
                    borderRadius: '4px',
                    border: '1px solid currentColor',
                    opacity: 0.75,
                  }}
                >
                  {btn.key}
                </kbd>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
};
