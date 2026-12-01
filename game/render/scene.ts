// World rendering: ground baked from HGSS tiles, y-sorted props and units, the Legendary, telegraphs, burning
// ground, fog of war and the per-map mood (forest mist, lake haze, tower smoke).

import { dirFrom, drawPmd, drawTrainer, facingFrom, frameAt, sprite } from '../../shared/pmd';
import type { AnimKey } from '../../shared/pmd';
import { LEGENDS } from '../sim/legends';
import type { HuntMap, Prop } from '../sim/map';
import { CELL, G, isWater, rng } from '../sim/map';
import { VISION, bossVisible, windowOpen } from '../sim/geom';
import type { Hunter, Partner, Telegraph, Unit, World } from '../sim/types';
import type { Fx } from './fx';
import { drawAutotile, drawPiece, drawProp, drawSub } from './tiles';

export const VW = 960;
export const VH = 540;

const LOOP: Record<string, boolean> = { Idle: true, Walk: true, Charge: true };
const PSCALE: Record<string, number> = { pikachu: 1.6, houndoom: 1.6, gengar: 1.8, snorlax: 2.0 };

interface Mood {
  fog: string;
  tint: string;
  vignette: number;
  mist: number;
  mistColor: string;
}

const MOOD: Record<HuntMap['kind'], Mood> = {
  forest: { fog: 'rgba(10,18,30,0.52)', tint: 'rgba(70,40,90,0.06)', vignette: 0.32, mist: 0.12, mistColor: '200,215,230' },
  lake: { fog: 'rgba(12,20,36,0.46)', tint: 'rgba(40,60,110,0.05)', vignette: 0.28, mist: 0.1, mistColor: '210,225,240' },
  tower: { fog: 'rgba(18,10,8,0.5)', tint: 'rgba(120,50,10,0.07)', vignette: 0.36, mist: 0.07, mistColor: '90,70,60' },
};

// ------------------------------------------------------------------------------------------- ground

export interface Ground {
  canvas: HTMLCanvasElement;
  mini: HTMLCanvasElement;
  map: HuntMap;
}

function cv(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  return [c, g];
}

