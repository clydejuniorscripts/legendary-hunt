// The hunt simulation: fixed-step update of hunters, partners, the Legendary, telegraphs, projectiles, balls and
// burning ground. Emits GameEvents for the renderer (particles, numbers, shake) instead of drawing anything itself.

import { thinkAlly } from './allies';
import { CATCH_FRAC, bossVisible, catchChance, clamp, dist, insideTel, norm, windowOpen } from './geom';
import { HoOhAI } from './hooh-ai';
import { LEGENDS } from './legends';
import { LugiaAI } from './lugia-ai';
import { CELL, G, collide, groundAt, isWater, makeMap, rng } from './map';
import type { Vec } from './map';
import { SuicuneAI } from './suicune-ai';
import type {
  Anim, FireGrid, Hunter, LegendAttack, LegendId, LegendInput, Partner, PartnerSpecies, PlayerCommand, Role, Telegraph, Trainer, Unit,
  World,
} from './types';

const PLAYER_SPEED = 185;
const ALLY_SPEED = 165;

interface PartnerSpec {
  hp: number;
  range: number;
  cd: number;
  dmg: number;
  rad: number;
}

export const PARTNERS: Record<PartnerSpecies, PartnerSpec> = {
  pikachu: { hp: 240, range: 290, cd: 1.25, dmg: 16, rad: 14 },
  houndoom: { hp: 280, range: 320, cd: 1.0, dmg: 28, rad: 16 },
  snorlax: { hp: 620, range: 135, cd: 1.6, dmg: 46, rad: 24 },
  gengar: { hp: 240, range: 320, cd: 1.25, dmg: 26, rad: 16 },
};

const ROLES: { role: Role; name: string; key: string; species: PartnerSpecies; color: string }[] = [
  { role: 'tracker', name: 'TRACKER', key: 'crowd-ace-trainer-m', species: 'houndoom', color: '#4ade80' },
  { role: 'tank', name: 'TANK', key: 'crowd-black-belt', species: 'snorlax', color: '#60a5fa' },
  { role: 'status', name: 'STATUS', key: 'crowd-lass', species: 'gengar', color: '#f87171' },
  { role: 'catcher', name: 'CATCHER', key: 'red', species: 'pikachu', color: '#facc15' },
];

export const ABILITIES = [
  { name: 'Thunderbolt', key: '1 / LMB', cd: 0.9 },
  { name: 'Quick Attack', key: '2 / Space', cd: 3.2 },
  { name: 'Thunder Wave', key: '3', cd: 13 },
  { name: "Poké Ball", key: "4 / RMB", cd: 3 },
];

/** fire: seconds a tile burns, seconds of ash after, damage per 0.5 s tick, max share of the floor on fire */
const BURN = 9;
const ASH = 7;
const FIRE_DMG = 6;
const FIRE_CAP = 0.32;

function unit(x: number, y: number, hp: number, rad: number): Unit {
  return { x, y, hp, maxHp: hp, ko: false, kx: 0, ky: 0, invuln: 0, flash: 0, fx: 0, fy: 1, moving: false, anim: 'Idle', animT: 0, rad, slow: 0 };
}

let rand: () => number = Math.random;

function defaultInput(id: LegendId, seed: number): LegendInput {
  return id === 'suicune' ? new SuicuneAI(seed) : id === 'hooh' ? new HoOhAI(seed) : new LugiaAI(seed);
}

export function createWorld(seed: number, id: LegendId = 'lugia', input?: LegendInput): World {
  rand = rng(seed ^ 0x9e3779b9);
  const def = LEGENDS[id];
  const map = makeMap(def.map, seed);
  const hunters: Hunter[] = ROLES.map((r, i) => {
    const x = map.spawn.x + (i - 1.5) * 70;
    const y = map.spawn.y + (i % 2) * 30;
    const trainer: Trainer = { ...unit(x, y, 100, 12), key: r.key, down: 0, step: 0, fy: -1 };
    const ps = PARTNERS[r.species];
    const partner: Partner = { ...unit(x + 26, y + 18, ps.hp, ps.rad), species: r.species, revive: 0, atkCd: 0, fy: -1 };
    const isPlayer = r.role === 'catcher';
    return {
      role: r.role,
      name: r.name,
      color: r.color,
      isPlayer,
      trainer,
      partner,
      damage: 0,
      brain: isPlayer
        ? null
        : { plans: new Map(), dodgeDir: null, dodgeUntil: 0, skillCd: 3 + rand() * 4, strafe: rand() * Math.PI * 2, wander: { x, y } },
    };
  });
  const ls = map.bossSpawn;
  const cds: Partial<Record<LegendAttack, number>> = {};
  let k = 1;
  for (const a of Object.keys(def.attacks) as LegendAttack[]) cds[a] = 1 + (k++ % 4) * 1.5;
  const flammable = map.ground.reduce((n, g) => n + (g === G.FLOOR ? 1 : 0), 0);
  const fire: FireGrid = { burn: new Float32Array(map.cols * map.rows), ash: new Float32Array(map.cols * map.rows), count: 0, flammable, tick: 0, sun: 0 };
  return {
    map,
    time: 0,
    hunters,
    player: hunters[3],
    boss: {
      id, name: def.name, x: ls.x, y: ls.y, hp: def.hp, maxHp: def.hp, state: 'free', para: 0, poison: 0, poisonTick: 0, taunt: 0, taunter: null,
      stun: 0, revealed: 0, tracked: 0, cds, recover: 0, flash: 0, fx: 0, fy: 1, moving: false, anim: 'Idle', animT: 0, footDist: 0, footSide: 1,
      canEscape: false, fleeing: false, aggro: false, lastHitT: -99, bob: 0, rad: def.rad, reflect: 0, reborn: false, immune: 0,
      onWater: isWater(map, ls.x, ls.y), healing: false, blockCd: 0, dash: null,
    },
    bossInput: input ?? defaultInput(id, seed),
    fire,
    tels: [],
    nextTelId: 1,
    projs: [],
    balls: [],
    clouds: [],
    prints: [],
    events: [],
    cds: [0, 0, 0, 0],
    cdMax: ABILITIES.map((a) => a.cd),
    dash: { t: 0, dx: 0, dy: 0 },
    exposed: [],
    stats: { ballsThrown: 0, teamDamage: 0, playerDamage: 0, partnersRevived: 0 },
    outcome: null,
    outcomeT: 0,
    fleeAnnounced: false,
    windowAnnounced: false,
  };
}

