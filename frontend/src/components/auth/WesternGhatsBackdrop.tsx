import React, { useEffect, useRef } from 'react';
import { usePrefersReducedMotion } from '../../hooks/useMotion';

interface WesternGhatsBackdropProps {
  theme: 'light' | 'dark';
}

const STARS: Array<{ cx: number; cy: number; r: number; o: number }> = [
  { cx: 140, cy: 70, r: 1.2, o: 0.45 },
  { cx: 290, cy: 130, r: 1, o: 0.35 },
  { cx: 430, cy: 52, r: 1.4, o: 0.5 },
  { cx: 610, cy: 110, r: 1, o: 0.3 },
  { cx: 790, cy: 62, r: 1.2, o: 0.42 },
  { cx: 970, cy: 140, r: 1.1, o: 0.38 },
  { cx: 1140, cy: 84, r: 1.4, o: 0.52 },
  { cx: 1310, cy: 55, r: 1, o: 0.32 },
  { cx: 1460, cy: 125, r: 1.2, o: 0.4 },
  { cx: 520, cy: 180, r: 0.9, o: 0.28 },
  { cx: 1220, cy: 195, r: 1, o: 0.3 },
];

export const WesternGhatsBackdrop: React.FC<WesternGhatsBackdropProps> = ({ theme }) => {
  const reducedMotion = usePrefersReducedMotion();
  const l1Ref = useRef<HTMLDivElement | null>(null);
  const l2Ref = useRef<HTMLDivElement | null>(null);
  const l3Ref = useRef<HTMLDivElement | null>(null);
  const l4Ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (reducedMotion || typeof window === 'undefined') return;
    if (window.innerWidth < 960) return;

    let raf = 0;
    let targetX = 0;
    let targetY = 0;

    const applyParallax = () => {
      raf = 0;
      const layers: Array<[HTMLDivElement | null, number]> = [
        [l1Ref.current, 0.25],
        [l2Ref.current, 0.5],
        [l3Ref.current, 0.75],
        [l4Ref.current, 1.0],
      ];
      for (const [el, factor] of layers) {
        if (!el) continue;
        const dx = (targetX * 8 * factor).toFixed(2);
        const dy = (targetY * 3 * factor).toFixed(2);
        el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
      }
    };

    const onMove = (e: MouseEvent) => {
      if (window.innerWidth < 960) return;
      targetX = (e.clientX / window.innerWidth - 0.5) * 2;
      targetY = (e.clientY / window.innerHeight - 0.5) * 2;
      if (!raf) raf = requestAnimationFrame(applyParallax);
    };

    window.addEventListener('mousemove', onMove, { passive: true });
    return () => {
      window.removeEventListener('mousemove', onMove);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [reducedMotion]);

  const isDark = theme === 'dark';
  const skyBg = isDark ? '#0E1712' : '#F4EFE6';
  const contourColor = isDark ? '#A8D5BA' : '#1F4D3A';
  const contourOpacity = isDark ? 0.05 : 0.06;

  const ridgeColors = isDark
    ? ['#13231A', '#172C21', '#1B3829', '#1F4D3A']
    : ['#D3DCD1', '#A6BEB0', '#58826B', '#1F4D3A'];

  const mistColor = isDark ? '#1A2D22' : '#FAF6EE';
  const mistOpacity = isDark ? 0.2 : 0.34;

  return (
    <div
      className="vd-ghats-backdrop"
      aria-hidden="true"
      style={{ background: skyBg }}
    >
      {/* Topographic contours across sky + night stars */}
      <svg
        width="100%"
        height="100%"
        viewBox="0 0 1600 900"
        preserveAspectRatio="xMidYMid slice"
        style={{ position: 'absolute', inset: 0 }}
      >
        {isDark &&
          STARS.map((s, idx) => (
            <circle key={idx} cx={s.cx} cy={s.cy} r={s.r} fill="#E6EFE9" opacity={s.o} />
          ))}

        <g fill="none" stroke={contourColor} strokeWidth="1.2" opacity={contourOpacity}>
          <path d="M-60 120 Q260 40 580 140 T1240 100 T1680 150" />
          <path d="M-60 190 Q290 110 610 210 T1260 165 T1680 220" />
          <path d="M-60 270 Q240 205 560 285 T1200 245 T1680 295" />
          <path d="M-60 355 Q310 290 650 365 T1280 330 T1680 375" />
          <path d="M-60 445 Q270 390 600 455 T1220 420 T1680 460" />
          <ellipse cx="340" cy="180" rx="180" ry="52" />
          <ellipse cx="340" cy="180" rx="115" ry="30" />
          <ellipse cx="1180" cy="240" rx="220" ry="60" />
          <ellipse cx="1180" cy="240" rx="135" ry="34" />
        </g>
      </svg>

      {/* Bottom 45%: 4 Layered Western Ghats Ridgelines + Mist Bands */}
      <div className="vd-ghats-ridges">
        {/* Layer 1: Furthest pale sage */}
        <div
          ref={l1Ref}
          className="vd-ghats-parallax"
          style={{ position: 'absolute', inset: 0 }}
        >
          <svg
            className="vd-ridge-layer-1"
            viewBox="0 0 1800 420"
            preserveAspectRatio="none"
            style={{ width: '108%', height: '100%', display: 'block' }}
          >
            <path
              d="M0 155 Q190 95 360 140 T720 115 T1080 150 T1440 105 T1800 145 L1800 420 L0 420 Z"
              fill={ridgeColors[0]}
            />
          </svg>
        </div>

        {/* Mist band 1 */}
        <svg
          viewBox="0 0 1600 420"
          preserveAspectRatio="none"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
        >
          <path
            d="M0 190 Q420 165 820 195 T1600 180 L1600 250 L0 250 Z"
            fill={mistColor}
            opacity={mistOpacity}
          />
        </svg>

        {/* Layer 2 */}
        <div
          ref={l2Ref}
          className="vd-ghats-parallax"
          style={{ position: 'absolute', inset: 0 }}
        >
          <svg
            className="vd-ridge-layer-2"
            viewBox="0 0 1800 420"
            preserveAspectRatio="none"
            style={{ width: '108%', height: '100%', display: 'block' }}
          >
            <path
              d="M0 210 Q210 150 420 205 T860 175 T1260 220 T1600 170 T1800 205 L1800 420 L0 420 Z"
              fill={ridgeColors[1]}
            />
          </svg>
        </div>

        {/* Mist band 2 */}
        <svg
          viewBox="0 0 1600 420"
          preserveAspectRatio="none"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
        >
          <path
            d="M0 255 Q360 235 760 265 T1600 245 L1600 315 L0 315 Z"
            fill={mistColor}
            opacity={mistOpacity * 0.85}
          />
        </svg>

        {/* Layer 3 */}
        <div
          ref={l3Ref}
          className="vd-ghats-parallax"
          style={{ position: 'absolute', inset: 0 }}
        >
          <svg
            className="vd-ridge-layer-3"
            viewBox="0 0 1800 420"
            preserveAspectRatio="none"
            style={{ width: '108%', height: '100%', display: 'block' }}
          >
            <path
              d="M0 270 Q240 215 470 265 T940 240 T1380 280 T1800 245 L1800 420 L0 420 Z"
              fill={ridgeColors[2]}
            />
          </svg>
        </div>

        {/* Layer 4: Nearest deep forest (#1F4D3A) */}
        <div
          ref={l4Ref}
          className="vd-ghats-parallax"
          style={{ position: 'absolute', inset: 0 }}
        >
          <svg
            className="vd-ridge-layer-4"
            viewBox="0 0 1800 420"
            preserveAspectRatio="none"
            style={{ width: '108%', height: '100%', display: 'block' }}
          >
            <path
              d="M0 325 Q220 280 460 320 T980 300 T1460 335 T1800 305 L1800 420 L0 420 Z"
              fill={ridgeColors[3]}
            />
          </svg>
        </div>
      </div>
    </div>
  );
};
