import { useEffect, useState } from 'react';

export function useAnimatedCounter(targetValue, durationMs = 700, enabled = true) {
  const [displayValue, setDisplayValue] = useState(targetValue);

  useEffect(() => {
    const numericTarget = Number(targetValue) || 0;
    const prefersReduced =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ||
        document.documentElement.getAttribute('data-reduced-motion') === 'true');

    if (!enabled || prefersReduced || numericTarget <= 0) {
      setDisplayValue(numericTarget);
      return undefined;
    }

    let frameId;
    const start = performance.now();

    const step = (now) => {
      const progress = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayValue(Math.round(numericTarget * eased));
      if (progress < 1) {
        frameId = requestAnimationFrame(step);
      }
    };

    frameId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frameId);
  }, [targetValue, durationMs, enabled]);

  return displayValue;
}
