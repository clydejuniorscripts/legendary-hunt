// HUD: boss bar, catch-window line, role cards, ability bar, minimap, off-screen tracker arrow, banners.

import { img, sprite } from '../../shared/pmd';
import { CATCH_FRAC, bossVisible, catchChance, windowOpen } from '../sim/geom';
import { LEGENDS } from '../sim/legends';
import type { World } from '../sim/types';
import { ABILITIES } from '../sim/world';
import type { Fx } from './fx';
import type { Camera, Ground } from './scene';
import { VH, VW, drawBallAt } from './scene';

const FONT = 'system-ui, -apple-system, Segoe UI, sans-serif';

export function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'center', weight = 900): void {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(3, size / 4);
  ctx.strokeStyle = 'rgba(5,8,14,0.95)';
  ctx.strokeText(s, x, y);
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
}

function panel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, border: string, lw = 2): void {
  ctx.fillStyle = 'rgba(12,18,30,0.82)';
  ctx.strokeStyle = border;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 7);
  ctx.fill();
  ctx.stroke();
}

function bar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, k: number, color: string): void {
  ctx.fillStyle = '#0b0f17';
  ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
  ctx.fillStyle = '#1f2937';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, Math.max(0, Math.min(1, k)) * w, h);
}

function hpColor(k: number): string {
  return k > 0.5 ? '#4ade80' : k > 0.25 ? '#facc15' : '#ef4444';
}

