import { useRef } from "react";

type Touch = { clientX: number; clientY: number; pointerId: number };

/**
 * Two fingers on a chart: tracks the pointers and reports how far apart they are now against where the
 * pinch began. `start` is whatever the chart wants back with every move (its view when the pinch began).
 */
export function usePinch<T>() {
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const from = useRef<{ dist: number; start: T } | null>(null);
  return useRef({
    /** True when this finger starts a pinch. */
    down(e: Touch, start: (midX: number) => T): boolean {
      pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const [a, b] = [...pts.current.values()];
      if (pts.current.size !== 2 || !a || !b) return false;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (dist < 8) return false;
      from.current = { dist, start: start((a.x + b.x) / 2) };
      return true;
    },
    /** The pinch so far (factor above 1 = fingers apart), or null with one finger down. */
    move(e: Touch): { factor: number; start: T } | null {
      const p = pts.current.get(e.pointerId);
      if (!p) return null;
      p.x = e.clientX; p.y = e.clientY;
      const f = from.current, [a, b] = [...pts.current.values()];
      return f && a && b ? { factor: Math.hypot(a.x - b.x, a.y - b.y) / f.dist, start: f.start } : null;
    },
    up(e: Touch) { pts.current.delete(e.pointerId); if (pts.current.size < 2) from.current = null; },
    clear() { pts.current.clear(); from.current = null; },
  }).current;
}
