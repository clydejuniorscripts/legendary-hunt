// Per-Legendary data: stats, move table (telegraph shapes + numbers) and the map each hunt is played on.
// The sim reads only this table, so adding a Legendary is data + an AI (LegendInput) + a map generator.

import type { MapKind } from './map';
import type { LegendAttack, LegendId, TelShape } from './types';

export interface AttackDef {
  shape: TelShape;
  /** telegraph seconds */
  dur: number;
  dmg: number;
  knock: number;
  cd: number;
  /** line length / cone radius */
  len?: number;
  /** line width / cone half-angle (radians) */
  wid?: number;
  r0?: number;
  r1?: number;
  /** circle attacks land at the aim point, at most this far away */
  reach?: number;
  /** seconds of Aurora Beam slow on everyone hit */
  slow?: number;
  /** leaves burning ground along the line (Sacred Fire) */
  ignite?: boolean;
  /** red (damage) or blue (push) telegraph */
  color: 'red' | 'blue' | 'gold';
  label: string;
}

export interface LegendDef {
  id: LegendId;
  name: string;
  map: MapKind;
  mapName: string;
  twist: string[];
  difficulty: number;
  hp: number;
  /** move speeds: calm wander, fighting, fleeing; Suicune multiplies by land/water */
  speed: { calm: number; aggro: number; flee: number };
  landMul: number;
  waterMul: number;
  /** % of max HP healed per second on water (Suicune) */
  waterHeal: number;
  /** times it revives at the catch threshold (Ho-Oh) */
  revives: number;
  flies: boolean;
  scale: number;
  /** sprite lift above its shadow */
  hover: number;
  rad: number;
  glow: string;
  attacks: Partial<Record<LegendAttack, AttackDef>>;
  /** colour of the catch window banner etc. */
  color: string;
}

export const LEGENDS: Record<LegendId, LegendDef> = {
  lugia: {
    id: 'lugia', name: 'LUGIA', map: 'forest', mapName: 'Ilex-style Misty Forest',
    twist: ['Track it through the fog by its glowing', 'footprints. It flies off the map edge when weak.'],
    difficulty: 2, hp: 18000, speed: { calm: 85, aggro: 120, flee: 100 }, landMul: 1, waterMul: 1, waterHeal: 0, revives: 0,
    flies: true, scale: 2.6, hover: 62, rad: 46, glow: '#60a5fa', color: '#93c5fd',
    attacks: {
      aeroblast: { shape: 'line', dur: 1.35, dmg: 120, knock: 160, cd: 4.5, len: 760, wid: 100, color: 'red', label: 'Aeroblast' },
      hydro: { shape: 'ring', dur: 1.15, dmg: 80, knock: 200, cd: 5.5, r0: 115, r1: 300, color: 'red', label: 'Hydro Pump' },
      gust: { shape: 'circle', dur: 0.95, dmg: 50, knock: 420, cd: 2.6, r1: 135, reach: 440, color: 'red', label: 'Gust' },
      whirlwind: { shape: 'circle', dur: 1.5, dmg: 14, knock: 520, cd: 14, r1: 470, color: 'blue', label: 'Whirlwind' },
    },
  },
  suicune: {
    id: 'suicune', name: 'SUICUNE', map: 'lake', mapName: 'Lake of Rage',
    twist: ['Runs across water and heals there. Corner', 'it on land - it is slow out of the lake.'],
    difficulty: 3, hp: 15000, speed: { calm: 110, aggro: 150, flee: 150 }, landMul: 0.72, waterMul: 1.6, waterHeal: 0.009, revives: 0,
    flies: false, scale: 2.2, hover: 0, rad: 40, glow: '#67e8f9', color: '#67e8f9',
    attacks: {
      hydropump: { shape: 'line', dur: 1.2, dmg: 105, knock: 260, cd: 4.6, len: 700, wid: 92, color: 'red', label: 'Hydro Pump' },
      aurora: { shape: 'cone', dur: 1.05, dmg: 60, knock: 120, cd: 5.2, len: 430, wid: 0.5, slow: 3.5, color: 'red', label: 'Aurora Beam' },
      mirrorcoat: { shape: 'self', dur: 0.55, dmg: 0, knock: 0, cd: 13, color: 'gold', label: 'Mirror Coat' },
      extrasensory: { shape: 'circle', dur: 0.85, dmg: 62, knock: 300, cd: 3.0, r1: 125, reach: 470, color: 'red', label: 'Extrasensory' },
    },
  },
  hooh: {
    id: 'hooh', name: 'HO-OH', map: 'tower', mapName: 'Burned Tower',
    twist: ['Sacred Fire sets the floor ablaze. It is', 'reborn once at 25% - catch it the second time.'],
    difficulty: 4, hp: 13000, speed: { calm: 90, aggro: 125, flee: 105 }, landMul: 1, waterMul: 1, waterHeal: 0, revives: 1,
    flies: true, scale: 1.9, hover: 58, rad: 46, glow: '#fb923c', color: '#fdba74',
    attacks: {
      sacredfire: { shape: 'line', dur: 1.3, dmg: 85, knock: 150, cd: 4.8, len: 700, wid: 96, ignite: true, color: 'red', label: 'Sacred Fire' },
      bravebird: { shape: 'line', dur: 1.25, dmg: 110, knock: 380, cd: 7.5, len: 640, wid: 112, color: 'red', label: 'Brave Bird' },
      sunnyday: { shape: 'self', dur: 0.8, dmg: 0, knock: 0, cd: 24, color: 'gold', label: 'Sunny Day' },
      whirlwind: { shape: 'circle', dur: 1.45, dmg: 14, knock: 560, cd: 12, r1: 430, color: 'blue', label: 'Whirlwind' },
    },
  },
};

export const LEGEND_ORDER: LegendId[] = ['lugia', 'suicune', 'hooh'];
