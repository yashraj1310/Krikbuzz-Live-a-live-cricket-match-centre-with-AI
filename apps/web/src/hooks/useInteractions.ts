import { useEffect, useRef, useState, type MouseEvent } from 'react';

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const listener = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener('change', listener);
    return () => mq.removeEventListener('change', listener);
  }, []);

  return reduced;
}

/**
 * Zero-re-render cursor spotlight hook using CSS custom properties on the container element.
 * Avoids triggering React tree re-renders on pointer movement.
 */
export function useCursorSpotlight<T extends HTMLElement = HTMLElement>() {
  const reducedMotion = usePrefersReducedMotion();
  const containerRef = useRef<T | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastCoordsRef = useRef<{ x: number; y: number }>({ x: 50, y: 35 });

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const onMouseMove = (event: MouseEvent<T>) => {
    if (reducedMotion) return;
    const el = containerRef.current ?? event.currentTarget;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    lastCoordsRef.current = {
      x: Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100)),
      y: Math.max(0, Math.min(100, ((event.clientY - rect.top) / rect.height) * 100)),
    };

    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      const target = containerRef.current;
      if (!target) return;
      target.style.setProperty('--kb-spot-x', `${lastCoordsRef.current.x.toFixed(1)}%`);
      target.style.setProperty('--kb-spot-y', `${lastCoordsRef.current.y.toFixed(1)}%`);
      target.style.setProperty('--kb-spot-o', '1');
    });
  };

  const onMouseLeave = () => {
    const target = containerRef.current;
    if (target) {
      target.style.setProperty('--kb-spot-o', '0');
    }
  };

  return { containerRef, onMouseMove, onMouseLeave };
}

/**
 * Direct tabular number return to avoid multi-frame React re-render flicker across live score headers.
 */
export function useAnimatedNumber(target: number): number {
  return target;
}
