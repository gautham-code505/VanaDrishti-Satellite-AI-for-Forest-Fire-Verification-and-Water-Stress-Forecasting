import { useEffect, useState } from 'react';

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return reduced;
}

export function useCountUp(
  target: number | null | undefined,
  enabled = true,
  durationMs = 600
): number {
  const reducedMotion = usePrefersReducedMotion();
  const safeTarget = typeof target === 'number' && Number.isFinite(target) ? target : 0;
  const [display, setDisplay] = useState<number>(() =>
    reducedMotion || !enabled ? safeTarget : 0
  );

  useEffect(() => {
    if (!enabled) {
      setDisplay(0);
      return;
    }
    if (reducedMotion || safeTarget === 0) {
      setDisplay(safeTarget);
      return;
    }

    let rafId = 0;
    const start = performance.now();

    const step = (now: number) => {
      const elapsed = now - start;
      const t = Math.min(1, elapsed / durationMs);
      // Ease-out cubic
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(safeTarget * eased);
      if (t < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        setDisplay(safeTarget);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [safeTarget, enabled, durationMs, reducedMotion]);

  return display;
}