function setAnim(u: { anim: Anim; animT: number }, a: Anim): void {
  if (u.anim !== a) {
    u.anim = a;
    u.animT = 0;
  }
}

// ------------------------------------------------------------------------------------------------- fire

export function onFire(w: World, x: number, y: number): boolean {
  const cx = Math.floor(x / CELL);
  const cy = Math.floor(y / CELL);
  if (cx < 0 || cy < 0 || cx >= w.map.cols || cy >= w.map.rows) return false;
  return w.fire.burn[cy * w.map.cols + cx] > 0;
}

function ignite(w: World, x: number, y: number): void {
  const i = (() => {
    const cx = Math.floor(x / CELL);
    const cy = Math.floor(y / CELL);
    return cx < 0 || cy < 0 || cx >= w.map.cols || cy >= w.map.rows ? -1 : cy * w.map.cols + cx;
  })();
  if (i < 0 || w.map.ground[i] !== G.FLOOR) return;
  const F = w.fire;
  if (F.burn[i] > 0 || F.ash[i] > 0) return;
  F.burn[i] = BURN + rand() * 4;
  F.count++;
}

function updateFire(w: World, dt: number): void {
  const F = w.fire;
  F.sun = Math.max(0, F.sun - dt);
  if (F.count === 0 && F.sun <= 0) {
    for (let i = 0; i < F.ash.length; i++) if (F.ash[i] > 0) F.ash[i] = Math.max(0, F.ash[i] - dt);
    return;
  }
  const { cols } = w.map;
  let count = 0;
  for (let i = 0; i < F.burn.length; i++) {
    if (F.burn[i] > 0) {
      F.burn[i] -= dt;
      if (F.burn[i] <= 0) {
        F.burn[i] = 0;
        F.ash[i] = ASH;
      } else count++;
    } else if (F.ash[i] > 0) F.ash[i] = Math.max(0, F.ash[i] - dt);
  }
  F.count = count;
  F.tick += dt;
  if (F.tick < 0.5) return;
  F.tick -= 0.5;
  // spread to a random neighbour; slows as more of the floor burns so some safe ground always remains
  const share = F.flammable ? count / F.flammable : 1;
  const p = 0.075 * (F.sun > 0 ? 2.6 : 1) * Math.max(0, 1 - share / FIRE_CAP);
  if (p > 0) {
    const n = F.burn.length;
    for (let i = 0; i < n; i++) {
      if (F.burn[i] <= 0 || rand() > p) continue;
      const d = Math.floor(rand() * 4);
      const j = d === 0 ? i + 1 : d === 1 ? i - 1 : d === 2 ? i + cols : i - cols;
      if (j < 0 || j >= n || w.map.ground[j] !== G.FLOOR || F.burn[j] > 0 || F.ash[j] > 0) continue;
      if ((d === 0 && j % cols === 0) || (d === 1 && i % cols === 0)) continue;
      F.burn[j] = BURN + rand() * 4;
      F.count++;
    }
  }
  // burn whoever stands in it
  for (const h of w.hunters)
    for (const [u, isT] of [[h.trainer, true], [h.partner, false]] as [Unit, boolean][])
      if (!u.ko && onFire(w, u.x, u.y)) hurtUnit(w, u, FIRE_DMG, { x: u.x, y: u.y + 1 }, 0, isT, false);
}

// ------------------------------------------------------------------------------------------------- damage

function hurtBoss(w: World, amount: number, by: Hunter, x: number, y: number, color: string): void {
  const L = w.boss;
  if (L.state === 'inBall' || L.state === 'caught' || L.state === 'escaped') return;
  if (L.immune > 0) {
    if (rand() < 0.3) w.events.push({ type: 'text', x: L.x, y: L.y - 140, text: 'NO EFFECT', color: '#fdba74' });
    return;
  }
  if (L.reflect > 0 && amount > 1) {
    // Mirror Coat: the hit bounces back at the attacker's side
    const u: Unit = !by.partner.ko ? by.partner : by.trainer;
    hurtUnit(w, u, amount * 1.1, L, 160, u === by.trainer);
    w.events.push({ type: 'text', x, y: y - 50, text: 'REFLECTED!', color: '#fde68a' });
    w.events.push({ type: 'burst', x, y, color: '#fef3c7', n: 10, speed: 200 });
    return;
  }
  const def = LEGENDS[L.id];
  const before = L.hp;
  L.hp = Math.max(1, L.hp - amount);
  const dealt = before - L.hp;
  L.flash = 1;
  L.lastHitT = w.time;
  L.aggro = true;
  by.damage += dealt;
  w.stats.teamDamage += dealt;
  if (by.isPlayer) w.stats.playerDamage += dealt;
  w.events.push({ type: 'dmg', x, y: y - 40, amount: Math.round(amount), color, big: amount >= 40 });
  w.events.push({ type: 'burst', x, y, color, n: amount >= 40 ? 14 : 6, speed: 160 });
  if (by.role === 'tracker') L.tracked = Math.max(L.tracked, 6);
  const frac = L.hp / L.maxHp;
  if (frac <= CATCH_FRAC && def.revives > 0 && !L.reborn) {
    rebirth(w);
    return;
  }
  if (!w.windowAnnounced && frac <= CATCH_FRAC) {
    w.windowAnnounced = true;
    L.canEscape = true;
    w.events.push({ type: 'banner', text: 'CATCH WINDOW OPEN! THROW BALLS (4 / RMB)', color: '#facc15' });
    w.events.push({ type: 'shake', mag: 10 });
  }
}

