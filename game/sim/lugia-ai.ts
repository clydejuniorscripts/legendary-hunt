// AI implementations of LegendInput for the flying Legendaries. A human Legendary (keyboard/gamepad or a network
// peer in online 1v4) would be another LegendInput returning the same LegendCommand; the sim gates cooldowns and
// windups either way. FlyerAI holds the shared wander / orbit / flee logic; subclasses pick the moves.

import type { Vec } from './map';
import { rng } from './map';
import { CATCH_FRAC, clamp, dist, norm } from './geom';
import type { Hunter, LegendAttack, LegendCommand, LegendInput, Unit, World } from './types';

export interface FightCtx {
  w: World;
  /** the unit being fought (target's trainer or partner) */
  tu: Unit;
  td: number;
  frac: number;
  near: (rad: number) => number;
  closest: { d: number; u: Unit | null };
  ready: (a: LegendAttack) => boolean;
  r: () => number;
  dt: number;
}

export abstract class FlyerAI implements LegendInput {
  protected wander: Vec | null = null;
  protected target: Hunter | null = null;
  protected retarget = 0;
  protected orbit = 1;
  protected orbitFlip = 0;
  protected fleeGoal: Vec | null = null;
  protected fleeRecalc = 0;
  protected lostT = 0;
  protected r: () => number;
  /** preferred fighting distance */
  protected want = 250;

  constructor(seed: number) {
    this.r = rng(seed ^ 0x51a);
  }

  /** pick an attack (or null) while fighting */
  protected abstract pick(c: FightCtx): { attack: LegendAttack | null; aim: Vec };
  /** pick an attack (or null) while fleeing */
  protected abstract pickFlee(c: FightCtx): { attack: LegendAttack | null; aim: Vec };

  think(w: World, dt: number): LegendCommand {
    const L = w.boss;
    const r = this.r;
    const none: LegendCommand = { move: { x: 0, y: 0 }, attack: null, aim: { x: L.x, y: L.y } };
    if (L.state !== 'free') return none;

    const alive = w.hunters.filter((h) => !h.trainer.ko || !h.partner.ko);
    const units = alive.flatMap((h) => [h.trainer, h.partner].filter((u) => !u.ko));
    const near = (rad: number) => units.filter((u) => dist(u, L) < rad).length;
    const closest = units.reduce<{ d: number; u: Unit | null }>((b, u) => {
      const d = dist(u, L);
      return d < b.d ? { d, u } : b;
    }, { d: Infinity, u: null });
    const ready = (a: LegendAttack) => L.recover <= 0 && (L.cds[a] ?? 99) <= 0;
    const frac = L.hp / L.maxHp;

    // aggro: noticed when someone gets close, or when hit
    if (!L.aggro && (closest.d < 520 || w.time - L.lastHitT < 1)) L.aggro = true;
    if (L.aggro && closest.d > 950) {
      this.lostT += dt;
      if (this.lostT > 6) {
        L.aggro = false;
        this.lostT = 0;
      }
    } else this.lostT = 0;

    // ---- flee once the catch window is open: away from the hunters to the map edge / exit
    if (L.canEscape && frac <= CATCH_FRAC) {
      L.fleeing = true;
      this.fleeRecalc -= dt;
      if (!this.fleeGoal || this.fleeRecalc <= 0) {
        this.fleeRecalc = 3;
        this.fleeGoal = fleeGoal(w, units);
      }
      const mv = norm(this.fleeGoal.x - L.x, this.fleeGoal.y - L.y);
      const c: FightCtx = { w, tu: closest.u ?? w.player.trainer, td: closest.d, frac, near, closest, ready, r, dt };
      const p = this.pickFlee(c);
      return { move: mv, attack: p.attack, aim: p.aim };
    }

    if (!L.aggro) {
      if (!this.wander || dist(this.wander, L) < 60) {
        const o = w.map.open;
        if (o.length && r() < 0.6) {
          const c = o[Math.floor(r() * o.length)];
          this.wander = { x: c.x + (r() - 0.5) * c.r, y: c.y + (r() - 0.5) * c.r };
        } else this.wander = { x: 300 + r() * (w.map.w - 600), y: 250 + r() * (w.map.h * 0.75) };
      }
      return { move: scale(norm(this.wander.x - L.x, this.wander.y - L.y), 0.7), attack: null, aim: { x: L.x, y: L.y } };
    }

    // ---- fight: pick a target (taunt overrides), orbit at a comfortable range, pick an attack
    this.retarget -= dt;
    if (L.taunt > 0 && L.taunter && !L.taunter.partner.ko) this.target = L.taunter;
    else if (!this.target || this.retarget <= 0 || (this.target.trainer.ko && this.target.partner.ko)) {
      this.retarget = 5 + r() * 4;
      const pool = alive.length ? alive : w.hunters;
      // prefers the human catcher a little: the boss should feel like it is after you
      this.target = r() < 0.4 && !w.player.trainer.ko ? w.player : pool[Math.floor(r() * pool.length)];
    }
    const T = this.target;
    const tu = !T.partner.ko && dist(T.partner, L) < dist(T.trainer, L) ? T.partner : T.trainer;
    const td = dist(tu, L);
    this.orbitFlip -= dt;
    if (this.orbitFlip <= 0) {
      this.orbitFlip = 3 + r() * 3;
      this.orbit = r() < 0.5 ? -1 : 1;
    }
    const to = norm(tu.x - L.x, tu.y - L.y);
    const radial = clamp((td - this.want) / 120, -1, 1);
    const move = norm(to.x * radial - to.y * this.orbit * 0.7, to.y * radial + to.x * this.orbit * 0.7);
    const p = this.pick({ w, tu, td, frac, near, closest, ready, r, dt });
    return { move, attack: p.attack, aim: p.aim };
  }
}