export function fmtTime(t: number): string {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function drawHud(ctx: CanvasRenderingContext2D, w: World, ground: Ground, cam: Camera, fx: Fx): void {
  const L = w.boss;
  const frac = L.hp / L.maxHp;
  const win = windowOpen(w);
  const def = LEGENDS[L.id];

  // ---- boss bar
  const bw = 480;
  const bx = (VW - bw) / 2;
  text(ctx, `${L.name}  -  Wild (AI)`, VW / 2, 26, 18, '#f8fafc');
  ctx.fillStyle = '#0b0f17';
  ctx.beginPath();
  ctx.roundRect(bx - 4, 34, bw + 8, 24, 5);
  ctx.fill();
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(bx, 38, bw, 16);
  const g = ctx.createLinearGradient(0, 38, 0, 54);
  g.addColorStop(0, win ? '#fde047' : '#f87171');
  g.addColorStop(1, win ? '#ca8a04' : '#b91c1c');
  ctx.fillStyle = g;
  ctx.fillRect(bx, 38, bw * frac, 16);
  // 25% notch
  ctx.fillStyle = '#facc15';
  ctx.fillRect(bx + bw * CATCH_FRAC - 1, 34, 2, 24);
  text(ctx, `${Math.ceil(frac * 100)}%`, VW / 2, 52, 14, '#ffffff');
  let line = def.revives && !L.reborn ? 'REBORN AT 25%  -  CATCH IT THE SECOND TIME' : 'CATCH WINDOW OPENS AT 25%';
  let col = def.revives && !L.reborn ? '#fdba74' : '#f1f5f9';
  if (def.revives && !L.reborn) {
    // flame marker on the bar where the rebirth triggers
    ctx.fillStyle = '#fb923c';
    ctx.beginPath();
    ctx.moveTo(bx + bw * CATCH_FRAC, 22);
    ctx.quadraticCurveTo(bx + bw * CATCH_FRAC + 8, 30, bx + bw * CATCH_FRAC, 36);
    ctx.quadraticCurveTo(bx + bw * CATCH_FRAC - 8, 30, bx + bw * CATCH_FRAC, 22);
    ctx.fill();
  }
  if (L.immune > 0) {
    line = 'REBORN!  IT CANNOT BE HURT FOR A MOMENT';
    col = '#fdba74';
  } else if (L.reflect > 0) {
    line = 'MIRROR COAT!  HOLD FIRE - HITS BOUNCE BACK';
    col = Math.floor(w.time * 6) % 2 ? '#fef08a' : '#a5f3fc';
  } else if (L.healing) {
    line = `${L.name} IS HEALING ON THE WATER - HIT IT!`;
    col = '#67e8f9';
  }
  if (L.state === 'inBall') {
    const b = w.balls.find((x) => x.state === 'shake');
    line = `CATCHING${'.'.repeat(1 + (b?.shakes ?? 0))}  ${b?.shakes ?? 0} / 3`;
    col = '#fde047';
  } else if (L.state === 'caught' || L.state === 'escaped') {
    // the GOTCHA / escape banner says it all; don't keep urging more throws
    line = '';
  } else if (win) {
    const p = Math.round(catchChance(w) * 100);
    line = L.fleeing ? `${L.name} IS FLEEING!  THROW BALLS  -  catch ~${p}%` : `CATCH WINDOW OPEN  -  catch ~${p}%`;
    col = Math.floor(w.time * 3) % 2 ? '#fde047' : '#fb923c';
  }
  text(ctx, line, VW / 2, 86, win ? 22 : 20, col);

  // ---- timer + objective
  panel(ctx, 12, 10, 150, 50, 'rgba(148,163,184,0.5)', 1.5);
  text(ctx, fmtTime(w.time), 24, 42, 24, '#f8fafc', 'left');
  text(ctx, `Balls: ${w.stats.ballsThrown}`, 152, 30, 11, '#cbd5e1', 'right', 700);
  text(ctx, `Dmg: ${Math.round(w.stats.playerDamage)}`, 152, 48, 11, '#cbd5e1', 'right', 700);

  // ---- minimap
  drawMinimap(ctx, w, ground, cam);

  // ---- off-screen Legendary arrow (only while tracked / visible)
  const shown = bossVisible(w) || L.tracked > 0;
  if (shown && L.state !== 'inBall' && L.state !== 'caught') {
    const lx = L.x - cam.x;
    const ly = L.y - 60 - cam.y;
    if (lx < 0 || lx > VW || ly < 0 || ly > VH) {
      const cx = VW / 2;
      const cy = VH / 2;
      const a = Math.atan2(ly - cy, lx - cx);
      const ex = cx + Math.cos(a) * (VW / 2 - 40);
      const ey = cy + Math.sin(a) * (VH / 2 - 40);
      const px = Math.max(40, Math.min(VW - 40, ex));
      const py = Math.max(110, Math.min(VH - 160, ey));
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(a);
      ctx.fillStyle = L.fleeing ? '#fb923c' : '#7dd3fc';
      ctx.beginPath();
      ctx.moveTo(18, 0);
      ctx.lineTo(-10, -12);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-10, 12);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      const d = Math.hypot(L.x - w.player.trainer.x, L.y - w.player.trainer.y);
      text(ctx, `${L.name} ${Math.round(d / 10)}m`, px, py + 28, 11, L.fleeing ? '#fdba74' : '#bae6fd');
    }
  }

  drawRoleCards(ctx, w);
  drawAbilities(ctx, w);

  // ---- banner
  if (fx.banner) {
    const b = fx.banner;
    const a = Math.min(1, b.life / 0.5, (2.8 - b.life) / 0.2 + 0.2);
    ctx.globalAlpha = Math.max(0, a);
    const s = 1 + Math.max(0, (b.life - 2.5) * 0.6);
    ctx.save();
    ctx.translate(VW / 2, 150);
    ctx.scale(s, s);
    text(ctx, b.text, 0, 0, 26, b.color);
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // ---- context hints
  if (w.outcome) return;
  const P = w.player.partner;
  const T = w.player.trainer;
  if (P.ko && !T.ko) text(ctx, 'PIKACHU IS DOWN - stand next to it to revive', VW / 2, VH - 140, 14, '#86efac');
  if (T.ko) text(ctx, `YOU'RE DOWN - back up in ${Math.ceil(T.down)}s`, VW / 2, VH / 2 + 60, 22, '#fca5a5');
  if (w.time < 14 && !L.aggro) text(ctx, `Follow the glowing tracks - Houndoom is on ${def.name}'s trail`, VW / 2, VH - 140, 14, '#bae6fd');
  else if (w.fire.count > 0 && w.time % 20 < 6 && !L.fleeing) text(ctx, 'Burning floor hurts - fire spreads over time, keep to safe ground', VW / 2, VH - 140, 14, '#fdba74');
  else if (L.id === 'suicune' && L.onWater && !L.fleeing && w.time % 24 < 6) text(ctx, 'You cannot enter the water - wait for Suicune on the shore and corner it', VW / 2, VH - 140, 14, '#a5f3fc');
}

function drawMinimap(ctx: CanvasRenderingContext2D, w: World, ground: Ground, cam: Camera): void {
  const R = 74;
  const cx = VW - R - 14;
  const cy = R + 12;
  const m = w.map;
  const s = 150 / m.w;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fillStyle = '#0b1a10';
  ctx.fill();
  ctx.clip();
  const ox = cx - (m.w * s) / 2;
  const oy = cy - (m.h * s) / 2;
  ctx.globalAlpha = 0.85;
  ctx.drawImage(ground.mini, ox, oy, m.w * s, m.h * s);
  ctx.globalAlpha = 1;
  // camera rect
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1;
  ctx.strokeRect(ox + cam.x * s, oy + cam.y * s, VW * s, VH * s);
  const L = w.boss;
  const tracker = w.hunters.find((h) => h.role === 'tracker')!;
  if (!tracker.partner.ko) {
    ctx.fillStyle = 'rgba(125,211,252,0.6)';
    for (let i = 0; i < w.prints.length; i += 2) {
      const f = w.prints[i];
      ctx.fillRect(ox + f.x * s - 0.75, oy + f.y * s - 0.75, 1.5, 1.5);
    }
  }
  for (const e of w.exposed) {
    ctx.strokeStyle = `rgba(239,68,68,${Math.min(1, e.t)})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(ox + e.x * s, oy + e.y * s, 6 + (3 - e.t) * 4, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (const h of w.hunters) {
    ctx.fillStyle = h.partner.ko ? '#6b7280' : h.color;
    ctx.beginPath();
    ctx.arc(ox + h.trainer.x * s, oy + h.trainer.y * s, h.isPlayer ? 3.5 : 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
  if ((bossVisible(w) || L.tracked > 0) && L.state !== 'caught') {
    const p = 4 + Math.sin(w.time * 6) * 1.5;
    ctx.fillStyle = L.fleeing ? '#fb923c' : '#e0f2fe';
    ctx.strokeStyle = '#1d4ed8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(ox + L.x * s, oy + L.y * s, p, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.stroke();
  const tracked = bossVisible(w) || L.tracked > 0;
  text(ctx, tracked ? 'TRACKED' : 'LOST TRAIL', cx, cy + R + 16, 11, tracked ? '#7dd3fc' : '#94a3b8');
}

function drawRoleCards(ctx: CanvasRenderingContext2D, w: World): void {
  const cw = 78;
  const ch = 96;
  const y0 = VH - ch - 12;
  w.hunters.forEach((h, i) => {
    const x = 12 + i * (cw + 8);
    const P = h.partner;
    panel(ctx, x, y0, cw, ch, h.color, h.isPlayer ? 3 : 2);
    const e = sprite(P.species);
    if (e?.portrait) {
      const im = img(`sprites/${e.portrait}`);
      if (im.complete && im.naturalWidth) {
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        if (P.ko) ctx.filter = 'grayscale(1) brightness(0.6)';
        ctx.drawImage(im, x + (cw - 48) / 2, y0 + 6, 48, 48);
        ctx.restore();
      }
    }
    text(ctx, h.name, x + cw / 2, y0 + 68, 12, h.color);
    bar(ctx, x + 6, y0 + 74, cw - 12, 6, P.hp / P.maxHp, P.ko ? '#4b5563' : hpColor(P.hp / P.maxHp));
    bar(ctx, x + 6, y0 + 84, cw - 12, 3, h.trainer.hp / h.trainer.maxHp, h.trainer.ko ? '#4b5563' : '#e2e8f0');
    if (P.ko) {
      text(ctx, 'KO', x + cw / 2, y0 + 38, 20, '#ef4444');
      if (P.revive > 0) bar(ctx, x + 10, y0 + 46, cw - 20, 4, P.revive, '#86efac');
    }
    if (h.isPlayer) text(ctx, 'YOU', x + cw / 2, y0 - 6, 11, '#facc15');
  });
}

function icon(ctx: CanvasRenderingContext2D, i: number, x: number, y: number, t: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (i === 0) {
    ctx.fillStyle = '#fde047';
    ctx.strokeStyle = '#a16207';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(4, -16);
    ctx.lineTo(-8, 2);
    ctx.lineTo(0, 2);
    ctx.lineTo(-4, 16);
    ctx.lineTo(9, -3);
    ctx.lineTo(1, -3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (i === 1) {
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 3;
    for (let k = 0; k < 3; k++) {
      ctx.beginPath();
      ctx.moveTo(-14 + k * 4, -8 + k * 8);
      ctx.lineTo(8 + k * 4, -8 + k * 8);
      ctx.stroke();
    }
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(12, 0, 6, 0, Math.PI * 2);
    ctx.fill();
  } else if (i === 2) {
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 2.5;
    for (let k = 0; k < 3; k++) {
      ctx.beginPath();
      ctx.arc(-10, 0, 6 + k * 7, -0.8, 0.8);
      ctx.stroke();
    }
  } else {
    drawBallAt(ctx, 0, 0, Math.sin(t * 4) * 0.15, 1.6);
  }
  ctx.restore();
}

function drawAbilities(ctx: CanvasRenderingContext2D, w: World): void {
  const n = 4;
  const sz = 60;
  const gap = 8;
  const x0 = VW - 12 - n * sz - (n - 1) * gap;
  const y0 = VH - sz - 22;
  const T = w.player.trainer;
  // trainer HP bar (yellow, like the mockup)
  bar(ctx, x0, y0 - 18, n * sz + (n - 1) * gap, 9, T.hp / T.maxHp, T.ko ? '#4b5563' : '#facc15');
  text(ctx, 'RED', x0, y0 - 24, 11, '#fde68a', 'left');
  const win = windowOpen(w);
  for (let i = 0; i < n; i++) {
    const x = x0 + i * (sz + gap);
    const cd = w.cds[i];
    const disabled = ((i === 0 || i === 2) && w.player.partner.ko) || T.ko;
    let border = '#475569';
    if (i === 3 && win) border = Math.floor(w.time * 4) % 2 ? '#facc15' : '#fb923c';
    panel(ctx, x, y0, sz, sz, border, i === 3 && win ? 3 : 2);
    icon(ctx, i, x + sz / 2, y0 + sz / 2, w.time);
    if (cd > 0) {
      const k = cd / w.cdMax[i];
      ctx.fillStyle = 'rgba(2,6,23,0.7)';
      ctx.beginPath();
      ctx.moveTo(x + sz / 2, y0 + sz / 2);
      ctx.arc(x + sz / 2, y0 + sz / 2, sz * 0.72, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2);
      ctx.closePath();
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x + 2, y0 + 2, sz - 4, sz - 4, 6);
      ctx.clip();
      ctx.beginPath();
      ctx.moveTo(x + sz / 2, y0 + sz / 2);
      ctx.arc(x + sz / 2, y0 + sz / 2, sz * 0.72, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      if (cd > 0.95) text(ctx, cd < 10 ? cd.toFixed(1) : String(Math.ceil(cd)), x + sz / 2, y0 + sz / 2 + 7, 18, '#ffffff');
    }
    if (disabled) {
      ctx.fillStyle = 'rgba(2,6,23,0.6)';
      ctx.fillRect(x + 2, y0 + 2, sz - 4, sz - 4);
    }
    if (i === 3 && !win) {
      ctx.fillStyle = 'rgba(2,6,23,0.45)';
      ctx.fillRect(x + 2, y0 + 2, sz - 4, sz - 4);
      text(ctx, '25%', x + sz / 2, y0 + sz - 6, 10, '#fca5a5');
    }
    text(ctx, String(i + 1), x + 9, y0 + 15, 12, '#e2e8f0');
    text(ctx, ABILITIES[i].name, x + sz / 2, y0 + sz + 14, 10, '#cbd5e1', 'center', 700);
  }
}