export function buildGround(m: HuntMap): Ground {
  const [c, g] = cv(m.w, m.h);
  const r = rng(m.seed ^ 0x77);
  const at = (cx: number, cy: number) => (cx < 0 || cy < 0 || cx >= m.cols || cy >= m.rows ? -1 : m.ground[cy * m.cols + cx]);
  if (m.kind === 'tower') {
    for (let cy = 0; cy < m.rows; cy++)
      for (let cx = 0; cx < m.cols; cx++) {
        const wall = at(cx, cy) === G.WALL;
        drawPiece(g, wall ? 'fill_brick' : 'fill_plank', cx * CELL, cy * CELL);
      }
    // smoke-stained boards: darken the floor towards brown
    g.save();
    g.globalCompositeOperation = 'multiply';
    g.fillStyle = '#9c7a62';
    g.fillRect(0, 0, m.w, m.h);
    g.restore();
    // scorch marks: clusters of small charred blotches with ember-red boards showing through
    for (const s of m.scorch) {
      for (let k = 0; k < 3; k++) {
        const x = s.x + (r() - 0.5) * s.r;
        const y = s.y + (r() - 0.5) * s.r * 0.6;
        const rr = s.r * (0.3 + r() * 0.3);
        g.save();
        g.beginPath();
        g.ellipse(x, y, rr, rr * 0.65, r() * 3, 0, Math.PI * 2);
        g.clip();
        g.globalAlpha = 0.35;
        for (let yy = Math.floor((y - rr) / 64) * 64; yy < y + rr; yy += 64)
          for (let xx = Math.floor((x - rr) / 64) * 64; xx < x + rr; xx += 64) drawPiece(g, 'fill_ember', xx, yy);
        g.restore();
        const grd = g.createRadialGradient(x, y, rr * 0.1, x, y, rr);
        grd.addColorStop(0, 'rgba(12,6,3,0.6)');
        grd.addColorStop(0.7, 'rgba(25,12,5,0.25)');
        grd.addColorStop(1, 'rgba(25,12,5,0)');
        g.fillStyle = grd;
        g.beginPath();
        g.ellipse(x, y, rr, rr * 0.65, 0, 0, Math.PI * 2);
        g.fill();
      }
    }
    for (const d of m.decor) drawPiece(g, d.sprite, d.x, d.y, true);
    // wall faces: a lit top lip and a shadow cast on the floor below
    for (let cy = 0; cy < m.rows; cy++)
      for (let cx = 0; cx < m.cols; cx++) {
        if (at(cx, cy) !== G.WALL) continue;
        g.fillStyle = 'rgba(0,0,0,0.25)';
        g.fillRect(cx * CELL, cy * CELL, CELL, CELL);
        if (at(cx, cy + 1) === G.FLOOR) {
          g.fillStyle = 'rgba(160,110,80,0.35)';
          g.fillRect(cx * CELL, cy * CELL + CELL - 8, CELL, 4);
          const sh = g.createLinearGradient(0, (cy + 1) * CELL, 0, (cy + 1) * CELL + 40);
          sh.addColorStop(0, 'rgba(0,0,0,0.45)');
          sh.addColorStop(1, 'rgba(0,0,0,0)');
          g.fillStyle = sh;
          g.fillRect(cx * CELL, (cy + 1) * CELL, CELL, 40);
        }
        if (at(cx + 1, cy) === G.FLOOR) {
          const sh = g.createLinearGradient((cx + 1) * CELL, 0, (cx + 1) * CELL + 24, 0);
          sh.addColorStop(0, 'rgba(0,0,0,0.35)');
          sh.addColorStop(1, 'rgba(0,0,0,0)');
          g.fillStyle = sh;
          g.fillRect((cx + 1) * CELL, cy * CELL, 24, CELL);
        }
        if (at(cx - 1, cy) === G.FLOOR) {
          const sh = g.createLinearGradient(cx * CELL, 0, cx * CELL - 24, 0);
          sh.addColorStop(0, 'rgba(0,0,0,0.35)');
          sh.addColorStop(1, 'rgba(0,0,0,0)');
          g.fillStyle = sh;
          g.fillRect(cx * CELL - 24, cy * CELL, 24, CELL);
        }
      }
    // daylight through the broken roof (the exit)
    const ex = m.exits![0];
    const lg = g.createRadialGradient(ex.x, 220, 20, ex.x, 220, 260);
    lg.addColorStop(0, 'rgba(255,236,190,0.28)');
    lg.addColorStop(1, 'rgba(255,236,190,0)');
    g.fillStyle = lg;
    g.fillRect(ex.x - 260, 0, 520, 480);
  } else {
    // HGSS route grass, mostly plain with a few speckled tiles
    for (let y = 0; y < m.h; y += 32)
      for (let x = 0; x < m.w; x += 32) {
        const k = r();
        drawPiece(g, k < 0.86 ? 'grass_0' : k < 0.95 ? 'grass_1' : 'grass_2', x, y);
      }
    drawAutotile(g, 'at_sand', 'fill_sand', m.cols, m.rows, CELL, (x, y) => at(x, y) === G.PATH);
    drawAutotile(g, 'at_tall', 'fill_tall', m.cols, m.rows, CELL, (x, y) => at(x, y) === G.TALL);
    for (const d of m.decor) if (d.sprite !== 'lilies' && d.sprite !== 'boulder_g') drawPiece(g, d.sprite, d.x, d.y);
    drawAutotile(g, 'at_pond', 'fill_pond', m.cols, m.rows, CELL, (x, y) => at(x, y) === G.WATER);
    for (const d of m.decor) if (d.sprite === 'lilies' || d.sprite === 'boulder_g') drawPiece(g, d.sprite, d.x, d.y);
  }
  const [mini, mg] = cv(180, 135);
  mg.imageSmoothingEnabled = true;
  mg.drawImage(c, 0, 0, 180, 135);
  mg.fillStyle = m.kind === 'tower' ? 'rgba(30,15,8,0.85)' : 'rgba(16,50,26,0.85)';
  for (const p of m.props) if (p.tall) mg.fillRect((p.x / m.w) * 180 - 2, (p.y / m.h) * 135 - 3, 4, 3);
  return { canvas: c, mini, map: m };
}

// ------------------------------------------------------------------------------------------- props

function drawPillar(ctx: CanvasRenderingContext2D, x: number, y: number, t: number): void {
  // a charred wooden post: dark trunk, cracked top, ember glow in the cracks
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(x + 6, y - 2, 34, 12, 0, 0, Math.PI * 2);
  ctx.fill();
  const w = 44;
  const h = 150;
  const g = ctx.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
  g.addColorStop(0, '#1c120d');
  g.addColorStop(0.35, '#3b2619');
  g.addColorStop(0.6, '#2a1a11');
  g.addColorStop(1, '#120b08');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(x - w / 2, y);
  ctx.lineTo(x - w / 2, y - h + 18);
  ctx.lineTo(x - 10, y - h + 4);
  ctx.lineTo(x - 2, y - h + 20);
  ctx.lineTo(x + 8, y - h);
  ctx.lineTo(x + w / 2, y - h + 14);
  ctx.lineTo(x + w / 2, y);
  ctx.closePath();
  ctx.fill();
  // plank lines + bands
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 2;
  for (const k of [-8, 8]) {
    ctx.beginPath();
    ctx.moveTo(x + k, y - 4);
    ctx.lineTo(x + k, y - h + 22);
    ctx.stroke();
  }
  ctx.fillStyle = '#4a3020';
  ctx.fillRect(x - w / 2 - 2, y - 26, w + 4, 8);
  ctx.fillRect(x - w / 2 - 2, y - h + 40, w + 4, 7);
  const glow = 0.45 + 0.35 * Math.sin(t * 3 + x * 0.01);
  ctx.fillStyle = `rgba(251,146,60,${glow})`;
  ctx.fillRect(x - 4, y - h + 18, 3, 26);
  ctx.fillRect(x + 12, y - 70, 2, 18);
  ctx.fillStyle = `rgba(254,215,170,${glow * 0.8})`;
  ctx.fillRect(x - 3, y - h + 22, 1, 14);
}

