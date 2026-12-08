import React from 'react';
import { BarChart3, Droplets, Flame, Info } from 'lucide-react';
import { AgreementCard } from '../../components/field/AgreementCard';

export const ModelRoomPage: React.FC = () => {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div className="glass-panel" style={{ padding: '20px', display: 'flex', alignItems: 'center', gap: '12px' }}>
        <BarChart3 size={26} color="var(--emerald-primary)" />
        <div>
          <h2 style={{ fontSize: '1.25rem', fontWeight: 800, margin: 0 }}>
            Model Room — Spatial &amp; Temporal Evaluation
          </h2>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: '2px 0 0' }}>
            Leave-one-reserve-out (fire) and leave-one-year-out (water) bootstrap benchmarks (n = 1,000)
          </p>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '20px' }}>
        {/* Fire Verifier Benchmarks */}
        <section className="glass-panel" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px', borderTop: '4px solid var(--rose-danger)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Flame size={20} color="var(--rose-danger)" />
            <h3 style={{ fontSize: '1.05rem', fontWeight: 800, margin: 0 }}>
              Fire Verifier (LightGBM + Venn-Abers + Mondrian Conformal)
            </h3>
          </div>

          <div style={{ display: 'grid', gap: '10px' }}>
            <div style={{ padding: '12px', borderRadius: 'var(--radius-sm)', background: 'var(--bg-subtle)' }}>
              <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-muted)' }}>ROC-AUC (LEAVE-ONE-RESERVE-OUT)</div>
              <div style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--rose-danger)', fontFamily: 'var(--font-mono)' }}>
                0.676 <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-muted)' }}>[0.618, 0.746]</span>
              </div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                vs. Rule engine <strong>0.511</strong> · FIRMS confidence <strong>0.525</strong>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', fontSize: '0.82rem' }}>
              <div style={{ padding: '10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-glass)' }}>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)', fontWeight: 700 }}>PR-AUC</div>
                <strong style={{ fontFamily: 'var(--font-mono)', fontSize: '1.05rem' }}>0.948</strong>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Base rate 0.918</div>
              </div>
              <div style={{ padding: '10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-glass)' }}>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)', fontWeight: 700 }}>90% CONFORMAL COVERAGE</div>
                <strong style={{ fontFamily: 'var(--font-mono)', fontSize: '1.05rem', color: 'var(--emerald-primary)' }}>90.9%</strong>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>2,436 eval alerts</div>
              </div>
            </div>
          </div>
        </section>

        {/* Water Forecast Benchmarks */}
        <section className="glass-panel" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px', borderTop: '4px solid var(--cyan-ai)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Droplets size={20} color="var(--cyan-ai)" />
            <h3 style={{ fontSize: '1.05rem', fontWeight: 800, margin: 0 }}>
              Water Dry-Up Forecast (Survival + Split Conformal)
            </h3>
          </div>

          <div style={{ display: 'grid', gap: '10px' }}>
            <div style={{ padding: '12px', borderRadius: 'var(--radius-sm)', background: 'var(--bg-subtle)' }}>
              <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-muted)' }}>CONCORDANCE (C-INDEX)</div>
              <div style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--cyan-ai)', fontFamily: 'var(--font-mono)' }}>
                0.743 <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-muted)' }}>[0.719, 0.768]</span>
              </div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                vs. Climatology baseline <strong>0.708</strong>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', fontSize: '0.82rem' }}>
              <div style={{ padding: '10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-glass)' }}>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)', fontWeight: 700 }}>MAE (DAYS TO DRY)</div>
                <strong style={{ fontFamily: 'var(--font-mono)', fontSize: '1.05rem' }}>30.2 vs 32.1 days</strong>
                <div style={{ fontSize: '0.72rem', color: 'var(--amber-warning)', display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px' }}>
                  <Info size={12} aria-hidden="true" /> Gain not significant (CI crosses 0)
                </div>
              </div>
              <div style={{ padding: '10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-glass)' }}>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)', fontWeight: 700 }}>PRECISION @ 10</div>
                <strong style={{ fontFamily: 'var(--font-mono)', fontSize: '1.05rem', color: 'var(--emerald-primary)' }}>
                  0.543 vs 0.414
                </strong>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Significant ranking gain</div>
              </div>
            </div>
          </div>
        </section>
      </div>

      <AgreementCard />
    </div>
  );
};