/** Ho-Oh's one-time rebirth: back to 50%, a moment of immunity, and a ring of fire. */
function rebirth(w: World): void {
  const L = w.boss;
  L.reborn = true;
  L.hp = L.maxHp * 0.5;
  L.immune = 2.6;
  L.stun = 2.2;
  L.state = 'free';
  L.reflect = 0;
  L.revealed = 5;
  L.recover = 1.2;
  w.tels.length = 0;
  setAnim(L, 'Hop');
  w.events.push({ type: 'flash', color: '#fff7ed', dur: 0.9 });
  w.events.push({ type: 'banner', text: 'HO-OH IS REBORN FROM ITS ASHES!', color: '#fdba74' });
  w.events.push({ type: 'shake', mag: 18 });
  w.events.push({ type: 'ring', x: L.x, y: L.y, color: '#fb923c', r: 260 });
  w.events.push({ type: 'ring', x: L.x, y: L.y, color: '#fde68a', r: 160 });
  w.events.push({ type: 'burst', x: L.x, y: L.y - 60, color: '#fdba74', n: 60, speed: 340 });
  w.events.push({ type: 'burst', x: L.x, y: L.y - 60, color: '#fef08a', n: 40, speed: 220 });
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 10) ignite(w, L.x + Math.cos(a) * 190, L.y + Math.sin(a) * 150);
  // the blast of rebirth pushes everyone back
  for (const h of w.hunters)
    for (const [u, isT] of [[h.trainer, true], [h.partner, false]] as [Unit, boolean][]) if (dist(u, L) < 260) hurtUnit(w, u, 30, L, 480, isT);
}

function hurtUnit(w: World, u: Unit, amount: number, from: Vec, knock: number, isTrainer: boolean, showAnim = true): void {
  if (u.ko || u.invuln > 0) return;
  const dmg = isTrainer ? amount * 0.45 : amount;
  u.hp = Math.max(0, u.hp - dmg);
  u.flash = 1;
  const d = norm(u.x - from.x, u.y - from.y);
  const dd = d.x === 0 && d.y === 0 ? { x: 0, y: 1 } : d;
  u.kx += dd.x * knock;
  u.ky += dd.y * knock;
  w.events.push({ type: 'dmg', x: u.x, y: u.y - 46, amount: Math.round(dmg), color: showAnim ? '#ff6b6b' : '#fb923c' });
  if (!isTrainer && showAnim) setAnim(u, 'Hurt');
  if (u.hp <= 0) {
    u.ko = true;
    if (isTrainer) {
      (u as Trainer).down = 6;
      w.events.push({ type: 'text', x: u.x, y: u.y - 70, text: 'DOWN!', color: '#ff6b6b' });
    } else {
      setAnim(u, 'Faint');
      (u as Partner).revive = 0;
      w.events.push({ type: 'text', x: u.x, y: u.y - 60, text: 'KNOCKED OUT', color: '#ff6b6b' });
      w.events.push({ type: 'burst', x: u.x, y: u.y, color: '#ffffff', n: 16, speed: 120 });
    }
  }
}

// ------------------------------------------------------------------------------------------------- player

function fire(w: World, from: Unit, aim: Vec, kind: 'thunderbolt' | 'wave' | 'shock' | 'flame' | 'shadow', owner: Hunter, dmg: number): void {
  const spd = kind === 'wave' ? 430 : kind === 'thunderbolt' ? 760 : kind === 'shadow' ? 420 : 520;
  const d = norm(aim.x - from.x, aim.y - from.y);
  from.fx = d.x;
  from.fy = d.y;
  w.projs.push({
    x: from.x + d.x * 14, y: from.y - 14 + d.y * 14, vx: d.x * spd, vy: d.y * spd, life: 1.1, dmg, kind, owner,
    r: kind === 'thunderbolt' ? 12 : kind === 'wave' ? 16 : 10,
  });
}

function walkable(w: World, x: number, y: number): boolean {
  const g = groundAt(w.map, x, y);
  return g !== -1 && g !== G.WATER && g !== G.WALL;
}

