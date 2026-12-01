// Suicune's AI (a LegendInput). Fast on water, slow on land: it comes ashore to fight, retreats onto the lake to
// heal once it has taken a beating there, and when weak it runs across the water for the far-shore exit.

import type { Vec } from './map';
import { G, nearestWater, rng } from './map';
import { CATCH_FRAC, clamp, dist, norm } from './geom';
import { choose } from './lugia-ai';
import type { Hunter, LegendAttack, LegendCommand, LegendInput, Unit, World } from './types';

export class SuicuneAI implements LegendInput {
  private r: () => number;
  private mode: 'fight' | 'retreat' = 'fight';
  private landHp = -1;
  private landT = 0;
  private retreatT = 0;
  private retreatHp = 0;
  private pool: Vec | null = null;
  private center: Vec | null = null;
  private target: Hunter | null = null;
  private retarget = 0;
  private orbit = 1;
  private orbitFlip = 0;
  private wander: Vec | null = null;
  private lostT = 0;

  constructor(seed: number) {
    this.r = rng(seed ^ 0x5c1);
  }

  private lakeCenter(w: World): Vec {
    if (this.center) return this.center;
    let sx = 0;
    let sy = 0;
    let n = 0;
    const m = w.map;
    for (let i = 0; i < m.ground.length; i++)
      if (m.ground[i] === G.WATER) {
        sx += ((i % m.cols) + 0.5) * 64;
        sy += (Math.floor(i / m.cols) + 0.5) * 64;
        n++;
      }
    this.center = n ? { x: sx / n, y: sy / n } : { x: m.w / 2, y: m.h / 2 };
    return this.center;
  }

  /** a spot a little offshore from the nearest bit of lake */
  private pickPool(w: World): Vec {
    const L = w.boss;
    const c = this.lakeCenter(w);
    const nw = nearestWater(w.map, L) ?? c;
    const d = norm(c.x - nw.x, c.y - nw.y);
    return { x: nw.x + d.x * (170 + this.r() * 90), y: nw.y + d.y * (170 + this.r() * 90) };
  }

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

    if (!L.aggro && (closest.d < 520 || w.time - L.lastHitT < 1)) L.aggro = true;
    if (L.aggro && closest.d > 1000) {
      this.lostT += dt;
      if (this.lostT > 6) {
        L.aggro = false;
        this.lostT = 0;
      }
    } else this.lostT = 0;

    // ---- flee: straight for the far-shore exit, across the water
    if (L.canEscape && frac <= CATCH_FRAC) {
      L.fleeing = true;
      const exit = w.map.exits?.[0] ?? { x: L.x, y: -100 };
      let mv = norm(exit.x - L.x, exit.y - L.y);
      // on land, a hunter in the way makes it swerve a little
      if (!L.onWater && closest.u && closest.d < 160) {
        const away = norm(L.x - closest.u.x, L.y - closest.u.y);
        mv = norm(mv.x + away.x * 0.6, mv.y + away.y * 0.6);
      }
      let attack: LegendAttack | null = null;
      let aim: Vec = { x: L.x, y: L.y };
      if (closest.u && closest.d < 380 && ready('aurora')) {
        attack = 'aurora';
        aim = { x: closest.u.x, y: closest.u.y };
      } else if (closest.u && closest.d < 460 && ready('extrasensory') && r() < dt * 2) {
        attack = 'extrasensory';
        aim = { x: closest.u.x, y: closest.u.y };
      }
      return { move: mv, attack, aim };
    }

    if (!L.aggro) {
      if (!this.wander || dist(this.wander, L) < 60) {
        const c = this.lakeCenter(w);
        this.wander = r() < 0.5 ? { x: c.x + (r() - 0.5) * 1200, y: c.y + (r() - 0.5) * 600 } : w.map.open[Math.floor(r() * w.map.open.length)] ?? c;
      }
      const d = norm(this.wander.x - L.x, this.wander.y - L.y);
      return { move: { x: d.x * 0.7, y: d.y * 0.7 }, attack: null, aim: { x: L.x, y: L.y } };
    }

