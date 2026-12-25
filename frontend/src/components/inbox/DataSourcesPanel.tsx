import React, { useEffect, useState } from 'react';
import { Database, RefreshCw, AlertTriangle } from 'lucide-react';
import type { DataSource } from '../../types/events';
import { fetchDataSources, getLastCachedSources } from '../../services/eventsService';
import { ApiError } from '../../services/apiClient';
import { useFieldI18n } from '../../i18n/useFieldI18n';
import { SkeletonCard } from '../ui/Skeleton';

interface DataSourcesPanelProps {
  refreshKey?: number;
}

function formatSourceTime(
  iso: string | null | undefined,
  neverLabel: string
): string {
  if (!iso) return neverLabel;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export const DataSourcesPanel: React.FC<DataSourcesPanelProps> = ({ refreshKey = 0 }) => {
  const { t } = useFieldI18n();
  const [sources, setSources] = useState<DataSource[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [offlineUpdatedAt, setOfflineUpdatedAt] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchDataSources();
      setSources(data);
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const cached = await getLastCachedSources();
        setOfflineUpdatedAt(cached?.savedAt ?? new Date().toISOString());
      } else {
        setOfflineUpdatedAt(null);
      }
    } catch (err) {
      setOfflineUpdatedAt(null);
      const msg =
        err instanceof ApiError
          ? err.detail
          : err instanceof Error
          ? err.message
          : t('dataSourcesLoadError');
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [refreshKey]);

  const staleCount = sources.filter((s) => s.stale).length;

  return (
    <section
      aria-label={t('dataSourcesTitle')}
      style={{
        background: 'var(--bg-card)',
        border: '1px solid var(--border-glass)',
        borderRadius: 'var(--radius-md)',
        padding: '16px',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap',
          marginBottom: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <Database size={16} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} />
          <h3
            style={{
              margin: 0,
              fontSize: '0.75rem',
              fontWeight: 600,
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
              color: 'var(--text-muted)',
            }}
          >
            {t('dataSourcesTitle')}
          </h3>
          {offlineUpdatedAt && (
            <span style={{ fontSize: '0.72rem', color: 'var(--amber-warning)', fontWeight: 600 }}>
              {t('offlineLastUpdated')}{' '}
              {new Date(offlineUpdatedAt).toLocaleTimeString('en-IN', {
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
              })}
            </span>
          )}
          {staleCount > 0 && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                padding: '2px 8px',
                borderRadius: '4px',
                fontSize: '0.7rem',
                fontWeight: 600,
                background: 'var(--rose-tint)',
                color: 'var(--rose-danger)',
                border: '1px solid var(--rose-danger)',
              }}
            >
              <AlertTriangle size={12} strokeWidth={1.75} />
              {staleCount} {t('sourceStale')}
            </span>
          )}
        </div>

        <button
          type="button"
          className="vd-btn vd-btn-secondary"
          onClick={() => void load()}
          disabled={loading}
          aria-label={t('refreshDataSources')}
          style={{ padding: '0 10px', fontSize: '0.78rem' }}
        >
          <RefreshCw size={14} strokeWidth={1.75} />
          {t('refresh')}
        </button>
      </div>

      {loading ? (
        <SkeletonCard />
      ) : error ? (
        <div
          role="alert"
          style={{
            padding: '10px 12px',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--rose-danger)',
            background: 'var(--rose-tint)',
            color: 'var(--rose-danger)',
            fontSize: '0.82rem',
          }}
        >
          {error}
        </div>
      ) : sources.length === 0 ? (
        <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' }}>
          {t('noDataSources')}
        </p>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
            gap: '10px',
          }}
        >
          {sources.map((src) => (
            <div
              key={src.name}
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                border: src.stale
                  ? '1px solid var(--rose-danger)'
                  : '1px solid var(--border-glass)',
                background: 'var(--bg-surface)',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                }}
              >
                <span
                  style={{
                    fontSize: '0.84rem',
                    fontWeight: 600,
                    color: 'var(--text-main)',
                  }}
                >
                  {src.name}
                </span>
                {src.stale ? (
                  <span
                    style={{
                      padding: '1px 6px',
                      borderRadius: '4px',
                      fontSize: '0.68rem',
                      fontWeight: 600,
                      textTransform: 'uppercase',
                      letterSpacing: '0.04em',
                      background: 'var(--rose-tint)',
                      color: 'var(--rose-danger)',
                    }}
                  >
                    {t('sourceStale')}
                  </span>
                ) : src.lastSuccessAt ? (
                  <span
                    style={{
                      fontSize: '0.72rem',
                      fontWeight: 600,
                      color: 'var(--emerald-primary)',
                    }}
                  >
                    {t('sourceCurrent')}
                  </span>
                ) : (
                  <span
                    style={{
                      fontSize: '0.72rem',
                      fontWeight: 500,
                      color: 'var(--text-muted)',
                    }}
                  >
                    {t('sourceNotRun')}
                  </span>
                )}
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  fontSize: '0.75rem',
                  color: 'var(--text-muted)',
                }}
              >
                <span style={{ fontFamily: 'var(--font-mono)' }}>
                  {src.version || '—'}
                </span>
                <span title={src.lastSuccessAt ?? undefined}>
                  {formatSourceTime(src.lastSuccessAt, t('sourceNever'))}
                </span>
              </div>

              {src.stale && src.lagMinutes != null && (
                <div
                  style={{
                    fontSize: '0.72rem',
                    color: 'var(--rose-danger)',
                    marginTop: '2px',
                  }}
                >
                  {t('sourceLag')}: {src.lagMinutes}m
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