function usePlayer(w: World, cmd: PlayerCommand): void {
  const h = w.player;
  const T = h.trainer;
  const P = h.partner;
  if (T.ko) return;
  for (const slot of cmd.use) {
    if (w.cds[slot] > 0) continue;
    if ((slot === 0 || slot === 2) && P.ko) {
      w.events.push({ type: 'text', x: T.x, y: T.y - 70, text: 'Revive Pikachu first!', color: '#fca5a5' });
      w.cds[slot] = 0.5;
      continue;
    }
    if (slot === 0) {
      fire(w, P, cmd.aim, 'thunderbolt', h, 55);
      setAnim(P, 'Shoot');
    } else if (slot === 1) {
      // Quick Attack: dodge-dash with i-frames; Pikachu strikes the Legendary if it is in reach
      let d = norm(cmd.mx, cmd.my);
      if (d.x === 0 && d.y === 0) d = norm(cmd.aim.x - T.x, cmd.aim.y - T.y);
      w.dash = { t: 0.2, dx: d.x, dy: d.y };
      T.invuln = 0.4;
      w.events.push({ type: 'burst', x: T.x, y: T.y, color: '#fef08a', n: 10, speed: 90 });
      const L = w.boss;
      if (!P.ko) {
        P.invuln = 0.5;
        if ((L.state === 'free' || L.state === 'windup') && dist(P, L) < 280) {
          const back = norm(P.x - L.x, P.y - L.y);
          const nx = L.x + back.x * 60;
          const ny = L.y + back.y * 60;
          // Pikachu can't land on water or walls: it strikes from where it stands instead
          if (walkable(w, nx, ny)) {
            P.x = nx;
            P.y = ny;
          }
          setAnim(P, 'Attack');
          hurtBoss(w, 40, h, L.x, L.y, '#fde047');
        }
      }
    } else if (slot === 2) {
      fire(w, P, cmd.aim, 'wave', h, 0);
      setAnim(P, 'Shoot');
    } else if (slot === 3) {
      const d = norm(cmd.aim.x - T.x, cmd.aim.y - T.y);
      const reach = Math.min(420, dist(cmd.aim, T));
      const tx = T.x + d.x * reach;
      const ty = T.y + d.y * reach;
      w.balls.push({ sx: T.x, sy: T.y - 24, tx, ty, x: T.x, y: T.y, z: 0, t: 0, dur: 0.35 + reach / 900, state: 'fly', stateT: 0, shakes: 0, chance: 0, dead: false });
      w.stats.ballsThrown++;
      T.fx = d.x;
      T.fy = d.y;
    }
    w.cds[slot] = w.cdMax[slot];
  }
}

// ------------------------------------------------------------------------------------------------- legendary

function startAttack(w: World, kind: LegendAttack, aim: Vec): void {
  const L = w.boss;
  const a = LEGENDS[L.id].attacks[kind];
  if (!a) return;
  const slow = L.para > 0 ? 1.3 : 1;
  const ang = Math.atan2(aim.y - L.y, aim.x - L.x);
  const t: Telegraph = {
    id: w.nextTelId++, kind, shape: a.shape, x: L.x, y: L.y, ang, len: a.len ?? 0, wid: a.wid ?? 0, r0: a.r0 ?? 0, r1: a.r1 ?? 0, t: 0,
    dur: a.dur * slow, dmg: a.dmg, knock: a.knock,
  };
  if (a.shape === 'circle' && a.reach) {
    const d = Math.min(a.reach, dist(aim, L));
    t.x = L.x + Math.cos(ang) * d;
    t.y = L.y + Math.sin(ang) * d;
  }
  if (kind === 'bravebird') {
    // the dash stops at the map edge
    let l = t.len;
    for (; l > 120; l -= 40) {
      const ex = L.x + Math.cos(ang) * l;
      const ey = L.y + Math.sin(ang) * l;
      if (ex > 100 && ey > 140 && ex < w.map.w - 100 && ey < w.map.h - 100) break;
    }
    t.len = l;
  }
  w.tels.push(t);
  L.state = 'windup';
  L.cds[kind] = a.cd;
  L.fx = Math.cos(ang);
  L.fy = Math.sin(ang);
  setAnim(L, 'Charge');
}

function resolveTel(w: World, t: Telegraph): void {
  const L = w.boss;
  const a = LEGENDS[L.id].attacks[t.kind]!;
  w.events.push({ type: 'release', kind: t.kind, x: t.x, y: t.y, ang: t.ang, len: t.len });
  if (t.shape !== 'self') w.events.push({ type: 'shake', mag: t.shape === 'line' ? 14 : t.kind === 'whirlwind' ? 10 : 7 });
  setAnim(L, t.shape === 'circle' && t.kind !== 'whirlwind' ? 'Attack' : 'Shoot');
  const src = t.shape === 'circle' ? { x: t.x, y: t.y } : { x: L.x, y: L.y };
  if (t.shape !== 'self')
    for (const h of w.hunters) {
      for (const [u, isT] of [[h.trainer, true], [h.partner, false]] as [Unit, boolean][]) {
        if (u.ko) continue;
        if (!insideTel(t, u.x, u.y, u.rad * 0.6)) continue;
        let from = src;
        if (t.shape === 'line') {
          // knock sideways out of the beam
          const s = Math.sin(t.ang);
          const c = Math.cos(t.ang);
          const across = -(u.x - t.x) * s + (u.y - t.y) * c;
          from = { x: u.x + s * Math.sign(across || 1) * 10, y: u.y - c * Math.sign(across || 1) * 10 };
        }
        const was = u.invuln;
        hurtUnit(w, u, t.dmg, from, t.knock, isT);
        if (a.slow && was <= 0) u.slow = Math.max(u.slow, a.slow);
      }
    }
  if (t.kind === 'whirlwind') {
    // Roar: it hears everyone; their positions are exposed for a moment
    L.revealed = 2.5;
    w.exposed = w.hunters.map((h) => ({ x: h.trainer.x, y: h.trainer.y, t: 3 }));
    w.events.push({ type: 'banner', text: `WHIRLWIND! ${L.name} SENSES YOUR POSITIONS`, color: '#93c5fd' });
  } else if (t.kind === 'mirrorcoat') {
    L.reflect = 2.4;
    w.events.push({ type: 'text', x: L.x, y: L.y - 150, text: 'MIRROR COAT! HOLD FIRE', color: '#fde68a' });
    w.events.push({ type: 'ring', x: L.x, y: L.y - 30, color: '#fde68a', r: 110 });
  } else if (t.kind === 'sunnyday') {
    w.fire.sun = 12;
    L.revealed = 3;
    w.events.push({ type: 'banner', text: 'SUNNY DAY! THE FLAMES SPREAD FASTER', color: '#fdba74' });
    w.events.push({ type: 'flash', color: '#fde68a', dur: 0.5 });
  } else if (a.ignite) {
    const c = Math.cos(t.ang);
    const s = Math.sin(t.ang);
    for (let along = 30; along < t.len; along += 32)
      for (let across = -t.wid / 2 + 16; across <= t.wid / 2 - 16; across += 32) ignite(w, t.x + c * along - s * across, t.y + s * along + c * across);
  }
  if (t.kind === 'bravebird') {
    L.dash = { t: 0, dur: 0.32, sx: L.x, sy: L.y, tx: t.x + Math.cos(t.ang) * t.len, ty: t.y + Math.sin(t.ang) * t.len };
    setAnim(L, 'Attack');
  }
  L.state = 'free';
  L.recover = L.fleeing ? 1.1 : 0.75;
}

