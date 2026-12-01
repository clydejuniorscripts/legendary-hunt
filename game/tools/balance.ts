// Headless balance check: a scripted catcher bot (a decent human: dodges telegraphs, keeps Thunderbolt going,
// paralyzes, revives Pikachu, steps off burning ground, throws balls in the window) plays every Legendary on a
// set of seeds. Run from the repo root:
//   node --experimental-transform-types --import ./tools/ts-ext-loader.mjs games/legendary-hunt/tools/balance.ts
// Prints win / loss / time-to-catch-window / hunt time per Legendary.

import { bossVisible, dist, escapeDir, insideTel, norm, windowOpen } from '../sim/geom.ts';
import { LEGEND_ORDER } from '../sim/legends.ts';
import { CELL, G } from '../sim/map.ts';
import type { Vec } from '../sim/map.ts';
import type { LegendId, PlayerCommand, World } from '../sim/types.ts';
import { createWorld, onFire, step } from '../sim/world.ts';

const SEEDS = 16;
const DT = 1 / 60;
const LIMIT = 600;

function coolSpot(w: World, p: Vec): Vec | null {
  const m = w.map;
  const cx = Math.floor(p.x / CELL);
  const cy = Math.floor(p.y / CELL);
  for (let r = 1; r < 8; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 1 || ny < 2 || nx >= m.cols - 1 || ny >= m.rows - 1) continue;
        const i = ny * m.cols + nx;
        if (m.ground[i] === G.FLOOR && w.fire.burn[i] <= 0) return { x: (nx + 0.5) * CELL, y: (ny + 0.5) * CELL };
      }
  return null;
}

function bot(w: World): PlayerCommand {
  const T = w.player.trainer;
  const P = w.player.partner;
  const L = w.boss;
  const cmd: PlayerCommand = { mx: 0, my: 0, aim: { x: L.x, y: L.y - 30 }, use: [] };
  if (T.ko) return cmd;
  const move = (v: Vec) => {
    cmd.mx = v.x;
    cmd.my = v.y;
  };
  // dodge first
  for (const t of w.tels) {
    if (!insideTel(t, T.x, T.y, 30)) continue;
    move(escapeDir(t, T.x, T.y));
    if (w.cds[1] <= 0 && t.t / t.dur > 0.5) cmd.use.push(1);
    return cmd;
  }
  if (onFire(w, T.x, T.y)) {
    const c = coolSpot(w, T);
    if (c) move(norm(c.x - T.x, c.y - T.y));
    return cmd;
  }
  if (P.ko) {
    if (dist(P, T) > 30) move(norm(P.x - T.x, P.y - T.y));
    return cmd;
  }
  const known = bossVisible(w) || L.tracked > 0;
  const d = dist(T, L);
  if (!known) {
    const tr = w.hunters.find((h) => h.role === 'tracker')!.trainer;
    if (dist(tr, T) > 90) move(norm(tr.x - T.x, tr.y - T.y));
    return cmd;
  }
  const win = windowOpen(w);
  const want = win ? 230 : 270;
  if (d > want + 40) move(norm(L.x - T.x, L.y - T.y));
  else if (d < want - 60) move(norm(T.x - L.x, T.y - L.y));
  else {
    const a = Math.atan2(T.y - L.y, T.x - L.x) + 0.6;
    move(norm(L.x + Math.cos(a) * want - T.x, L.y + Math.sin(a) * want - T.y));
  }
  if (L.state === 'free' || L.state === 'windup') {
    if (win && d < 410 && w.cds[3] <= 0) cmd.use.push(3);
    else if (L.reflect <= 0 && L.immune <= 0) {
      if (d < 700 && w.cds[0] <= 0) cmd.use.push(0);
      if (d < 420 && w.cds[2] <= 0 && L.para <= 0) cmd.use.push(2);
    }
  }
  return cmd;
}

interface Result {
  outcome: string;
  time: number;
  window: number;
}

/** move usage across all runs of a Legendary (telegraph kinds started), plus rebirths / burning-tile peaks */
const usage: Record<string, number> = {};

function run(id: LegendId, seed: number): Result {
  const w = createWorld(seed, id);
  let window = -1;
  let lastTel = 0;
  let peak = 0;
  while (!w.outcome && w.time < LIMIT) {
    step(w, bot(w), DT);
    w.events.length = 0;
    if (window < 0 && windowOpen(w)) window = w.time;
    for (const t of w.tels)
      if (t.id > lastTel) {
        lastTel = t.id;
        usage[t.kind] = (usage[t.kind] ?? 0) + 1;
      }
    peak = Math.max(peak, w.fire.flammable ? w.fire.count / w.fire.flammable : 0);
  }
  if (w.boss.reborn) usage.rebirth = (usage.rebirth ?? 0) + 1;
  if (peak > 0) usage.firePeakPct = Math.max(usage.firePeakPct ?? 0, Math.round(peak * 100));
  return { outcome: w.outcome ?? 'timeout', time: w.time, window };
}

const fmt = (s: number) => (s < 0 ? '  -  ' : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`);
const median = (a: number[]) => {
  const b = a.filter((x) => x >= 0).sort((x, y) => x - y);
  return b.length ? b[Math.floor(b.length / 2)] : -1;
};

const only = (globalThis as { LH_ONLY?: string }).LH_ONLY;
for (const id of LEGEND_ORDER) {
  if (only && only !== id) continue;
  for (const k of Object.keys(usage)) delete usage[k];
  const rs: Result[] = [];
  for (let s = 1; s <= SEEDS; s++) rs.push(run(id, s * 7919));
  const n = (o: string) => rs.filter((r) => r.outcome === o).length;
  console.log(
    `${id.padEnd(8)} caught ${n('caught')}/${SEEDS}  escaped ${n('escaped')}  wiped ${n('wiped')}  timeout ${n('timeout')}  |  ` +
      `window median ${fmt(median(rs.map((r) => r.window)))} (min ${fmt(Math.min(...rs.map((r) => (r.window < 0 ? 1e9 : r.window))))})  ` +
      `hunt median ${fmt(median(rs.map((r) => r.time)))}`,
  );
  console.log('         moves ' + JSON.stringify(usage));
  console.log('         ' + rs.map((r) => `${r.outcome[0]}${fmt(r.window).trim()}/${fmt(r.time).trim()}`).join(' '));
}
