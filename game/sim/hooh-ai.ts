// Ho-Oh's AI (a LegendInput). Fights like Lugia but sets the floor alight: Sacred Fire lines, Brave Bird dives
// through the team, Sunny Day when the fire is low, Whirlwind to push a crowd back into the flames.

import type { Vec } from './map';
import { FlyerAI, choose } from './lugia-ai';
import type { FightCtx } from './lugia-ai';
import type { LegendAttack } from './types';

export class HoOhAI extends FlyerAI {
  protected want = 270;

  protected pick(c: FightCtx): { attack: LegendAttack | null; aim: Vec } {
    const { w, tu, td, frac, near, ready, r, dt } = c;
    const aim: Vec = { x: tu.x, y: tu.y };
    const burning = w.fire.flammable ? w.fire.count / w.fire.flammable : 0;
    const opts: [LegendAttack, number][] = [];
    if (ready('sacredfire') && td > 140 && td < 700) opts.push(['sacredfire', 4 + (burning < 0.12 ? 2 : 0)]);
    if (ready('bravebird') && td > 200 && td < 620) opts.push(['bravebird', 2.5]);
    if (ready('sunnyday') && burning > 0.05 && w.fire.sun <= 0) opts.push(['sunnyday', 1.5]);
    if (ready('whirlwind') && (near(400) >= 3 || frac < 0.4)) opts.push(['whirlwind', 1.6]);
    if (!opts.length || r() > dt * (1.5 + (1 - frac) * 1.2)) return { attack: null, aim };
    const attack = choose(r, opts);
    // aim the dive / fire a little ahead of the target
    if (attack === 'bravebird' || attack === 'sacredfire') return { attack, aim: { x: tu.x + tu.fx * 30, y: tu.y + tu.fy * 30 } };
    return { attack, aim };
  }

  protected pickFlee(c: FightCtx): { attack: LegendAttack | null; aim: Vec } {
    const { w, near, closest, ready } = c;
    const L = w.boss;
    if (closest.u && closest.d < 420 && closest.d > 120 && ready('sacredfire')) return { attack: 'sacredfire', aim: { x: closest.u.x, y: closest.u.y } };
    if (near(380) >= 3 && ready('whirlwind')) return { attack: 'whirlwind', aim: { x: L.x, y: L.y } };
    return { attack: null, aim: { x: L.x, y: L.y } };
  }
}