function updateBoss(w: World, dt: number): void {
  const L = w.boss;
  const def = LEGENDS[L.id];
  L.animT += dt;
  L.flash = Math.max(0, L.flash - dt * 5);
  L.bob += dt;
  for (const k of Object.keys(L.cds) as LegendAttack[]) L.cds[k] = Math.max(0, (L.cds[k] ?? 0) - dt);
  L.recover = Math.max(0, L.recover - dt);
  L.para = Math.max(0, L.para - dt);
  L.poison = Math.max(0, L.poison - dt);
  L.taunt = Math.max(0, L.taunt - dt);
  L.stun = Math.max(0, L.stun - dt);
  L.revealed = Math.max(0, L.revealed - dt);
  L.tracked = Math.max(0, L.tracked - dt);
  L.reflect = Math.max(0, L.reflect - dt);
  L.immune = Math.max(0, L.immune - dt);
  L.blockCd = Math.max(0, L.blockCd - dt);
  if (L.state === 'inBall' || L.state === 'caught' || L.state === 'escaped') return;

  // Houndoom keeps it tracked while it is up and on the scent
  const tracker = w.hunters.find((h) => h.role === 'tracker')!;
  if (!tracker.partner.ko) {
    const last = w.prints[w.prints.length - 1];
    if (dist(tracker.partner, L) < 720 || (last && dist(tracker.partner, last) < 380)) L.tracked = Math.max(L.tracked, 0.5);
  }
  if (L.poison > 0) {
    L.poisonTick += dt;
    if (L.poisonTick >= 0.5) {
      L.poisonTick -= 0.5;
      const g = w.hunters.find((h) => h.role === 'status')!;
      hurtBoss(w, 9, g, L.x, L.y, '#c084fc');
    }
  } else L.poisonTick = 0;

  // Brave Bird: the dash itself (no steering)
  if (L.dash) {
    const D = L.dash;
    D.t += dt;
    const k = Math.min(1, D.t / D.dur);
    const px = L.x;
    const py = L.y;
    L.x = D.sx + (D.tx - D.sx) * k;
    L.y = D.sy + (D.ty - D.sy) * k;
    L.moving = true;
    if (rand() < 0.8) w.events.push({ type: 'burst', x: L.x, y: L.y - 40, color: rand() < 0.5 ? '#fb923c' : '#fde68a', n: 3, speed: 80 });
    L.footDist += Math.hypot(L.x - px, L.y - py);
    if (k >= 1) {
      L.dash = null;
      setAnim(L, 'Idle');
    }
    return;
  }

  L.onWater = isWater(w.map, L.x, L.y);
  const cmd = w.bossInput.think(w, dt);
  if (L.state === 'free' && cmd.attack && L.recover <= 0 && (L.cds[cmd.attack] ?? 0) <= 0 && def.attacks[cmd.attack]) startAttack(w, cmd.attack, cmd.aim);

  let moved = 0;
  if (L.state === 'free' && L.stun <= 0) {
    let spd = L.fleeing ? def.speed.flee : L.aggro ? def.speed.aggro : def.speed.calm;
    if (!def.flies) spd *= L.onWater ? def.waterMul : def.landMul;
    if (L.para > 0) spd *= 0.5;
    if (w.clouds.some((c) => dist(c, L) < c.r)) spd *= 0.65;
    const m = cmd.move;
    const ml = Math.min(1, Math.hypot(m.x, m.y));
    if (ml > 0.05) {
      const n = norm(m.x, m.y);
      L.x += n.x * spd * ml * dt;
      L.y += n.y * spd * ml * dt;
      L.fx = n.x;
      L.fy = n.y;
      moved = spd * ml * dt;
    }
  }
  // stays on the map until it is weak enough to try escaping
  if (!L.canEscape) {
    const top = w.map.kind === 'tower' ? 200 : 120;
    L.x = clamp(L.x, 120, w.map.w - 120);
    L.y = clamp(L.y, top, w.map.h - 120);
  }
  L.moving = moved > 0;
  if (L.state === 'free' && (L.anim === 'Charge' || L.anim === 'Hop' && L.animT > 1 || ((L.anim === 'Shoot' || L.anim === 'Attack') && L.animT > 0.6) || L.anim === 'Hurt' || L.anim === 'Idle' || L.anim === 'Walk'))
    setAnim(L, L.moving ? 'Walk' : 'Idle');

  // Suicune: heals slowly on water while nobody is hitting it (not once it is fleeing)
  L.healing = false;
  if (def.waterHeal > 0 && L.onWater && !L.canEscape && w.time - L.lastHitT > 1.5 && L.hp < L.maxHp) {
    L.hp = Math.min(L.maxHp, L.hp + L.maxHp * def.waterHeal * dt);
    L.healing = true;
  }

  // body block: Snorlax stops a fleeing Legendary (and a Suicune caught on land)
  const tank = w.hunters.find((h) => h.role === 'tank')!;
  const blockable = L.fleeing || (!def.flies && !L.onWater);
  if (blockable && L.stun <= 0 && L.blockCd <= 0 && L.state === 'free' && !tank.partner.ko && dist(tank.partner, L) < 85) {
    L.stun = L.fleeing ? 1.6 : 1.1;
    L.blockCd = 4;
    w.events.push({ type: 'text', x: L.x, y: L.y - 120, text: 'BLOCKED!', color: '#93c5fd' });
    w.events.push({ type: 'shake', mag: 6 });
  }

  // footprints (wind-pressed tracks; ripples on water)
  L.footDist += moved;
  if (L.footDist > 48) {
    L.footDist = 0;
    L.footSide = -L.footSide;
    const a = Math.atan2(L.fy, L.fx);
    w.prints.push({ x: L.x - Math.sin(a) * 16 * L.footSide, y: L.y + Math.cos(a) * 16 * L.footSide, t: w.time, ang: a });
    if (w.prints.length > 500) w.prints.shift();
  }

  if (L.fleeing && !w.fleeAnnounced) {
    w.fleeAnnounced = true;
    const where = w.map.kind === 'lake' ? "DON'T LET IT CROSS THE LAKE" : w.map.kind === 'tower' ? 'IT IS FLYING FOR THE ROOF' : "DON'T LET IT REACH THE EDGE";
    w.events.push({ type: 'banner', text: `${L.name} IS FLEEING! ${where}`, color: '#fb923c' });
  }
  if (L.canEscape) {
    const out = L.x < -40 || L.y < -40 || L.x > w.map.w + 40 || L.y > w.map.h + 40;
    const atExit = !!w.map.exits && w.map.exits.some((e) => dist(e, L) < 90);
    if (out || atExit) {
      L.state = 'escaped';
      endGame(w, 'escaped');
    }
  }
}

