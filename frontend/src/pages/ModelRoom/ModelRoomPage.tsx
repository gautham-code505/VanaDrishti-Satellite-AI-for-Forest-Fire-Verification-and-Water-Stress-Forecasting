import React, { useEffect, useRef, useState } from 'react';
import { PageHeader } from '../../components/ui/PageHeader';
import { AgreementCard } from '../../components/field/AgreementCard';
import { useCountUp, usePrefersReducedMotion } from '../../hooks/useMotion';

interface AnimatedBarRowProps {
  label: string;
  value: number;
  maxValue?: number;
  formattedValue: string;
  baselineText: string;
  color: string;
  visible: boolean;
  index: number;
}

const AnimatedBarRow: React.FC<AnimatedBarRowProps> = ({
  label,
  value,
  maxValue = 1,
  formattedValue,
  baselineText,
  color,
  visible,
  index,
}) => {
  const ratio = Math.max(0, Math.min(1, value / maxValue));

  return (
    <div
      style={{
        padding: '10px 12px',
        borderRadius: 'var(--radius-sm)',
        border: '1px solid var(--border-glass)',
        background: 'var(--bg-card)',
        opacity: visible ? 1 : 0,
        transform: visible ? 'translateY(0)' : 'translateY(8px)',
        transition: `opacity 240ms ease-out ${index * 60}ms, transform 240ms ease-out ${index * 60}ms`,
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '8px', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-main)' }}>
          {label}
        </span>
        <span className="vd-mono" style={{ fontSize: '0.86rem', fontWeight: 700, color, fontVariantNumeric: 'tabular-nums' }}>
          {formattedValue}
        </span>
      </div>
      <div
        style={{
          height: '6px',
          borderRadius: '3px',
          background: 'var(--bg-subtle)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            height: '100%',
            width: `${ratio * 100}%`,
            background: color,
            transformOrigin: 'left',
            transform: visible ? 'scaleX(1)' : 'scaleX(0)',
            transition: `transform 600ms cubic-bezier(0.22, 1, 0.36, 1) ${index * 60}ms`,
          }}
        />
      </div>
      <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>{baselineText}</div>
    </div>
  );
};

export const ModelRoomPage: React.FC = () => {
  const reducedMotion = usePrefersReducedMotion();
  const fireSectionRef = useRef<HTMLElement | null>(null);
  const waterSectionRef = useRef<HTMLElement | null>(null);

  const [fireVisible, setFireVisible] = useState<boolean>(reducedMotion);
  const [waterVisible, setWaterVisible] = useState<boolean>(reducedMotion);

  useEffect(() => {
    if (reducedMotion || typeof IntersectionObserver === 'undefined') {
      setFireVisible(true);
      setWaterVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          if (entry.target === fireSectionRef.current) setFireVisible(true);
          if (entry.target === waterSectionRef.current) setWaterVisible(true);
        }
      },
      { threshold: 0.15 }
    );

    if (fireSectionRef.current) observer.observe(fireSectionRef.current);
    if (waterSectionRef.current) observer.observe(waterSectionRef.current);

    return () => observer.disconnect();
  }, [reducedMotion]);

  const fireRoc = useCountUp(0.676, fireVisible, 600);
  const firePr = useCountUp(0.948, fireVisible, 600);
  const fireCoverage = useCountUp(90.9, fireVisible, 600);

  const waterCIndex = useCountUp(0.743, waterVisible, 600);
  const waterMae = useCountUp(30.2, waterVisible, 600);
  const waterP10 = useCountUp(0.543, waterVisible, 600);

  return (
    <div className="vd-page">
      <PageHeader
        title="Model Room"
        subtitle="Leave-one-reserve-out fire verifier and leave-one-year-out water dry-up survival benchmarks (bootstrap n = 1,000)."
      />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '24px' }}>
        {/* Fire Verifier Benchmarks */}
        <section
          ref={fireSectionRef}
          className="vd-surface"
          style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span aria-hidden="true" style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'var(--fire-dot)' }} />
            <h3 style={{ fontSize: '1rem', fontWeight: 700, margin: 0 }}>
              Fire Verifier (LightGBM + Venn-Abers + Mondrian Conformal)
            </h3>
          </div>

          <div style={{ padding: '14px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-glass)', background: 'var(--bg-card)' }}>
            <div className="vd-small-caps">ROC-AUC (Leave-One-Reserve-Out)</div>
            <div style={{ fontSize: '1.75rem', fontWeight: 700, fontVariantNumeric: 'tabular-nums', marginTop: '4px' }}>
              {fireRoc.toFixed(3)}{' '}
              <span className="vd-mono" style={{ fontSize: '0.85rem', fontWeight: 500, color: 'var(--text-muted)' }}>
                [0.618, 0.746]
              </span>
            </div>
            <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '4px' }}>
              vs. Rule engine <strong>0.511</strong> · FIRMS confidence <strong>0.525</strong>
            </div>
          </div>

          <AnimatedBarRow
            index={0}
            visible={fireVisible}
            label="VanaDrishti Fire Verifier ROC-AUC"
            value={0.676}
            formattedValue={fireRoc.toFixed(3)}
            baselineText="Rule engine baseline: 0.511 · FIRMS confidence: 0.525"
            color="var(--fire-dot)"
          />
          <AnimatedBarRow
            index={1}
            visible={fireVisible}
            label="PR-AUC (Held-Out Reserves)"
            value={0.948}
            formattedValue={firePr.toFixed(3)}
            baselineText="Base rate: 0.918"
            color="var(--emerald-primary)"
          />
          <AnimatedBarRow
            index={2}
            visible={fireVisible}
            label="90% Conformal Coverage"
            value={90.9}
            maxValue={100}
            formattedValue={`${fireCoverage.toFixed(1)}%`}
            baselineText="Target coverage: 90.0% across 2,436 eval alerts"
            color="var(--emerald-primary)"
          />
        </section>

        {/* Water Forecast Benchmarks */}
        <section
          ref={waterSectionRef}
          className="vd-surface"
          style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span aria-hidden="true" style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'var(--water-dot)' }} />
            <h3 style={{ fontSize: '1rem', fontWeight: 700, margin: 0 }}>
              Water Dry-Up Forecast (Survival + Split Conformal)
            </h3>
          </div>

          <div style={{ padding: '14px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-glass)', background: 'var(--bg-card)' }}>
            <div className="vd-small-caps">Concordance (C-Index)</div>
            <div style={{ fontSize: '1.75rem', fontWeight: 700, fontVariantNumeric: 'tabular-nums', marginTop: '4px' }}>
              {waterCIndex.toFixed(3)}{' '}
              <span className="vd-mono" style={{ fontSize: '0.85rem', fontWeight: 500, color: 'var(--text-muted)' }}>
                [0.719, 0.768]
              </span>
            </div>
            <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '4px' }}>
              vs. Climatology baseline <strong>0.708</strong>
            </div>
          </div>

          <AnimatedBarRow
            index={0}
            visible={waterVisible}
            label="Survival Forecast Concordance (C-Index)"
            value={0.743}
            formattedValue={waterCIndex.toFixed(3)}
            baselineText="Climatology baseline: 0.708"
            color="var(--water-dot)"
          />
          <AnimatedBarRow
            index={1}
            visible={waterVisible}
            label="MAE (Days to Dry)"
            value={30.2}
            maxValue={45}
            formattedValue={`${waterMae.toFixed(1)} days`}
            baselineText="Climatology: 32.1 days — Gain not significant (CI crosses 0)"
            color="var(--amber-warning)"
          />
          <AnimatedBarRow
            index={2}
            visible={waterVisible}
            label="Precision @ 10"
            value={0.543}
            formattedValue={waterP10.toFixed(3)}
            baselineText="Climatology baseline: 0.414 (significant ranking gain)"
            color="var(--emerald-primary)"
          />
        </section>
      </div>

      <AgreementCard />
    </div>
  );
};
