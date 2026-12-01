// AI teammates (Tracker, Tank, Status). They return intents; the sim applies them. They dodge telegraphs on a
// random reaction delay and sometimes not at all, which is what makes covering for them matter.

import type { Vec } from './map';
import { bossVisible, dist, escapeDir, insideTel, norm } from './geom';
import { CELL } from './map';
import type { Hunter, World } from './types';

export interface AllyCommand {
  move: Vec;
  speed: number;
  skill: 'cloud' | 'taunt' | null;
  at: Vec;
}

const DODGE_SKILL: Record<string, number> = { tracker: 0.72, tank: 0.55, status: 0.66 };

export function thinkAlly(w: World, h: Hunter, dt: number, rand: () => number): AllyCommand {
  const b = h.brain!;
  const T = h.trainer;
  const P = h.partner;
  const L = w.boss;
  const cmd: AllyCommand = { move: { x: 0, y: 0 }, speed: 1, skill: null, at: { x: L.x, y: L.y } };
  if (T.ko) return cmd;
  b.skillCd -= dt;

  // ---- dodge: plan a reaction for each new telegraph covering us
  for (const t of w.tels) {
    const hit = insideTel(t, T.x, T.y, 24) || (!P.ko && insideTel(t, P.x, P.y, 24));
    if (!hit) continue;
    if (!b.plans.has(t.id)) b.plans.set(t.id, { at: w.time + 0.22 + rand() * 0.6, ok: rand() < DODGE_SKILL[h.role] });
    const plan = b.plans.get(t.id)!;
    if (plan.ok && w.time >= plan.at && t.t < t.dur) {
      b.dodgeDir = escapeDir(t, T.x, T.y);
      b.dodgeUntil = w.time + 0.25;
    }
  }
  if (b.plans.size > 40) b.plans.clear();
  if (b.dodgeDir && w.time < b.dodgeUntil) {
    cmd.move = b.dodgeDir;
    cmd.speed = 1.35;
    return cmd;
  }
  b.dodgeDir = null;

  // ---- burning ground: step off it to the nearest cell that isn't on fire
  if (standingOnFire(w, T.x, T.y)) {
    const out = coolCell(w, T.x, T.y);
    if (out) {
      cmd.move = norm(out.x - T.x, out.y - T.y);
      cmd.speed = 1.3;
      return cmd;
    }
  }

  // ---- revive: own partner first; the tank also picks up anyone nearby
  const downed = w.hunters.map((o) => o.partner).filter((p) => p.ko);
  let rev = P.ko ? P : null;
  if (!rev && h.role === 'tank') rev = downed.find((p) => dist(p, T) < 450) ?? null;
  if (!rev && downed.length) rev = downed.find((p) => dist(p, T) < 160) ?? null;
  if (rev) {
    const d = dist(rev, T);
    if (d > 30) cmd.move = norm(rev.x - T.x, rev.y - T.y);
    return cmd;
  }

  const known = bossVisible(w) || L.tracked > 0 || h.role === 'tracker';
  const tracker = w.hunters.find((o) => o.role === 'tracker')!;
  if (L.state === 'inBall' || L.state === 'caught') {
    return cmd;
  }

  const hunting = h.role === 'tracker' ? !L.aggro : !known || (!L.aggro && dist(T, L) > 600);
  if (hunting) {
    // hunt: the tracker follows the trail, the others stick with it
    if (h.role === 'tracker') {
      // stays within reach of the human so the hunt happens together
      const pl = w.player.trainer;
      if (dist(pl, T) > 420) {
        if (dist(pl, T) > 480) cmd.move = norm(pl.x - T.x, pl.y - T.y);
        return cmd;
      }
      const goal = trailGoal(w, T) ?? { x: L.x, y: L.y };
      cmd.move = norm(goal.x - T.x, goal.y - T.y);
      cmd.speed = 0.85;
    } else {
      const off = h.role === 'tank' ? { x: -70, y: 50 } : { x: 70, y: 60 };
      const g = { x: tracker.trainer.x + off.x, y: tracker.trainer.y + off.y };
      if (dist(g, T) > 40) cmd.move = norm(g.x - T.x, g.y - T.y);
    }
    return cmd;
  }

  // ---- fight
  b.strafe += dt * (h.role === 'status' ? -0.35 : 0.3);
  const dL = dist(T, L);
  if (h.role === 'tank') {
    // stand between Lugia and whoever it is chasing, and body-block when it flees
    const victim = L.taunter && L.taunt > 0 ? null : w.player;
    let goal: Vec;
    if (L.fleeing) goal = { x: L.x + L.fx * 90, y: L.y + L.fy * 90 };
    else if (victim) {
      const d = norm(victim.trainer.x - L.x, victim.trainer.y - L.y);
      goal = { x: L.x + d.x * 150, y: L.y + d.y * 150 };
    } else goal = { x: L.x + Math.cos(b.strafe) * 150, y: L.y + Math.sin(b.strafe) * 150 };
    if (dist(goal, T) > 30) cmd.move = norm(goal.x - T.x, goal.y - T.y);
    if (L.fleeing) cmd.speed = 1.15;
    if (b.skillCd <= 0 && dL < 380 && !P.ko) {
      b.skillCd = 9;
      cmd.skill = 'taunt';
    }
    return cmd;
  }
  const want = h.role === 'tracker' ? 250 : 290;
  const goal = { x: L.x + Math.cos(b.strafe) * want, y: L.y + Math.sin(b.strafe) * want };
  if (L.fleeing) {
    goal.x = L.x + L.fx * 60;
    goal.y = L.y + L.fy * 60;
  }
  if (dist(goal, T) > 30) cmd.move = norm(goal.x - T.x, goal.y - T.y);
  if (h.role === 'status' && b.skillCd <= 0 && dL < 480 && !P.ko && bossVisible(w)) {
    b.skillCd = 10;
    cmd.skill = 'cloud';
    // drop it where Lugia is heading
    cmd.at = { x: L.x + L.fx * 50, y: L.y + L.fy * 50 };
  }
  return cmd;
}

function standingOnFire(w: World, x: number, y: number): boolean {
  if (!w.fire.count) return false;
  const cx = Math.floor(x / CELL);
  const cy = Math.floor(y / CELL);
  if (cx < 0 || cy < 0 || cx >= w.map.cols || cy >= w.map.rows) return false;
  return w.fire.burn[cy * w.map.cols + cx] > 0;
}

function coolCell(w: World, x: number, y: number): Vec | null {
  const m = w.map;
  const cx = Math.floor(x / CELL);
  const cy = Math.floor(y / CELL);
  for (let r = 1; r < 8; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 1 || ny < 2 || nx >= m.cols - 1 || ny >= m.rows - 1) continue;
        const i = ny * m.cols + nx;
        if (w.fire.burn[i] <= 0 && m.ground[i] === 5) return { x: (nx + 0.5) * CELL, y: (ny + 0.5) * CELL };
      }
  return null;
}

/** Next footprint along Lugia's trail: the newest print within the tracker's nose range. */
function trailGoal(w: World, p: Vec): Vec | null {
  let best: Vec | null = null;
  let bestT = -1;
  for (const f of w.prints) {
    if (f.t > bestT && dist(f, p) < 700) {
      bestT = f.t;
      best = f;
    }
  }
  return best;
}