// ------------------------------------------------------------------------------------------------- balls

function updateBalls(w: World, dt: number): void {
  const L = w.boss;
  for (const b of w.balls) {
    b.stateT += dt;
    if (b.state === 'fly') {
      b.t += dt;
      const k = Math.min(1, b.t / b.dur);
      b.x = b.sx + (b.tx - b.sx) * k;
      b.y = b.sy + (b.ty - b.sy) * k;
      b.z = Math.sin(k * Math.PI) * 70;
      // a ball that reaches its body mid-flight counts as a hit too
      const hitL = (L.state === 'free' || L.state === 'windup') && Math.hypot(b.x - L.x, b.y - (L.y - 30)) < L.rad + 26;
      if (k >= 1 || (hitL && k > 0.35)) {
        b.stateT = 0;
        if (hitL || ((L.state === 'free' || L.state === 'windup') && dist(b, L) < L.rad + 40)) {
          if (!windowOpen(w)) {
            b.state = 'bounce';
            const msg = L.hp / L.maxHp <= CATCH_FRAC ? 'IT IS BEING REBORN!' : 'TOO STRONG! WEAKEN IT TO 25%';
            w.events.push({ type: 'text', x: L.x, y: L.y - 130, text: msg, color: '#fca5a5' });
          } else {
            b.state = 'shake';
            b.x = L.x;
            b.y = L.y + 10;
            b.z = 0;
            b.chance = catchChance(w);
            b.shakes = 0;
            L.state = 'inBall';
            L.dash = null;
            L.reflect = 0;
            // pending attacks fizzle while it is inside
            w.tels.length = 0;
            w.events.push({ type: 'burst', x: L.x, y: L.y - 30, color: '#ffffff', n: 30, speed: 260 });
            w.events.push({ type: 'ring', x: L.x, y: L.y, color: '#fca5a5', r: 120 });
          }
        } else {
          b.state = 'miss';
          w.events.push({ type: 'burst', x: b.x, y: b.y, color: '#e5e7eb', n: 6, speed: 60 });
        }
      }
    } else if (b.state === 'bounce') {
      b.x += 160 * dt;
      b.z = Math.max(0, 40 * Math.sin(Math.min(1, b.stateT / 0.5) * Math.PI));
      if (b.stateT > 0.5) b.dead = true;
    } else if (b.state === 'miss') {
      if (b.stateT > 0.6) b.dead = true;
    } else if (b.state === 'shake') {
      // wait, then up to three shakes; each shake has to pass on its own
      const per = Math.pow(b.chance, 1 / 3);
      const next = 0.9 + b.shakes * 1.0;
      if (b.stateT >= next) {
        if (b.shakes < 3 && rand() < per) {
          b.shakes++;
          w.events.push({ type: 'ballShake', n: b.shakes });
          if (b.shakes === 3) {
            b.state = 'caught';
            b.stateT = 0;
            L.state = 'caught';
            w.events.push({ type: 'burst', x: b.x, y: b.y - 6, color: '#fde047', n: 40, speed: 200 });
            w.events.push({ type: 'banner', text: `GOTCHA! ${L.name} WAS CAUGHT!`, color: '#fde047' });
          }
        } else {
          b.state = 'broke';
          b.stateT = 0;
          L.state = 'free';
          L.recover = 0.4;
          L.revealed = 2;
          w.events.push({ type: 'burst', x: L.x, y: L.y - 30, color: '#e0f2fe', n: 40, speed: 320 });
          w.events.push({ type: 'shake', mag: 12 });
          w.events.push({ type: 'banner', text: b.shakes === 0 ? 'OH NO! IT BROKE FREE!' : b.shakes === 1 ? 'AARGH! ALMOST HAD IT!' : 'SHOOT! IT WAS SO CLOSE, TOO!', color: '#fca5a5' });
          // breaking out blasts everyone nearby back
          for (const h of w.hunters)
            for (const [u, isT] of [[h.trainer, true], [h.partner, false]] as [Unit, boolean][])
              if (dist(u, L) < 200) hurtUnit(w, u, 25, L, 380, isT);
        }
      }
    } else if (b.state === 'broke') {
      if (b.stateT > 0.5) b.dead = true;
    } else if (b.state === 'caught') {
      if (b.stateT > 1.6) endGame(w, 'caught');
    }
  }
  w.balls = w.balls.filter((b) => !b.dead);
}