/** weighted random choice */
export function choose(r: () => number, opts: [LegendAttack, number][]): LegendAttack | null {
  if (!opts.length) return null;
  let sum = opts.reduce((a, o) => a + o[1], 0) * r();
  for (const o of opts) {
    sum -= o[1];
    if (sum <= 0) return o[0];
  }
  return opts[0][0];
}

export class LugiaAI extends FlyerAI {
  protected pick(c: FightCtx): { attack: LegendAttack | null; aim: Vec } {
    const { tu, td, frac, near, ready, r, dt } = c;
    const aim: Vec = { x: tu.x, y: tu.y };
    const crowd = near(270);
    const opts: [LegendAttack, number][] = [];
    if (ready('hydro') && crowd >= 2) opts.push(['hydro', 3 + crowd]);
    if (ready('aeroblast') && td > 160 && td < 720) opts.push(['aeroblast', 4]);
    if (ready('gust') && td < 460) opts.push(['gust', 3]);
    if (ready('whirlwind') && (near(430) >= 4 || frac < 0.5)) opts.push(['whirlwind', 1.5]);
    if (!opts.length || r() > dt * (1.6 + (1 - frac) * 1.2)) return { attack: null, aim };
    const attack = choose(r, opts);
    // lead the target a little for Gust
    if (attack === 'gust') return { attack, aim: { x: tu.x + tu.fx * 40, y: tu.y + tu.fy * 40 } };
    return { attack, aim };
  }

  protected pickFlee(c: FightCtx): { attack: LegendAttack | null; aim: Vec } {
    const { w, near, closest, ready } = c;
    const L = w.boss;
    if (near(260) >= 2 && ready('hydro')) return { attack: 'hydro', aim: { x: L.x, y: L.y } };
    if (closest.u && closest.d < 380 && ready('gust')) return { attack: 'gust', aim: { x: closest.u.x, y: closest.u.y } };
    if (near(420) >= 3 && ready('whirlwind')) return { attack: 'whirlwind', aim: { x: L.x, y: L.y } };
    return { attack: null, aim: { x: L.x, y: L.y } };
  }
}

function scale(v: Vec, s: number): Vec {
  return { x: v.x * s, y: v.y * s };
}

/** Where to flee: the map's exit furthest from the hunters' side, else the edge point away from their centroid. */
export function fleeGoal(w: World, units: Vec[]): Vec {
  const L = w.boss;
  let cx = 0;
  let cy = 0;
  for (const u of units) {
    cx += u.x;
    cy += u.y;
  }
  const n = units.length || 1;
  cx /= n;
  cy /= n;
  if (w.map.exits && w.map.exits.length) {
    return w.map.exits.reduce((b, e) => (dist(e, { x: cx, y: cy }) - dist(e, L) > dist(b, { x: cx, y: cy }) - dist(b, L) ? e : b));
  }
  const d = norm(L.x - cx, L.y - cy);
  const dir = d.x === 0 && d.y === 0 ? { x: 0, y: -1 } : d;
  return edgePoint(w, L, dir);
}

/** Where a ray along `dir` leaves the map (slightly outside, so reaching it means escaping). */
export function edgePoint(w: World, p: Vec, dir: Vec): Vec {
  const ts: number[] = [];
  if (dir.x > 0) ts.push((w.map.w - p.x) / dir.x);
  if (dir.x < 0) ts.push(-p.x / dir.x);
  if (dir.y > 0) ts.push((w.map.h - p.y) / dir.y);
  if (dir.y < 0) ts.push(-p.y / dir.y);
  const t = Math.min(...ts) + 80;
  return { x: p.x + dir.x * t, y: p.y + dir.y * t };
}
