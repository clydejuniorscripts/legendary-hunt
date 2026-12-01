// Shared simulation types. Nothing here touches the DOM, so the sim can later run on a server / in lockstep.

import type { HuntMap, Vec } from './map';

export type LegendId = 'lugia' | 'suicune' | 'hooh';

export type Role = 'tracker' | 'tank' | 'status' | 'catcher';
export type PartnerSpecies = 'houndoom' | 'snorlax' | 'gengar' | 'pikachu';
export type Anim = 'Idle' | 'Walk' | 'Attack' | 'Shoot' | 'Charge' | 'Hurt' | 'Faint' | 'Hop';

export interface Unit {
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  ko: boolean;
  /** knockback velocity */
  kx: number;
  ky: number;
  /** seconds of invulnerability left (dash, revive) */
  invuln: number;
  /** 0..1 white hit flash (decays) */
  flash: number;
  /** last facing direction */
  fx: number;
  fy: number;
  moving: boolean;
  anim: Anim;
  animT: number;
  rad: number;
  /** seconds slowed (Aurora Beam) */
  slow: number;
}

export interface Partner extends Unit {
  species: PartnerSpecies;
  /** revive progress 0..1 while knocked out */
  revive: number;
  atkCd: number;
}

export interface Trainer extends Unit {
  key: string;
  /** seconds left knocked down (trainers get back up; partners need a revive) */
  down: number;
  step: number;
}

export interface Brain {
  /** telegraph id -> planned reaction */
  plans: Map<number, { at: number; ok: boolean }>;
  dodgeDir: Vec | null;
  dodgeUntil: number;
  skillCd: number;
  strafe: number;
  wander: Vec;
}

export interface Hunter {
  role: Role;
  name: string;
  color: string;
  isPlayer: boolean;
  trainer: Trainer;
  partner: Partner;
  brain: Brain | null;
  damage: number;
}

export type LegendAttack =
  | 'aeroblast' | 'hydro' | 'gust' | 'whirlwind'
  | 'hydropump' | 'aurora' | 'mirrorcoat' | 'extrasensory'
  | 'sacredfire' | 'bravebird' | 'sunnyday';

/** Area shape of a telegraph. 'self' has no area (buffs such as Mirror Coat / Sunny Day). */
export type TelShape = 'line' | 'ring' | 'circle' | 'cone' | 'self';

export interface LegendCommand {
  /** desired move direction, length 0..1 */
  move: Vec;
  attack: LegendAttack | null;
  /** world-space aim point for the attack */
  aim: Vec;
}

/** Anything that drives the Legendary: the AI now, a human (keyboard or network) later. */
export interface LegendInput {
  think(w: World, dt: number): LegendCommand;
}

export interface Legend {
  id: LegendId;
  name: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  state: 'free' | 'windup' | 'inBall' | 'escaped' | 'caught';
  /** seconds of paralysis (Thunder Wave): slower moves and windups */
  para: number;
  /** seconds poisoned (inside / after Gengar's cloud) */
  poison: number;
  poisonTick: number;
  /** seconds forced to target the taunter */
  taunt: number;
  taunter: Hunter | null;
  /** seconds stopped by a body block */
  stun: number;
  /** seconds visible to everyone (Whirlwind roar, flares) */
  revealed: number;
  /** seconds shown on the minimap (Houndoom's tracking) */
  tracked: number;
  /** per attack cooldowns */
  cds: Partial<Record<LegendAttack, number>>;
  /** global recovery after an attack */
  recover: number;
  flash: number;
  fx: number;
  fy: number;
  moving: boolean;
  anim: Anim;
  animT: number;
  footDist: number;
  footSide: number;
  /** can only leave the map once it is weak enough to flee */
  canEscape: boolean;
  fleeing: boolean;
  aggro: boolean;
  lastHitT: number;
  bob: number;
  rad: number;
  /** Mirror Coat: seconds of reflect shimmer left (hits bounce back) */
  reflect: number;
  /** Ho-Oh: has the one-time rebirth been used */
  reborn: boolean;
  /** seconds of damage immunity (rebirth) */
  immune: number;
  /** Suicune: standing on water (fast, heals) */
  onWater: boolean;
  healing: boolean;
  /** seconds before Snorlax can body-block again */
  blockCd: number;
  /** Brave Bird dash in progress */
  dash: { t: number; dur: number; sx: number; sy: number; tx: number; ty: number } | null;
}

export interface Telegraph {
  id: number;
  kind: LegendAttack;
  shape: TelShape;
  x: number;
  y: number;
  ang: number;
  len: number;
  wid: number;
  r0: number;
  r1: number;
  t: number;
  dur: number;
  dmg: number;
  knock: number;
}

/** Burning ground (Ho-Oh). One entry per map cell. */
export interface FireGrid {
  /** seconds of burning left (0 = not burning) */
  burn: Float32Array;
  /** seconds of ash left (can't re-ignite) */
  ash: Float32Array;
  count: number;
  flammable: number;
  tick: number;
  /** Sunny Day seconds left */
  sun: number;
}

export type ProjKind = 'thunderbolt' | 'shock' | 'wave' | 'flame' | 'shadow';

export interface Proj {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  dmg: number;
  kind: ProjKind;
  owner: Hunter;
  r: number;
}

export interface Ball {
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  x: number;
  y: number;
  /** arc height */
  z: number;
  t: number;
  dur: number;
  state: 'fly' | 'bounce' | 'miss' | 'shake' | 'broke' | 'caught';
  stateT: number;
  shakes: number;
  chance: number;
  dead: boolean;
}

export interface Cloud {
  x: number;
  y: number;
  r: number;
  t: number;
  dur: number;
}

export interface Footprint {
  x: number;
  y: number;
  t: number;
  ang: number;
}

export type GameEvent =
  | { type: 'dmg'; x: number; y: number; amount: number; color: string; big?: boolean }
  | { type: 'shake'; mag: number }
  | { type: 'burst'; x: number; y: number; color: string; n: number; speed: number }
  | { type: 'text'; x: number; y: number; text: string; color: string }
  | { type: 'banner'; text: string; color: string }
  | { type: 'ring'; x: number; y: number; color: string; r: number }
  | { type: 'ballShake'; n: number }
  | { type: 'flash'; color: string; dur: number }
  | { type: 'release'; kind: LegendAttack; x: number; y: number; ang: number; len: number };

export interface PlayerCommand {
  /** movement axis, each -1..1 */
  mx: number;
  my: number;
  aim: Vec;
  /** ability slots pressed this frame (0 Thunderbolt, 1 Quick Attack, 2 Thunder Wave, 3 Ball) */
  use: number[];
}

export type Outcome = 'caught' | 'escaped' | 'wiped';

export interface World {
  map: HuntMap;
  time: number;
  hunters: Hunter[];
  player: Hunter;
  boss: Legend;
  bossInput: LegendInput;
  fire: FireGrid;
  tels: Telegraph[];
  nextTelId: number;
  projs: Proj[];
  balls: Ball[];
  clouds: Cloud[];
  prints: Footprint[];
  events: GameEvent[];
  /** player ability cooldowns (seconds left) and max */
  cds: number[];
  cdMax: number[];
  dash: { t: number; dx: number; dy: number };
  /** Whirlwind exposes hunters on Lugia's side: positions + seconds left */
  exposed: { x: number; y: number; t: number }[];
  stats: { ballsThrown: number; teamDamage: number; playerDamage: number; partnersRevived: number };
  outcome: Outcome | null;
  outcomeT: number;
  fleeAnnounced: boolean;
  windowAnnounced: boolean;
}