// ------------------------------------------------------------------------------------------------- units

function moveUnit(w: World, u: Unit, dx: number, dy: number, speed: number, dt: number): void {
  const n = norm(dx, dy);
  const m = Math.min(1, Math.hypot(dx, dy));
  const s = speed * (u.slow > 0 ? 0.55 : 1);
  u.x += n.x * s * m * dt;
  u.y += n.y * s * m * dt;
  u.moving = m > 0.05;
  if (u.moving) {
    u.fx = n.x;
    u.fy = n.y;
  }
}

function physics(w: World, u: Unit, dt: number): void {
  u.x += u.kx * dt;
  u.y += u.ky * dt;
  const f = Math.exp(-dt * 7);
  u.kx *= f;
  u.ky *= f;
  u.invuln = Math.max(0, u.invuln - dt);
  u.flash = Math.max(0, u.flash - dt * 5);
  u.slow = Math.max(0, u.slow - dt);
  u.animT += dt;
  collide(w.map, u, u.rad);
}

function updatePartner(w: World, h: Hunter, dt: number): void {
  const P = h.partner;
  const T = h.trainer;
  const L = w.boss;
  physics(w, P, dt);
  if (P.ko) {
    setAnim(P, 'Faint');
    // revive: any standing trainer next to the partner
    const helpers = w.hunters.filter((o) => !o.trainer.ko && dist(o.trainer, P) < 60).length;
    if (helpers > 0) P.revive += (dt / 3) * (1 + (helpers - 1) * 0.5);
    else P.revive = Math.max(0, P.revive - dt * 0.4);
    if (P.revive >= 1) {
      P.ko = false;
      P.hp = P.maxHp * 0.45;
      P.invuln = 1.5;
      P.revive = 0;
      setAnim(P, 'Hop');
      w.stats.partnersRevived++;
      w.events.push({ type: 'text', x: P.x, y: P.y - 60, text: 'REVIVED!', color: '#86efac' });
      w.events.push({ type: 'ring', x: P.x, y: P.y, color: '#86efac', r: 60 });
    }
    return;
  }
  const spec = PARTNERS[P.species];
  P.atkCd -= dt;
  const hittable = (L.state === 'free' || L.state === 'windup') && (bossVisible(w) || L.tracked > 0);
  const dl = dist(P, L);
  // where to stand: next to the trainer, or in melee for Snorlax
  let gx = T.x + (h.role === 'catcher' ? 30 : -30);
  let gy = T.y + 16;
  if (h.role === 'tank' && hittable && dist(T, L) < 320) {
    const d = norm(P.x - L.x, P.y - L.y);
    // Snorlax won't wade into fire to reach melee range
    if (!onFire(w, L.x + d.x * 70, L.y + d.y * 70)) {
      gx = L.x + d.x * 70;
      gy = L.y + d.y * 70;
    }
  }
  // partners step off burning ground on their own
  if (onFire(w, P.x, P.y) && !onFire(w, T.x, T.y)) {
    gx = T.x;
    gy = T.y;
  }
  // AI partners join their trainer's dodge
  const b = h.brain;
  if (b && b.dodgeDir && w.time < b.dodgeUntil) {
    gx = P.x + b.dodgeDir.x * 80;
    gy = P.y + b.dodgeDir.y * 80;
  }
  const dd = Math.hypot(gx - P.x, gy - P.y);
  const busy = (P.anim === 'Shoot' || P.anim === 'Attack' || P.anim === 'Hurt') && P.animT < 0.35;
  if (dd > 10) moveUnit(w, P, gx - P.x, gy - P.y, Math.min(dd * 4, (h.role === 'tank' ? 150 : 230) * (dd > 200 ? 1.6 : 1)), dt);
  else P.moving = false;
  if (!busy) setAnim(P, P.moving ? 'Walk' : 'Idle');
  // auto-attack (every partner holds fire once it notices a Mirror Coat shimmer)
  const holdFire = L.reflect > 0 && L.reflect < 2.4 - 0.45;
  if (hittable && !holdFire && L.immune <= 0 && dl < spec.range + L.rad && P.atkCd <= 0) {
    P.atkCd = spec.cd * (0.85 + rand() * 0.3);
    if (h.role === 'tank') {
      setAnim(P, 'Attack');
      P.fx = (L.x - P.x) / (dl || 1);
      P.fy = (L.y - P.y) / (dl || 1);
      hurtBoss(w, spec.dmg, h, L.x, L.y, '#bfdbfe');
      w.events.push({ type: 'shake', mag: 3 });
    } else {
      setAnim(P, 'Shoot');
      const kind = h.role === 'tracker' ? 'flame' : h.role === 'status' ? 'shadow' : 'shock';
      fire(w, P, { x: L.x + (rand() - 0.5) * 30, y: L.y - 30 + (rand() - 0.5) * 30 }, kind, h, spec.dmg);
    }
  }
}

