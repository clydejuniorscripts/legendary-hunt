import type { Vec } from './map';
import type { Telegraph, World } from './types';

export const VISION = 330;
export const CATCH_FRAC = 0.25;

export function len(x: number, y: number): number {
  return Math.hypot(x, y);
}

export function norm(x: number, y: number): Vec {
  const l = Math.hypot(x, y);
  return l > 1e-6 ? { x: x / l, y: y / l } : { x: 0, y: 0 };
}

export function dist(a: Vec, b: Vec): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function clamp(v: number, a: number, b: number): number {
  return v < a ? a : v > b ? b : v;
}

function angDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Is (x, y) inside the telegraph's area, grown by `pad`? */
export function insideTel(t: Telegraph, x: number, y: number, pad = 0): boolean {
  const dx = x - t.x;
  const dy = y - t.y;
  switch (t.shape) {
    case 'line': {
      const c = Math.cos(t.ang);
      const s = Math.sin(t.ang);
      const along = dx * c + dy * s;
      const across = -dx * s + dy * c;
      return along > -40 - pad && along < t.len + pad && Math.abs(across) < t.wid / 2 + pad;
    }
    case 'cone': {
      const d = Math.hypot(dx, dy);
      if (d > t.len + pad) return false;
      if (d < 40 + pad) return true;
      // grow the half-angle by the pad at that distance
      return Math.abs(angDiff(Math.atan2(dy, dx), t.ang)) < t.wid + Math.atan2(pad, d);
    }
    case 'self':
      return false;
    default: {
      const d = Math.hypot(dx, dy);
      return d < t.r1 + pad && d > t.r0 - pad;
    }
  }
}

/** Shortest way out of a telegraph from (x, y). */
export function escapeDir(t: Telegraph, x: number, y: number): Vec {
  const dx = x - t.x;
  const dy = y - t.y;
  if (t.shape === 'line') {
    const c = Math.cos(t.ang);
    const s = Math.sin(t.ang);
    const across = -dx * s + dy * c;
    const sign = across >= 0 ? 1 : -1;
    return { x: -s * sign, y: c * sign };
  }
  if (t.shape === 'cone') {
    // sideways out of the cone, away from its axis
    const side = angDiff(Math.atan2(dy, dx), t.ang) >= 0 ? 1 : -1;
    const a = t.ang + side * (Math.PI / 2);
    return { x: Math.cos(a), y: Math.sin(a) };
  }
  const n = norm(dx, dy);
  if (n.x === 0 && n.y === 0) return { x: 1, y: 0 };
  // inner safe pocket of a ring is closer for units hugging the Legendary
  if (t.r0 > 0 && Math.hypot(dx, dy) < (t.r0 + t.r1) * 0.42) return { x: -n.x, y: -n.y };
  return n;
}

export function catchChance(w: World): number {
  const L = w.boss;
  const frac = L.hp / L.maxHp;
  if (frac > CATCH_FRAC || !L.canEscape) return 0;
  let p = 0.2 + ((CATCH_FRAC - frac) / CATCH_FRAC) * 0.6;
  const statused = (L.para > 0 ? 1 : 0) + (L.poison > 0 ? 1 : 0);
  if (statused === 1) p *= 1.35;
  if (statused === 2) p *= 1.55;
  return clamp(p, 0, 0.95);
}

/** Is the catch window open (weak enough, and no rebirth pending)? */
export function windowOpen(w: World): boolean {
  return w.boss.canEscape && w.boss.hp / w.boss.maxHp <= CATCH_FRAC;
}

/** Legendary within sight of any standing hunter or partner, or revealed. */
export function bossVisible(w: World): boolean {
  const L = w.boss;
  if (L.revealed > 0) return true;
  for (const h of w.hunters) {
    if (!h.trainer.ko && dist(h.trainer, L) < VISION + 60) return true;
    if (!h.partner.ko && dist(h.partner, L) < VISION + 60) return true;
  }
  return false;
}