    // ---- target choice (taunt overrides)
    this.retarget -= dt;
    if (L.taunt > 0 && L.taunter && !L.taunter.partner.ko) this.target = L.taunter;
    else if (!this.target || this.retarget <= 0 || (this.target.trainer.ko && this.target.partner.ko)) {
      this.retarget = 5 + r() * 4;
      const pool = alive.length ? alive : w.hunters;
      this.target = r() < 0.4 && !w.player.trainer.ko ? w.player : pool[Math.floor(r() * pool.length)];
    }
    const T = this.target;
    const tu = !T.partner.ko && dist(T.partner, L) < dist(T.trainer, L) ? T.partner : T.trainer;
    const td = dist(tu, L);

    // ---- land / water rhythm
    if (this.mode === 'fight') {
      if (!L.onWater) {
        if (this.landHp < 0) {
          this.landHp = L.hp;
          this.landT = 0;
        }
        this.landT += dt;
        const beaten = (this.landHp - L.hp) / L.maxHp > 0.09;
        const crowded = near(200) >= 4 && r() < dt * 0.6;
        if (beaten || crowded || this.landT > 16) {
          this.mode = 'retreat';
          this.pool = this.pickPool(w);
          this.retreatT = 0;
          this.retreatHp = L.hp;
          this.landHp = -1;
          w.events.push({ type: 'text', x: L.x, y: L.y - 120, text: 'SUICUNE DASHES FOR THE LAKE!', color: '#67e8f9' });
        }
      } else this.landHp = -1;
    }
    if (this.mode === 'retreat') {
      if (L.onWater) this.retreatT += dt;
      const healed = (L.hp - this.retreatHp) / L.maxHp;
      if (healed > 0.06 || this.retreatT > 6.5) this.mode = 'fight';
      const p = this.pool!;
      const mv = norm(p.x - L.x, p.y - L.y);
      const arrived = dist(p, L) < 40;
      let attack: LegendAttack | null = null;
      let aim: Vec = { x: tu.x, y: tu.y };
      // covering fire from the water
      if (L.onWater && ready('hydropump') && td < 700 && r() < dt * 1.2) attack = 'hydropump';
      else if (!L.onWater && closest.u && closest.d < 330 && ready('aurora')) {
        attack = 'aurora';
        aim = { x: closest.u.x, y: closest.u.y };
      }
      return { move: arrived ? { x: 0, y: 0 } : mv, attack, aim };
    }

    // ---- fight: close in at ~240 and circle
    this.orbitFlip -= dt;
    if (this.orbitFlip <= 0) {
      this.orbitFlip = 2.5 + r() * 3;
      this.orbit = r() < 0.5 ? -1 : 1;
    }
    const to = norm(tu.x - L.x, tu.y - L.y);
    const radial = clamp((td - 230) / 110, -1, 1);
    const move = norm(to.x * radial - to.y * this.orbit * 0.8, to.y * radial + to.x * this.orbit * 0.8);
    let attack: LegendAttack | null = null;
    let aim: Vec = { x: tu.x, y: tu.y };
    const opts: [LegendAttack, number][] = [];
    if (ready('hydropump') && td > 150 && td < 700) opts.push(['hydropump', 3.5]);
    if (ready('aurora') && td < 400) opts.push(['aurora', 3]);
    if (ready('extrasensory') && td < 480) opts.push(['extrasensory', 3]);
    if (ready('mirrorcoat') && w.time - L.lastHitT < 0.6 && near(420) >= 2 && frac < 0.9) opts.push(['mirrorcoat', 2.2]);
    if (opts.length && r() < dt * (1.7 + (1 - frac) * 1.2)) {
      attack = choose(r, opts);
      if (attack === 'extrasensory') aim = { x: tu.x + tu.fx * 40, y: tu.y + tu.fy * 40 };
    }
    return { move, attack, aim };
  }
}
