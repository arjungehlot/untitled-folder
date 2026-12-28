import { useEffect, useRef, useState } from 'react';

export const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Counts to a value when it first appears, and from the old value to the new one when it changes. */
export function CountUp({ to, format, ms = 900 }: { to: number; format: (n: number) => string; ms?: number }) {
  const [n, setN] = useState(() => (still() ? to : 0)); const from = useRef(0);
  useEffect(() => { if (still()) { setN(to); return; } let id = 0; const t0 = performance.now(); const a = from.current; const step = (t: number) => { const p = Math.min(1, Math.max(0, (t - t0) / ms)); const v = a + (to - a) * (1 - (1 - p) ** 3); from.current = v; setN(p === 1 ? to : v); if (p < 1) id = requestAnimationFrame(step); }; id = requestAnimationFrame(step); return () => cancelAnimationFrame(id); }, [to, ms]);
  return <><span aria-hidden="true">{format(n)}</span><span className="sr-only">{format(to)}</span></>;
}
