import React from 'react';
import { PageHeader } from '../../components/ui/PageHeader';
import { AgreementCard } from '../../components/field/AgreementCard';

export const ModelRoomPage: React.FC = () => {
  return (
    <div className="vd-page">
      <PageHeader
        title="Model Room"
        subtitle="Leave-one-reserve-out fire verifier and leave-one-year-out water dry-up survival benchmarks (bootstrap n = 1,000)."
      />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '24px' }}>
        {/* Fire Verifier Benchmarks */}
        <section className="vd-surface" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span aria-hidden="true" style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'var(--fire-dot)' }} />
            <h3 style={{ fontSize: '1rem', fontWeight: 700, margin: 0 }}>
              Fire Verifier (LightGBM + Venn-Abers + Mondrian Conformal)
            </h3>
          </div>

          <div style={{ display: 'grid', gap: '12px' }}>
            <div style={{ padding: '14px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-glass)', background: 'var(--bg-card)' }}>
              <div className="vd-small-caps">ROC-AUC (Leave-One-Reserve-Out)</div>
              <div style={{ fontSize: '1.75rem', fontWeight: 700, fontVariantNumeric: 'tabular-nums', marginTop: '4px' }}>
                0.676{' '}
                <span className="vd-mono" style={{ fontSize: '0.85rem', fontWeight: 500, color: 'var(--text-muted)' }}>
                  [0.618, 0.746]
                </span>
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                vs. Rule engine <strong>0.511</strong> · FIRMS confidence <strong>0.525</strong>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', fontSize: '0.84rem' }}>
              <div style={{ padding: '12px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-glass)' }}>
                <div className="vd-small-caps">PR-AUC</div>
                <strong style={{ fontSize: '1.25rem', fontVariantNumeric: 'tabular-nums' }}>0.948</strong>
                <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>Base rate 0.918</div>
              </div>
              <div style={{ padding: '12px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-glass)' }}>
                <div className="vd-small-caps">90% Coverage</div>
                <strong style={{ fontSize: '1.25rem', fontVariantNumeric: 'tabular-nums', color: 'var(--emerald-primary)' }}>
                  90.9%
                </strong>
                <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>2,436 eval alerts</div>
              </div>
            </div>
          </div>
        </section>

        {/* Water Forecast Benchmarks */}
        <section className="vd-surface" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span aria-hidden="true" style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'var(--water-dot)' }} />
            <h3 style={{ fontSize: '1rem', fontWeight: 700, margin: 0 }}>
              Water Dry-Up Forecast (Survival + Split Conformal)
            </h3>
          </div>

          <div style={{ display: 'grid', gap: '12px' }}>
            <div style={{ padding: '14px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-glass)', background: 'var(--bg-card)' }}>
              <div className="vd-small-caps">Concordance (C-Index)</div>
              <div style={{ fontSize: '1.75rem', fontWeight: 700, fontVariantNumeric: 'tabular-nums', marginTop: '4px' }}>
                0.743{' '}
                <span className="vd-mono" style={{ fontSize: '0.85rem', fontWeight: 500, color: 'var(--text-muted)' }}>
                  [0.719, 0.768]
                </span>
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                vs. Climatology baseline <strong>0.708</strong>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', fontSize: '0.84rem' }}>
              <div style={{ padding: '12px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-glass)' }}>
                <div className="vd-small-caps">MAE (Days to Dry)</div>
                <strong style={{ fontSize: '1.1rem', fontVariantNumeric: 'tabular-nums' }}>30.2 vs 32.1 days</strong>
                <div style={{ fontSize: '0.76rem', color: 'var(--amber-warning)', marginTop: '2px' }}>
                  Gain not significant (CI crosses 0)
                </div>
              </div>
              <div style={{ padding: '12px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-glass)' }}>
                <div className="vd-small-caps">Precision @ 10</div>
                <strong style={{ fontSize: '1.1rem', fontVariantNumeric: 'tabular-nums', color: 'var(--emerald-primary)' }}>
                  0.543 vs 0.414
                </strong>
                <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>Significant ranking gain</div>
              </div>
            </div>
          </div>
        </section>
      </div>

      <AgreementCard />
    </div>
  );
};