function drawPropAt(ctx: CanvasRenderingContext2D, p: Prop, t: number): void {
  if (p.sprite === 'pillar') drawPillar(ctx, p.x, p.y, t);
  else {
    if (!p.tall) {
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y - 4, 26, 8, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    drawProp(ctx, p.sprite, p.x, p.y, !!p.dark);
  }
}

// ------------------------------------------------------------------------------------------- units

function shadow(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, a = 0.35): void {
  ctx.fillStyle = `rgba(0,0,0,${a})`;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, rx * 0.4, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawPartner(ctx: CanvasRenderingContext2D, p: Partner, t: number): void {
  const e = sprite(p.species);
  shadow(ctx, p.x, p.y + 2, p.rad + 2);
  if (!e) {
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(p.x, p.y - 12, 12, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const key = p.anim as AnimKey;
  const sheet = e.anims[key] ?? e.anims.Idle!;
  const frame = frameAt(sheet, p.animT, LOOP[key] ?? false);
  const blink = p.invuln > 0 && !p.ko && Math.floor(t * 20) % 2 === 0;
  const sc = PSCALE[p.species] ?? 2;
  drawPmd(ctx, e, key, dirFrom(p.fx, p.fy), frame, p.x, p.y - 6 * sc, { scale: sc, flash: p.flash, alpha: p.ko ? 0.75 : blink ? 0.5 : 1 });
  if (p.slow > 0 && !p.ko) frost(ctx, p.x, p.y - 20, t);
}

function frost(ctx: CanvasRenderingContext2D, x: number, y: number, t: number): void {
  ctx.fillStyle = 'rgba(186,230,253,0.85)';
  for (let i = 0; i < 3; i++) {
    const a = t * 2 + i * 2.1;
    ctx.fillRect(x + Math.cos(a) * 14 - 1.5, y + Math.sin(a) * 8 - 1.5, 3, 3);
  }
}

function drawTrainerUnit(ctx: CanvasRenderingContext2D, h: Hunter, t: number): void {
  const T = h.trainer;
  shadow(ctx, T.x, T.y + 2, 11);
  if (h.isPlayer) {
    ctx.strokeStyle = 'rgba(250,204,21,0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(T.x, T.y + 2, 17, 7, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.save();
  if (T.ko) ctx.globalAlpha = 0.45;
  else if (T.invuln > 0 && Math.floor(t * 20) % 2 === 0) ctx.globalAlpha = 0.55;
  const step = T.moving ? Math.floor(T.step) % 4 : 0;
  drawTrainer(ctx, T.key, facingFrom(T.fx, T.fy), step, T.x, T.y + 8, 0.95);
  ctx.restore();
  if (T.slow > 0 && !T.ko) frost(ctx, T.x, T.y - 30, t);
  if (T.flash > 0.3) {
    ctx.fillStyle = `rgba(255,80,80,${T.flash * 0.5})`;
    ctx.beginPath();
    ctx.arc(T.x, T.y - 18, 16, 0, Math.PI * 2);
    ctx.fill();
  }
  if (T.ko) {
    ctx.font = '800 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fca5a5';
    ctx.fillText(`DOWN ${Math.ceil(T.down)}`, T.x, T.y - 48);
  }
}

function drawRevive(ctx: CanvasRenderingContext2D, p: Partner, t: number, isPlayerOwn: boolean): void {
  if (!p.ko) return;
  const pulse = 0.5 + 0.5 * Math.sin(t * 6);
  ctx.strokeStyle = `rgba(134,239,172,${0.35 + pulse * 0.3})`;
  ctx.setLineDash([5, 5]);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, 60, 26, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  if (p.revive > 0) {
    ctx.strokeStyle = '#86efac';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(p.x, p.y - 50, 14, -Math.PI / 2, -Math.PI / 2 + p.revive * Math.PI * 2);
    ctx.stroke();
  }
  ctx.font = '800 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#bbf7d0';
  ctx.fillText(isPlayerOwn ? 'STAND HERE TO REVIVE' : 'REVIVE', p.x, p.y + 40);
}

/** height of the Legendary's body above its shadow (for name plates, beams, balls) */
export function bossLift(w: World): number {
  const def = LEGENDS[w.boss.id];
  return def.flies ? def.hover + Math.sin(w.boss.bob * 2.2) * 6 : 10 * def.scale;
}

function drawBoss(ctx: CanvasRenderingContext2D, w: World, vis: boolean): void {
  const L = w.boss;
  if (L.state === 'inBall' || L.state === 'caught') return;
  const def = LEGENDS[L.id];
  const e = sprite(L.id);
  const lift = bossLift(w);
  if (!def.flies && L.onWater) {
    // running on the lake: spreading ripples instead of a shadow
    for (let i = 0; i < 3; i++) {
      const k = (w.time * 1.4 + i / 3) % 1;
      ctx.strokeStyle = `rgba(224,242,254,${0.55 * (1 - k)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(L.x, L.y + 8, 30 + k * 50, (30 + k * 50) * 0.38, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    shadow(ctx, L.x, L.y + 8, 40, 0.18);
  } else shadow(ctx, L.x, L.y + 6, def.flies ? 70 : 46, 0.4);
  if (!e) return;
  const key = L.anim as AnimKey;
  const sheet = e.anims[key] ?? e.anims.Idle!;
  const frame = frameAt(sheet, L.animT, LOOP[key] ?? false);
  const dir = dirFrom(L.fx, L.fy);
  const y = L.y - lift;
  ctx.save();
  if (L.immune > 0) {
    ctx.shadowColor = '#fdba74';
    ctx.shadowBlur = 40;
  } else if (L.reflect > 0) {
    ctx.shadowColor = Math.floor(w.time * 12) % 2 ? '#fef9c3' : '#a5f3fc';
    ctx.shadowBlur = 30;
  } else if (vis) {
    ctx.shadowColor = L.para > 0 ? '#fde047' : L.poison > 0 ? '#c084fc' : def.glow;
    ctx.shadowBlur = 18;
  }
  drawPmd(ctx, e, key, dir, frame, L.x, y, { scale: def.scale, flash: Math.max(L.flash * 0.45, L.immune > 0 ? 0.5 + 0.4 * Math.sin(w.time * 20) : 0) });
  ctx.restore();
  if (L.reflect > 0) {
    // Mirror Coat shimmer: a rotating prismatic shell
    const rr = 70 * def.scale * 0.5;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + w.time * 2;
      const hue = (i * 30 + w.time * 200) % 360;
      ctx.strokeStyle = `hsla(${hue},90%,80%,0.75)`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(L.x, y, rr, a, a + 0.35);
      ctx.stroke();
    }
  }
  if (L.state === 'windup') {
    const k = 0.5 + 0.5 * Math.sin(w.time * 30);
    ctx.fillStyle = `rgba(255,255,255,${0.25 + k * 0.35})`;
    ctx.beginPath();
    ctx.arc(L.x + L.fx * 30, y + 10 + L.fy * 20, 10 + k * 6, 0, Math.PI * 2);
    ctx.fill();
  }
  const ny = y - 50 * def.scale;
  // the boss bar already shows name/HP/status at the top, so skip the plate where it would sit under that HUD
  const m = ctx.getTransform();
  const underHud = m.f + (ny + 28) * m.d < ctx.canvas.height * 0.19;
  const noHud = import.meta.env.DEV && (window as unknown as { __lhNoHud?: boolean }).__lhNoHud;
  if (vis && !underHud && !noHud) {
    // small name plate + bar
    ctx.font = '800 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#0b0f17';
    ctx.strokeText(L.name, L.x, ny);
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(L.name, L.x, ny);
    ctx.fillStyle = '#0b0f17';
    ctx.fillRect(L.x - 36, ny + 5, 72, 6);
    ctx.fillStyle = windowOpen(w) ? '#facc15' : '#4ade80';
    ctx.fillRect(L.x - 35, ny + 6, 70 * (L.hp / L.maxHp), 4);
    let sx = L.x - 36;
    const tag = (s: string, c: string) => {
      ctx.font = '800 10px system-ui, sans-serif';
      const tw = ctx.measureText(s).width + 8;
      ctx.fillStyle = c;
      ctx.fillRect(sx, ny + 14, tw, 14);
      ctx.fillStyle = '#0b0f17';
      ctx.textAlign = 'left';
      ctx.fillText(s, sx + 4, ny + 25);
      ctx.textAlign = 'center';
      sx += tw + 3;
    };
    if (L.para > 0) tag('PAR', '#fde047');
    if (L.poison > 0) tag('PSN', '#c084fc');
    if (L.taunt > 0) tag('TAUNTED', '#93c5fd');
    if (L.stun > 0) tag('BLOCKED', '#e2e8f0');
    if (L.reflect > 0) tag('MIRROR COAT', '#fde68a');
    if (L.healing) tag('HEALING', '#67e8f9');
    if (L.immune > 0) tag('REBORN', '#fdba74');
  }
}

// ------------------------------------------------------------------------------------------- telegraphs

function telPath(ctx: CanvasRenderingContext2D, t: Telegraph, k: number): void {
  ctx.beginPath();
  if (t.shape === 'line') {
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.rotate(t.ang);
    ctx.rect(-40, -t.wid / 2, (t.len + 40) * k, t.wid);
    ctx.restore();
  } else if (t.shape === 'ring') {
    const r1 = t.r0 + (t.r1 - t.r0) * k;
    ctx.ellipse(t.x, t.y, r1, r1, 0, 0, Math.PI * 2);
    ctx.ellipse(t.x, t.y, t.r0, t.r0, 0, 0, Math.PI * 2, true);
  } else if (t.shape === 'cone') {
    ctx.moveTo(t.x, t.y);
    ctx.arc(t.x, t.y, Math.max(1, t.len * k), t.ang - t.wid, t.ang + t.wid);
    ctx.closePath();
  } else if (t.shape === 'circle') {
    ctx.ellipse(t.x, t.y, t.r1 * k, t.r1 * k, 0, 0, Math.PI * 2);
  }
}

function drawTelegraphs(ctx: CanvasRenderingContext2D, w: World, strong: boolean): void {
  const def = LEGENDS[w.boss.id];
  for (const t of w.tels) {
    if (t.shape === 'self') continue;
    const k = Math.min(1, t.t / t.dur);
    const pulse = 0.5 + 0.5 * Math.sin(w.time * (10 + k * 20));
    const kind = def.attacks[t.kind]?.color ?? 'red';
    const col = kind === 'blue' ? '147,197,253' : t.kind === 'sacredfire' ? '249,115,22' : '239,68,68';
    if (strong) {
      ctx.fillStyle = `rgba(${col},${0.14 + k * 0.1})`;
      telPath(ctx, t, 1);
      ctx.fill('evenodd');
      ctx.fillStyle = `rgba(${col},${0.22 + pulse * 0.08})`;
      telPath(ctx, t, k);
      ctx.fill('evenodd');
    }
    ctx.strokeStyle = `rgba(${col},${strong ? 0.95 : 0.6 + pulse * 0.3})`;
    ctx.lineWidth = strong ? 3 : 2;
    telPath(ctx, t, 1);
    ctx.stroke();
    if (strong && t.kind === 'bravebird') {
      // arrowheads along the dive
      ctx.fillStyle = `rgba(255,255,255,${0.35 + pulse * 0.3})`;
      for (let d = 80; d < t.len; d += 110) {
        const x = t.x + Math.cos(t.ang) * d;
        const y = t.y + Math.sin(t.ang) * d;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(t.ang);
        ctx.beginPath();
        ctx.moveTo(16, 0);
        ctx.lineTo(-8, -14);
        ctx.lineTo(-8, 14);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
  }
}

// ------------------------------------------------------------------------------------------- fire

function drawFire(ctx: CanvasRenderingContext2D, w: World, sx: number, sy: number): void {
  const F = w.fire;
  const m = w.map;
  const cx0 = Math.max(0, Math.floor(sx / CELL));
  const cy0 = Math.max(0, Math.floor(sy / CELL));
  const cx1 = Math.min(m.cols - 1, Math.floor((sx + VW) / CELL) + 1);
  const cy1 = Math.min(m.rows - 1, Math.floor((sy + VH) / CELL) + 1);
  const t = w.time;
  for (let cy = cy0; cy <= cy1; cy++)
    for (let cx = cx0; cx <= cx1; cx++) {
      const i = cy * m.cols + cx;
      const x = cx * CELL;
      const y = cy * CELL;
      if (F.ash[i] > 0) {
        ctx.fillStyle = `rgba(20,12,10,${0.45 * Math.min(1, F.ash[i] / 2)})`;
        ctx.fillRect(x + 2, y + 2, CELL - 4, CELL - 4);
      }
      const b = F.burn[i];
      if (b <= 0) continue;
      const life = Math.min(1, b / 1.5, (15 - b) / 0.6 + 0.3);
      ctx.fillStyle = `rgba(120,30,5,${0.45 * life})`;
      ctx.beginPath();
      ctx.roundRect(x - 2, y - 2, CELL + 4, CELL + 4, 18);
      ctx.fill();
      const g = ctx.createRadialGradient(x + 32, y + 40, 4, x + 32, y + 36, 44);
      g.addColorStop(0, `rgba(253,224,71,${0.55 * life})`);
      g.addColorStop(0.5, `rgba(249,115,22,${0.4 * life})`);
      g.addColorStop(1, 'rgba(249,115,22,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - 12, y - 12, CELL + 24, CELL + 24);
      // flame tongues
      for (let k = 0; k < 4; k++) {
        const h = ((i * 73 + k * 31) % 17) / 17;
        const fx = x + 10 + k * 14 + Math.sin(t * 7 + i + k) * 3;
        const fh = (18 + h * 22 + Math.sin(t * 11 + k * 2 + i) * 6) * life;
        const base = y + 50 - (k % 2) * 14;
        ctx.fillStyle = k % 2 ? `rgba(253,186,116,${0.85 * life})` : `rgba(249,115,22,${0.9 * life})`;
        ctx.beginPath();
        ctx.moveTo(fx - 7, base);
        ctx.quadraticCurveTo(fx - 6, base - fh * 0.6, fx + Math.sin(t * 9 + k) * 4, base - fh);
        ctx.quadraticCurveTo(fx + 6, base - fh * 0.6, fx + 7, base);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = `rgba(254,240,138,${0.8 * life})`;
        ctx.beginPath();
        ctx.ellipse(fx, base - 4, 3, fh * 0.25, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
}

// ------------------------------------------------------------------------------------------- water glints

function drawWaterGlints(ctx: CanvasRenderingContext2D, w: World, sx: number, sy: number): void {
  const m = w.map;
  const cx0 = Math.max(0, Math.floor(sx / CELL));
  const cy0 = Math.max(0, Math.floor(sy / CELL));
  const cx1 = Math.min(m.cols - 1, Math.floor((sx + VW) / CELL));
  const cy1 = Math.min(m.rows - 1, Math.floor((sy + VH) / CELL));
  for (let cy = cy0; cy <= cy1; cy++)
    for (let cx = cx0; cx <= cx1; cx++) {
      const i = cy * m.cols + cx;
      if (m.ground[i] !== G.WATER) continue;
      // only well inside the lake, so the tiled shoreline stays clean
      if (!isWater(m, (cx - 0.5) * CELL, (cy + 0.5) * CELL) || !isWater(m, (cx + 1.5) * CELL, (cy + 0.5) * CELL)) continue;
      if (!isWater(m, (cx + 0.5) * CELL, (cy - 0.5) * CELL) || !isWater(m, (cx + 0.5) * CELL, (cy + 1.5) * CELL)) continue;
      const h = (i * 2654435761) >>> 0;
      const a = 0.5 + 0.5 * Math.sin(w.time * (1.2 + (h % 7) * 0.2) + (h % 100));
      if (a < 0.55) continue;
      const x = cx * CELL + (h % 40) + 6;
      const y = cy * CELL + ((h >> 8) % 44) + 8;
      ctx.fillStyle = `rgba(235,248,255,${(a - 0.55) * 1.6})`;
      ctx.fillRect(x, y, 10, 2);
      ctx.fillRect(x + 4, y - 2, 4, 2);
    }
}

// ------------------------------------------------------------------------------------------- projectiles, balls, clouds

function drawProjs(ctx: CanvasRenderingContext2D, w: World): void {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const p of w.projs) {
    const a = Math.atan2(p.vy, p.vx);
    if (p.kind === 'thunderbolt' || p.kind === 'shock') {
      const L = p.kind === 'thunderbolt' ? 46 : 22;
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = p.kind === 'thunderbolt' ? 4 : 2;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      for (let i = 1; i <= 5; i++) {
        const d = (L * i) / 5;
        const j = (Math.random() - 0.5) * 12;
        ctx.lineTo(p.x - Math.cos(a) * d - Math.sin(a) * j, p.y - Math.sin(a) * d + Math.cos(a) * j);
      }
      ctx.stroke();
      ctx.fillStyle = 'rgba(254,240,138,0.5)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.kind === 'wave') {
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(p.x - Math.cos(a) * i * 12, p.y - Math.sin(a) * i * 12, 8 + i * 3 + Math.sin(w.time * 30 + i) * 2, a - 1, a + 1);
        ctx.stroke();
      }
    } else {
      const c = p.kind === 'flame' ? ['rgba(251,146,60,0.9)', 'rgba(239,68,68,0.3)'] : ['rgba(192,132,252,0.9)', 'rgba(76,29,149,0.4)'];
      const g = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, p.r * 1.8);
      g.addColorStop(0, '#fff');
      g.addColorStop(0.3, c[0]);
      g.addColorStop(1, c[1]);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawBallAt(ctx: CanvasRenderingContext2D, x: number, y: number, rot: number, s = 1): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(s, s);
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#111827';
  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  ctx.arc(0, 0, 9, Math.PI, 0);
  ctx.fill();
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.arc(0, 0, 9, 0, Math.PI);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, 0, 9, 0, Math.PI * 2);
  ctx.moveTo(-9, 0);
  ctx.lineTo(9, 0);
  ctx.stroke();
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.arc(0, 0, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawBalls(ctx: CanvasRenderingContext2D, w: World, fx: Fx): void {
  for (const b of w.balls) {
    shadow(ctx, b.x, b.y + 4, 8, 0.4);
    if (b.state === 'fly' || b.state === 'bounce') drawBallAt(ctx, b.x, b.y - b.z, b.stateT * 18);
    else if (b.state === 'miss') {
      ctx.globalAlpha = Math.max(0, 1 - b.stateT / 0.6);
      drawBallAt(ctx, b.x, b.y, 0);
      ctx.globalAlpha = 1;
    } else if (b.state === 'shake') {
      const wob = fx.ballShake > 0 ? Math.sin((0.45 - fx.ballShake) * 28) * 0.5 * (fx.ballShake / 0.45) : 0;
      drawBallAt(ctx, b.x, b.y - 6, wob, 1.5);
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = i < b.shakes ? '#fde047' : 'rgba(255,255,255,0.25)';
        ctx.beginPath();
        ctx.arc(b.x - 16 + i * 16, b.y - 36, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (b.state === 'caught') {
      drawBallAt(ctx, b.x, b.y - 6, 0, 1.5);
      for (let i = 0; i < 3; i++) {
        const a = w.time * 3 + (i * Math.PI * 2) / 3;
        ctx.fillStyle = '#fde047';
        ctx.font = '900 16px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('★', b.x + Math.cos(a) * 26, b.y - 16 + Math.sin(a) * 12);
      }
    } else if (b.state === 'broke') {
      ctx.globalAlpha = Math.max(0, 1 - b.stateT / 0.5);
      drawBallAt(ctx, b.x - b.stateT * 60, b.y - 6 - b.stateT * 40, b.stateT * 10);
      drawBallAt(ctx, b.x + b.stateT * 60, b.y - 6 - b.stateT * 40, -b.stateT * 10);
      ctx.globalAlpha = 1;
    }
  }
}

function drawClouds(ctx: CanvasRenderingContext2D, w: World): void {
  for (const c of w.clouds) {
    const life = Math.min(1, c.t / 0.4, (c.dur - c.t) / 0.8);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + w.time * 0.4;
      const d = c.r * (0.25 + 0.45 * ((i * 37) % 10) / 10);
      const x = c.x + Math.cos(a) * d;
      const y = c.y + Math.sin(a) * d * 0.7;
      const rr = c.r * 0.45 + Math.sin(w.time * 2 + i) * 6;
      const g = ctx.createRadialGradient(x, y, 2, x, y, rr);
      g.addColorStop(0, `rgba(168,85,247,${0.32 * life})`);
      g.addColorStop(1, 'rgba(126,34,206,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, rr, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

// ------------------------------------------------------------------------------------------- footprints

function drawPrints(ctx: CanvasRenderingContext2D, w: World, cam: { x: number; y: number }): void {
  const tracker = w.hunters.find((h) => h.role === 'tracker')!;
  const alive = !tracker.partner.ko;
  const col = w.boss.id === 'hooh' ? ['251,146,60', '254,215,170'] : ['56,189,248', '186,230,253'];
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const f of w.prints) {
    if (f.x < cam.x - 20 || f.x > cam.x + VW + 20 || f.y < cam.y - 20 || f.y > cam.y + VH + 20) continue;
    const age = (w.time - f.t) / 32;
    const a = (1 - age) * (alive ? 0.9 : 0.12);
    if (a <= 0.02) continue;
    const pulse = 0.8 + 0.2 * Math.sin(w.time * 4 + f.t);
    ctx.fillStyle = `rgba(${col[0]},${a * 0.35 * pulse})`;
    ctx.beginPath();
    ctx.ellipse(f.x, f.y, 13, 7, f.ang, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(${col[1]},${a * pulse})`;
    ctx.beginPath();
    ctx.ellipse(f.x, f.y, 6, 3.5, f.ang, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// ------------------------------------------------------------------------------------------- fog + mist

const [fogC, fogG] = cv(VW / 2, VH / 2);
const mistSprite = (() => {
  const [c, g] = cv(256, 256);
  const grd = g.createRadialGradient(128, 128, 10, 128, 128, 128);
  grd.addColorStop(0, 'rgba(255,255,255,0.55)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  return c;
})();

function drawFog(ctx: CanvasRenderingContext2D, w: World, cam: { x: number; y: number }): void {
  const s = 0.5;
  fogG.globalCompositeOperation = 'source-over';
  fogG.clearRect(0, 0, fogC.width, fogC.height);
  fogG.fillStyle = MOOD[w.map.kind].fog;
  fogG.fillRect(0, 0, fogC.width, fogC.height);
  fogG.globalCompositeOperation = 'destination-out';
  const hole = (x: number, y: number, r: number, a = 1) => {
    const sx = (x - cam.x) * s;
    const sy = (y - cam.y) * s;
    const rr = r * s;
    if (sx < -rr || sy < -rr || sx > fogC.width + rr || sy > fogC.height + rr) return;
    const g = fogG.createRadialGradient(sx, sy, rr * 0.45, sx, sy, rr);
    g.addColorStop(0, `rgba(0,0,0,${a})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    fogG.fillStyle = g;
    fogG.beginPath();
    fogG.arc(sx, sy, rr, 0, Math.PI * 2);
    fogG.fill();
  };
  for (const h of w.hunters) {
    if (!h.trainer.ko) hole(h.trainer.x, h.trainer.y, h.isPlayer ? VISION + 30 : VISION, 1);
    if (!h.partner.ko) hole(h.partner.x, h.partner.y, VISION * 0.8, 0.9);
  }
  const L = w.boss;
  if (L.revealed > 0) hole(L.x, L.y - 40, 240, Math.min(1, L.revealed));
  for (const p of w.projs) hole(p.x, p.y, 70, 0.5);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(fogC, 0, 0, VW, VH);
  ctx.restore();
}

function drawMist(ctx: CanvasRenderingContext2D, w: World, cam: { x: number; y: number }): void {
  const mood = MOOD[w.map.kind];
  const t = w.time;
  ctx.save();
  ctx.globalAlpha = mood.mist;
  for (let i = 0; i < 9; i++) {
    const px = ((i * 397 + t * (12 + i * 3) - cam.x * 0.6) % (VW + 600) + VW + 600) % (VW + 600) - 300;
    const py = ((i * 211 - cam.y * 0.6) % (VH + 400) + VH + 400) % (VH + 400) - 200;
    ctx.drawImage(mistSprite, px - 200, py - 120, 520, 300);
  }
  ctx.restore();
  if (w.map.kind === 'tower') {
    // drifting embers
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 40; i++) {
      const h = (i * 2654435761) >>> 0;
      const sp = 20 + (h % 30);
      const x = ((h % VW) + Math.sin(t * 0.7 + i) * 30 - cam.x * 0.3) % VW;
      const y = (((h >> 10) % VH) - t * sp - cam.y * 0.3) % VH;
      const xx = (x + VW) % VW;
      const yy = (y + VH) % VH;
      ctx.fillStyle = `rgba(251,146,60,${0.35 + 0.3 * Math.sin(t * 5 + i)})`;
      ctx.fillRect(xx, yy, 2, 2);
    }
    ctx.restore();
  }
  ctx.fillStyle = mood.tint;
  ctx.fillRect(0, 0, VW, VH);
  if (w.fire.sun > 0) {
    ctx.fillStyle = `rgba(253,224,71,${Math.min(0.12, w.fire.sun * 0.03)})`;
    ctx.fillRect(0, 0, VW, VH);
  }
  const v = ctx.createRadialGradient(VW / 2, VH / 2, VH * 0.38, VW / 2, VH / 2, VW * 0.68);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, `rgba(0,0,0,${mood.vignette})`);
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, VW, VH);
}

// ------------------------------------------------------------------------------------------- scene

export interface Camera {
  x: number;
  y: number;
}

export function drawScene(ctx: CanvasRenderingContext2D, w: World, ground: Ground, cam: Camera, fx: Fx, aim: { x: number; y: number } | null, fog = true): void {
  const sx = Math.round(cam.x);
  const sy = Math.round(cam.y);
  ctx.fillStyle = w.map.kind === 'tower' ? '#140c08' : '#1d3b2a';
  ctx.fillRect(0, 0, VW, VH);
  const gx = Math.max(0, sx);
  const gy = Math.max(0, sy);
  const gw = Math.min(ground.map.w, sx + VW) - gx;
  const gh = Math.min(ground.map.h, sy + VH) - gy;
  if (gw > 0 && gh > 0) ctx.drawImage(ground.canvas, gx, gy, gw, gh, gx - sx, gy - sy, gw, gh);

  ctx.save();
  ctx.translate(-sx, -sy);
  if (w.map.kind === 'lake') drawWaterGlints(ctx, w, sx, sy);
  if (w.fire.count > 0 || w.map.kind === 'tower') drawFire(ctx, w, sx, sy);
  drawClouds(ctx, w);
  drawTelegraphs(ctx, w, true);
  for (const h of w.hunters) drawRevive(ctx, h.partner, w.time, h.isPlayer);

  // y-sorted props + units
  type D = { y: number; f: () => void };
  const list: D[] = [];
  for (const p of ground.map.props) {
    if (p.x < sx - 140 || p.x > sx + VW + 140 || p.y < sy - 20 || p.y > sy + VH + 220) continue;
    list.push({ y: p.y, f: () => drawPropAt(ctx, p, w.time) });
  }
  for (const h of w.hunters) {
    list.push({ y: h.trainer.y, f: () => drawTrainerUnit(ctx, h, w.time) });
    list.push({ y: h.partner.y, f: () => drawPartner(ctx, h.partner, w.time) });
  }
  const def = LEGENDS[w.boss.id];
  const vis = bossVisible(w);
  // a grounded Legendary sorts with everything else; fliers draw on top
  if (!def.flies) list.push({ y: w.boss.y, f: () => drawBoss(ctx, w, vis) });
  list.sort((a, b) => a.y - b.y);
  for (const d of list) d.f();

  drawBalls(ctx, w, fx);
  if (def.flies) drawBoss(ctx, w, vis);
  ctx.restore();

  if (fog) drawFog(ctx, w, { x: sx, y: sy });

  ctx.save();
  ctx.translate(-sx, -sy);
  drawTelegraphs(ctx, w, false);
  drawPrints(ctx, w, { x: sx, y: sy });
  drawProjs(ctx, w);
  fx.drawWorld(ctx);
  // throw arc preview when the catch window is open
  if (aim && windowOpen(w) && w.cds[3] <= 0 && !w.player.trainer.ko) {
    const T = w.player.trainer;
    const dx = aim.x - T.x;
    const dy = aim.y - T.y;
    const d = Math.min(420, Math.hypot(dx, dy));
    const a = Math.atan2(dy, dx);
    ctx.strokeStyle = 'rgba(250,204,21,0.55)';
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i <= 16; i++) {
      const k = i / 16;
      const x = T.x + Math.cos(a) * d * k;
      const y = T.y - 24 + Math.sin(a) * d * k - Math.sin(k * Math.PI) * 70;
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();

  drawMist(ctx, w, { x: sx, y: sy });
  fx.drawScreen(ctx, VW, VH);
}

export function isOnScreen(u: Unit, cam: Camera, pad = 0): boolean {
  return u.x > cam.x - pad && u.x < cam.x + VW + pad && u.y > cam.y - pad && u.y < cam.y + VH + pad;
}

export { drawBallAt, drawSub };