function updateTrainer(w: World, h: Hunter, cmd: PlayerCommand | null, dt: number): void {
  const T = h.trainer;
  physics(w, T, dt);
  if (T.ko) {
    T.down -= dt;
    T.moving = false;
    if (T.down <= 0) {
      T.ko = false;
      T.hp = T.maxHp * 0.5;
      T.invuln = 2;
      w.events.push({ type: 'text', x: T.x, y: T.y - 70, text: 'BACK UP!', color: '#86efac' });
    }
    return;
  }
  if (cmd) {
    if (w.dash.t > 0) {
      w.dash.t -= dt;
      moveUnit(w, T, w.dash.dx, w.dash.dy, 640, dt);
      if (Math.random() < 0.6) w.events.push({ type: 'burst', x: T.x, y: T.y, color: '#fef9c3', n: 1, speed: 30 });
    } else moveUnit(w, T, cmd.mx, cmd.my, PLAYER_SPEED, dt);
  } else if (h.brain) {
    const a = thinkAlly(w, h, dt, rand);
    moveUnit(w, T, a.move.x, a.move.y, ALLY_SPEED * a.speed, dt);
    if (a.skill === 'taunt') {
      w.boss.taunt = 4;
      w.boss.taunter = h;
      setAnim(h.partner, 'Charge');
      w.events.push({ type: 'text', x: h.partner.x, y: h.partner.y - 70, text: 'Snorlax used BLOCK!', color: '#93c5fd' });
      w.events.push({ type: 'ring', x: h.partner.x, y: h.partner.y, color: '#60a5fa', r: 90 });
    } else if (a.skill === 'cloud') {
      w.clouds.push({ x: a.at.x, y: a.at.y, r: 130, t: 0, dur: 6 });
      setAnim(h.partner, 'Charge');
      w.events.push({ type: 'text', x: h.partner.x, y: h.partner.y - 70, text: 'Gengar used TOXIC CLOUD!', color: '#d8b4fe' });
    }
  }
  if (T.moving) T.step += dt * (w.dash.t > 0 && cmd ? 14 : 7);
  else T.step = 0;
}

// ------------------------------------------------------------------------------------------------- step

export function endGame(w: World, o: World['outcome']): void {
  if (w.outcome) return;
  w.outcome = o;
  w.outcomeT = 0;
}

export function step(w: World, cmd: PlayerCommand, dt: number): void {
  if (w.outcome) {
    w.outcomeT += dt;
    return;
  }
  w.time += dt;
  w.events.length = 0;
  for (let i = 0; i < 4; i++) w.cds[i] = Math.max(0, w.cds[i] - dt);
  usePlayer(w, cmd);
  for (const h of w.hunters) {
    updateTrainer(w, h, h.isPlayer ? cmd : null, dt);
    updatePartner(w, h, dt);
  }

  updateBoss(w, dt);
  updateFire(w, dt);

  // telegraphs
  for (const t of w.tels) t.t += dt;
  const done = w.tels.filter((t) => t.t >= t.dur);
  w.tels = w.tels.filter((t) => t.t < t.dur);
  for (const t of done) resolveTel(w, t);

  // projectiles
  const L = w.boss;
  for (const p of w.projs) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
    if ((L.state === 'free' || L.state === 'windup') && Math.hypot(p.x - L.x, p.y - (L.y - 30)) < L.rad + p.r) {
      p.life = 0;
      if (p.kind === 'wave') {
        if (L.reflect > 0) {
          w.events.push({ type: 'text', x: L.x, y: L.y - 140, text: 'REFLECTED!', color: '#fde68a' });
          continue;
        }
        L.para = 7;
        w.events.push({ type: 'text', x: L.x, y: L.y - 140, text: 'PARALYZED! (slowed)', color: '#fde047' });
        w.events.push({ type: 'burst', x: p.x, y: p.y, color: '#fde047', n: 18, speed: 160 });
      } else {
        const color = p.kind === 'thunderbolt' || p.kind === 'shock' ? '#fde047' : p.kind === 'flame' ? '#fb923c' : '#c084fc';
        hurtBoss(w, p.dmg, p.owner, p.x, p.y, color);
        if (p.kind === 'thunderbolt') w.events.push({ type: 'shake', mag: 2 });
      }
    }
  }
  w.projs = w.projs.filter((p) => p.life > 0);

  // clouds poison it
  for (const c of w.clouds) {
    c.t += dt;
    if ((L.state === 'free' || L.state === 'windup') && dist(c, L) < c.r + L.rad) L.poison = Math.max(L.poison, 3);
  }
  w.clouds = w.clouds.filter((c) => c.t < c.dur);

  updateBalls(w, dt);

  for (const e of w.exposed) e.t -= dt;
  w.exposed = w.exposed.filter((e) => e.t > 0);
  w.prints = w.prints.filter((f) => w.time - f.t < 32);

  if (w.hunters.every((h) => h.partner.ko)) endGame(w, 'wiped');
}

/** Debug helper (dev builds only): drop the Legendary to the catch threshold (Ho-Oh: triggers the rebirth first). */
export function debugWeaken(w: World): void {
  const L = w.boss;
  L.immune = 0;
  L.reflect = 0;
  L.hp = Math.min(L.hp, L.maxHp * 0.2 + 1);
  hurtBoss(w, 1, w.player, L.x, L.y, '#fff');
}

/** Debug helper: set some floor on fire around the player. */
export function debugIgnite(w: World): void {
  const T = w.player.trainer;
  for (let i = 0; i < 6; i++) ignite(w, T.x + 120 + i * 64, T.y - 100);
}
