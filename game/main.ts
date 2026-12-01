// Legendary Hunt: entry point. Screens (title / select / hunt / pause / results / credits), input, fixed-step loop,
// camera.

import { dirFrom, drawPmd, drawTrainer, frameAt, img, loadSprites, preloadTrainers, sprite } from '../shared/pmd';
import { Fx } from './render/fx';
import { drawHud, fmtTime, text } from './render/hud';
import { buildGround, drawScene, VH, VW } from './render/scene';
import type { Camera, Ground } from './render/scene';
import { loadTiles } from './render/tiles';
import { LEGEND_ORDER, LEGENDS } from './sim/legends';
import type { LegendId, PlayerCommand, World } from './sim/types';
import { createWorld, debugIgnite, debugWeaken, step } from './sim/world';

const SPECIES = ['lugia', 'suicune', 'hooh', 'houndoom', 'snorlax', 'gengar', 'pikachu'];
const TRAINERS = ['red', 'crowd-ace-trainer-m', 'crowd-black-belt', 'crowd-lass'];
const DT = 1 / 60;

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
let pxScale = 1;

function resize(): void {
  const s = Math.min(window.innerWidth / VW, window.innerHeight / VH);
  const cssW = Math.floor(VW * s);
  const cssH = Math.floor(VH * s);
  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
  pxScale = Math.max(1, Math.min(2, Math.ceil((cssW * (window.devicePixelRatio || 1)) / VW)));
  canvas.width = VW * pxScale;
  canvas.height = VH * pxScale;
}
window.addEventListener('resize', resize);
resize();

// ------------------------------------------------------------------------------------------------- input

const keys = new Set<string>();
const pressed: number[] = [];
const mouse = { x: VW / 2, y: VH / 2, left: false };
let clickAt: { x: number; y: number } | null = null;

window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'tab'].includes(k)) e.preventDefault();
  if (e.repeat) return;
  keys.add(k);
  if (k === 'escape' || k === 'p') {
    if (screen === 'credits') screen = 'title';
    else if (screen === 'select') screen = 'title';
    else togglePause();
  }
  if (k === 'enter') onEnter();
  if (screen === 'select') {
    if (k >= '1' && k <= '3') startHunt(LEGEND_ORDER[Number(k) - 1]);
    if (k === 'arrowleft' || k === 'a') selIdx = (selIdx + 2) % 3;
    if (k === 'arrowright' || k === 'd') selIdx = (selIdx + 1) % 3;
  } else if (screen === 'hunt') {
    if (k >= '1' && k <= '4') pressed.push(Number(k) - 1);
    if (k === ' ' || k === 'shift') pressed.push(1);
    if (k === 'q') pressed.push(2);
    if (k === 'e' || k === 'f') pressed.push(3);
    if (import.meta.env.DEV && k === '`') devWeaken();
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => {
  keys.clear();
  mouse.left = false;
});

function toLogical(e: MouseEvent): { x: number; y: number } {
  const r = canvas.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * VW, y: ((e.clientY - r.top) / r.height) * VH };
}
canvas.addEventListener('mousemove', (e) => Object.assign(mouse, toLogical(e)));
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('mousedown', (e) => {
  Object.assign(mouse, toLogical(e));
  canvas.focus();
  if (screen !== 'hunt') {
    if (e.button === 0) clickAt = { x: mouse.x, y: mouse.y };
    return;
  }
  if (e.button === 0) {
    mouse.left = true;
    pressed.push(0);
  } else if (e.button === 2) pressed.push(3);
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) mouse.left = false;
});

// ------------------------------------------------------------------------------------------------- state

type Screen = 'loading' | 'title' | 'select' | 'credits' | 'hunt' | 'paused' | 'results';
let screen: Screen = 'loading';
let world: World | null = null;
let ground: Ground | null = null;
const fx = new Fx();
const cam: Camera = { x: 0, y: 0 };
let acc = 0;
let titleT = 0;
let seed = (Date.now() & 0xffff) || 1;
let titleWorld: World | null = null;
let titleGround: Ground | null = null;
let selIdx = 0;
let current: LegendId = 'lugia';
/** dev-only: stop the sim but keep drawing (for screenshots) */
let freeze = false;

function startHunt(id: LegendId = current): void {
  current = id;
  selIdx = LEGEND_ORDER.indexOf(id);
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  world = createWorld(seed, id);
  ground = buildGround(world.map);
  fx.reset();
  cam.x = world.player.trainer.x - VW / 2;
  cam.y = world.player.trainer.y - VH / 2;
  acc = 0;
  pressed.length = 0;
  screen = 'hunt';
}

/** dev only: drop the Legendary to the catch threshold (events go straight to the effects) */
function devWeaken(): void {
  if (!world) return;
  debugWeaken(world);
  fx.consume(world.events);
  world.events.length = 0;
}

function togglePause(): void {
  if (screen === 'hunt') screen = 'paused';
  else if (screen === 'paused') screen = 'hunt';
}

function onEnter(): void {
  if (screen === 'title' || screen === 'results' || screen === 'credits') screen = 'select';
  else if (screen === 'select') startHunt(LEGEND_ORDER[selIdx]);
  else if (screen === 'paused') screen = 'hunt';
}

interface Button {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  go: () => void;
  small?: boolean;
}

function button(b: Button): void {
  const hover = mouse.x > b.x && mouse.x < b.x + b.w && mouse.y > b.y && mouse.y < b.y + b.h;
  ctx.fillStyle = b.small ? (hover ? '#334155' : '#1e293b') : hover ? '#facc15' : '#eab308';
  ctx.strokeStyle = b.small ? '#64748b' : '#0b0f17';
  ctx.lineWidth = b.small ? 2 : 3;
  ctx.beginPath();
  ctx.roundRect(b.x, b.y, b.w, b.h, 10);
  ctx.fill();
  ctx.stroke();
  ctx.font = `900 ${b.small ? 15 : 22}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillStyle = b.small ? '#e2e8f0' : '#111827';
  ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 + (b.small ? 5 : 8));
  if (clickAt && clickAt.x > b.x && clickAt.x < b.x + b.w && clickAt.y > b.y && clickAt.y < b.y + b.h) {
    clickAt = null;
    b.go();
  }
}

// ------------------------------------------------------------------------------------------------- frame

function command(w: World): PlayerCommand {
  let mx = 0;
  let my = 0;
  if (keys.has('a') || keys.has('arrowleft')) mx -= 1;
  if (keys.has('d') || keys.has('arrowright')) mx += 1;
  if (keys.has('w') || keys.has('arrowup')) my -= 1;
  if (keys.has('s') || keys.has('arrowdown')) my += 1;
  const use = pressed.splice(0);
  if (mouse.left && w.cds[0] <= 0 && !use.includes(0)) use.push(0);
  return { mx, my, aim: { x: mouse.x + cam.x, y: mouse.y + cam.y }, use };
}

function simulate(dt: number): void {
  const w = world!;
  acc += dt;
  let n = 0;
  while (acc >= DT && n < 5) {
    acc -= DT;
    n++;
    step(w, command(w), DT);
    fx.consume(w.events);
    w.events.length = 0;
    if (w.outcome && w.outcomeT > 1.2 && screen === 'hunt') {
      screen = 'results';
      fx.banner = null;
    }
  }
  if (n === 5) acc = 0;
  fx.update(dt);
  // camera: follow the player with a small lead toward the cursor
  const T = w.player.trainer;
  const tx = T.x - VW / 2 + (mouse.x - VW / 2) * 0.18;
  const ty = T.y - VH / 2 + (mouse.y - VH / 2) * 0.18;
  const k = 1 - Math.exp(-dt * 8);
  cam.x += (tx - cam.x) * k;
  cam.y += (ty - cam.y) * k;
  cam.x = Math.max(-40, Math.min(w.map.w - VW + 40, cam.x));
  cam.y = Math.max(-40, Math.min(w.map.h - VH + 40, cam.y));
}

function drawHuntFrame(): void {
  const w = world!;
  const shake = fx.shake;
  const view = { x: cam.x + (Math.random() - 0.5) * shake, y: cam.y + (Math.random() - 0.5) * shake };
  drawScene(ctx, w, ground!, view, fx, screen === 'hunt' ? { x: mouse.x + cam.x, y: mouse.y + cam.y } : null);
  // dev-only: clean stills for store art (trailer/record.mjs sets window.__lhNoHud)
  if (!(import.meta.env.DEV && (window as unknown as { __lhNoHud?: boolean }).__lhNoHud)) drawHud(ctx, w, ground!, cam, fx);
}

const CREDIT_LINE = 'Tiles: SirMalo (HGSS for RMXP)  -  Sprites: PMD Sprite Collab  -  Trainers: PurpleZaffre  -  Pokemon (c) Nintendo / Game Freak';

function drawTitleBackdrop(dt: number): void {
  titleT += dt;
  if (!titleWorld) {
    titleWorld = createWorld(4242, 'lugia');
    titleGround = buildGround(titleWorld.map);
  }
  const tw = titleWorld;
  const L = tw.boss;
  // slow pan over the forest with Lugia hovering
  const cx = tw.map.bossSpawn.x - VW / 2 + Math.sin(titleT * 0.1) * 160;
  const cy = tw.map.bossSpawn.y - VH / 2 + 40;
  L.x = tw.map.bossSpawn.x + Math.sin(titleT * 0.1) * 160 + 210;
  L.y = tw.map.bossSpawn.y + 90;
  L.bob = titleT;
  L.animT = titleT;
  L.anim = 'Walk';
  L.fx = -0.3;
  L.fy = 1;
  L.revealed = 1;
  tw.time = titleT;
  for (const h of tw.hunters) {
    h.trainer.x = -999;
    h.partner.x = -999;
  }
  drawScene(ctx, tw, titleGround!, { x: cx, y: cy }, fx, null, false);
}

function drawTitle(dt: number): void {
  drawTitleBackdrop(dt);
  ctx.fillStyle = 'rgba(5,8,14,0.5)';
  ctx.fillRect(0, 0, VW, VH);

  text(ctx, 'LEGENDARY HUNT', 40, 96, 56, '#f8fafc', 'left');
  text(ctx, 'A Pokemon fan game', 44, 124, 15, '#93c5fd', 'left', 700);
  text(ctx, 'Four trainers. One legend. Track it down, wear it to 25%,', 44, 164, 17, '#e2e8f0', 'left', 700);
  text(ctx, 'and catch it before it escapes. Lugia, Suicune or Ho-Oh.', 44, 186, 17, '#e2e8f0', 'left', 700);

  const lines: [string, string][] = [
    ['WASD / Arrows', 'move'],
    ['Mouse', 'aim'],
    ['1 / Left click', 'Thunderbolt (hold to keep firing)'],
    ['2 / Space', 'Quick Attack - dash, dodge through attacks'],
    ['3 / Q', 'Thunder Wave - paralyzes, slows the Legendary'],
    ['4 / Right click / E', 'Throw Poke Ball (works at 25% HP or less)'],
    ['Stand by a fainted partner', 'revive it'],
    ['Esc / P', 'pause'],
  ];
  lines.forEach(([k, v], i) => {
    text(ctx, k, 44, 226 + i * 22, 14, '#facc15', 'left', 800);
    text(ctx, v, 228, 226 + i * 22, 14, '#e2e8f0', 'left', 600);
  });
  text(ctx, 'You are the CATCHER (Red + Pikachu). AI team: TRACKER Houndoom,', 44, 412, 13, '#cbd5e1', 'left', 600);
  text(ctx, 'TANK Snorlax, STATUS Gengar. Red zones are attacks: get out before they fill.', 44, 430, 13, '#cbd5e1', 'left', 600);

  const team: [string, string][] = [['crowd-ace-trainer-m', 'houndoom'], ['crowd-black-belt', 'snorlax'], ['crowd-lass', 'gengar'], ['red', 'pikachu']];
  team.forEach(([tk, sp], i) => {
    const x = 620 + i * 84;
    const y = 500;
    drawTrainer(ctx, tk, 'up', 0, x - 14, y, 0.9);
    const e = sprite(sp);
    if (e?.anims.Idle) drawPmd(ctx, e, 'Idle', dirFrom(0, -1), frameAt(e.anims.Idle, titleT + i), x + 18, y - 14, { scale: 1.4 });
  });

  button({ x: 44, y: 450, w: 240, h: 50, label: 'START HUNT', go: () => (screen = 'select') });
  button({ x: 300, y: 458, w: 120, h: 36, label: 'CREDITS', go: () => (screen = 'credits'), small: true });
  text(ctx, 'or press Enter', 432, 482, 13, '#94a3b8', 'left', 600);
  text(ctx, CREDIT_LINE, VW / 2, VH - 10, 11, '#94a3b8', 'center', 600);
}

function stars(x: number, y: number, n: number): void {
  for (let i = 0; i < 5; i++) text(ctx, '★', x + i * 16, y, 15, i < n ? '#facc15' : '#334155', 'center', 900);
}

function drawSelect(dt: number): void {
  drawTitleBackdrop(dt);
  ctx.fillStyle = 'rgba(5,8,14,0.72)';
  ctx.fillRect(0, 0, VW, VH);
  text(ctx, 'CHOOSE YOUR HUNT', VW / 2, 58, 34, '#f8fafc');
  text(ctx, 'Click a card, or press 1 / 2 / 3', VW / 2, 82, 14, '#94a3b8', 'center', 700);
  const cw = 280;
  const ch = 372;
  const gap = 22;
  const x0 = (VW - cw * 3 - gap * 2) / 2;
  const y0 = 104;
  LEGEND_ORDER.forEach((id, i) => {
    const def = LEGENDS[id];
    const x = x0 + i * (cw + gap);
    const hover = mouse.x > x && mouse.x < x + cw && mouse.y > y0 && mouse.y < y0 + ch;
    if (hover) selIdx = i;
    const sel = selIdx === i;
    const bg = ctx.createLinearGradient(0, y0, 0, y0 + ch);
    const tints: Record<LegendId, [string, string]> = { lugia: ['#1e3a5f', '#0f172a'], suicune: ['#134e5e', '#0b1d2a'], hooh: ['#5c2a12', '#1a0d07'] };
    bg.addColorStop(0, tints[id][0]);
    bg.addColorStop(1, tints[id][1]);
    ctx.fillStyle = bg;
    ctx.strokeStyle = sel ? def.color : '#334155';
    ctx.lineWidth = sel ? 4 : 2;
    ctx.beginPath();
    ctx.roundRect(x, y0 + (sel ? -6 : 0), cw, ch, 14);
    ctx.fill();
    ctx.stroke();
    const yo = sel ? -6 : 0;
    // sprite
    const e = sprite(id);
    if (e?.anims.Idle) {
      const sc = id === 'hooh' ? 1.5 : id === 'lugia' ? 1.8 : 2.4;
      ctx.save();
      ctx.shadowColor = def.glow;
      ctx.shadowBlur = sel ? 24 : 10;
      drawPmd(ctx, e, 'Idle', 0, frameAt(e.anims.Idle, titleT + i), x + cw / 2, y0 + yo + 112 + (id === 'suicune' ? 10 : 0), { scale: sc });
      ctx.restore();
    }
    if (e?.portrait) {
      const im = img(`sprites/${e.portrait}`);
      if (im.complete && im.naturalWidth) {
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.strokeStyle = def.color;
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 12, y0 + yo + 12, 44, 44);
        ctx.drawImage(im, x + 14, y0 + yo + 14, 40, 40);
        ctx.restore();
      }
    }
    text(ctx, `${i + 1}`, x + cw - 22, y0 + yo + 34, 22, '#64748b');
    text(ctx, def.name, x + cw / 2, y0 + yo + 226, 28, def.color);
    text(ctx, def.mapName, x + cw / 2, y0 + yo + 250, 14, '#e2e8f0', 'center', 800);
    def.twist.forEach((l, k) => text(ctx, l, x + cw / 2, y0 + yo + 280 + k * 18, 12, '#cbd5e1', 'center', 600));
    text(ctx, 'DIFFICULTY', x + 24, y0 + yo + 342, 11, '#94a3b8', 'left', 800);
    stars(x + 128, y0 + yo + 343, def.difficulty);
    if (clickAt && clickAt.x > x && clickAt.x < x + cw && clickAt.y > y0 && clickAt.y < y0 + ch) {
      clickAt = null;
      startHunt(id);
    }
  });
  button({ x: 20, y: VH - 50, w: 100, h: 34, label: 'BACK', go: () => (screen = 'title'), small: true });
  text(ctx, 'Enter = start the highlighted hunt', VW / 2, VH - 20, 12, '#94a3b8', 'center', 600);
}

function drawCredits(dt: number): void {
  drawTitleBackdrop(dt);
  ctx.fillStyle = 'rgba(5,8,14,0.85)';
  ctx.fillRect(0, 0, VW, VH);
  text(ctx, 'CREDITS', VW / 2, 70, 36, '#f8fafc');
  const rows: [string, string][] = [
    ['Map tiles', '"HGSS for RMXP" tileset by SirMalo (Eevee Expo resource 462)'],
    ['Pokemon sprites', 'PMD Sprite Collab contributors - sprites.pmdcollab.org (CC BY-NC 4.0)'],
    ['Trainer sprites', 'PurpleZaffre - "ULTIMATE Gen 4 Overworlds Pack" (Eevee Expo 609)'],
    ['Pokemon', '(c) Nintendo / Creatures / Game Freak / The Pokemon Company'],
    ['', 'Free, non-commercial fan game. Not affiliated with or endorsed by them.'],
    ['Game', 'Legendary Hunt - a Pokemon Apex Arena prototype'],
  ];
  rows.forEach(([k, v], i) => {
    text(ctx, k, 120, 140 + i * 44, 15, '#facc15', 'left', 800);
    text(ctx, v, 280, 140 + i * 44, 14, '#e2e8f0', 'left', 600);
  });
  text(ctx, 'Full credits and licences: CREDITS.md', VW / 2, 430, 13, '#94a3b8', 'center', 600);
  button({ x: VW / 2 - 90, y: 456, w: 180, h: 44, label: 'BACK', go: () => (screen = 'title') });
}

function drawPause(): void {
  ctx.fillStyle = 'rgba(5,8,14,0.65)';
  ctx.fillRect(0, 0, VW, VH);
  text(ctx, 'PAUSED', VW / 2, 200, 48, '#f8fafc');
  text(ctx, 'Esc / P to resume', VW / 2, 236, 16, '#cbd5e1', 'center', 700);
  button({ x: VW / 2 - 120, y: 270, w: 240, h: 50, label: 'RESUME', go: () => (screen = 'hunt') });
  button({ x: VW / 2 - 120, y: 334, w: 240, h: 50, label: 'RESTART', go: () => startHunt() });
  button({ x: VW / 2 - 120, y: 398, w: 240, h: 44, label: 'CHOOSE HUNT', go: () => (screen = 'select'), small: true });
}

function drawResults(): void {
  const w = world!;
  const L = w.boss;
  const def = LEGENDS[L.id];
  ctx.fillStyle = 'rgba(5,8,14,0.82)';
  ctx.fillRect(0, 0, VW, VH);
  const title = w.outcome === 'caught' ? `${L.name} WAS CAUGHT!` : w.outcome === 'escaped' ? `${L.name} ESCAPED...` : 'YOUR TEAM WAS WIPED OUT';
  const col = w.outcome === 'caught' ? '#fde047' : '#fca5a5';
  text(ctx, title, VW / 2, 100, 46, col);
  text(ctx, def.mapName, VW / 2, 128, 15, def.color, 'center', 800);
  const sub =
    w.outcome === 'caught'
      ? 'The legend joins your team. Hunters win!'
      : w.outcome === 'escaped'
        ? `It got away from the ${def.mapName}. ${L.name} wins.`
        : `Every partner fainted. ${L.name} wins.`;
  text(ctx, sub, VW / 2, 152, 17, '#e2e8f0', 'center', 700);
  const e = sprite(L.id);
  if (e?.anims.Idle) {
    ctx.save();
    if (w.outcome !== 'caught') ctx.globalAlpha = 0.5;
    drawPmd(ctx, e, 'Idle', 0, frameAt(e.anims.Idle, titleT), VW / 2 + 300, 290, { scale: L.id === 'hooh' ? 1.6 : L.id === 'lugia' ? 2.2 : 2.6 });
    ctx.restore();
  }
  const rows: [string, string][] = [
    ['Hunt time', fmtTime(w.time)],
    ['Your damage', String(Math.round(w.stats.playerDamage))],
    ['Team damage', String(Math.round(w.stats.teamDamage))],
    ['Balls thrown', String(w.stats.ballsThrown)],
    ['Partners revived', String(w.stats.partnersRevived)],
    [`${L.name} HP left`, `${Math.ceil((L.hp / L.maxHp) * 100)}%`],
  ];
  rows.forEach(([k, v], i) => {
    text(ctx, k, VW / 2 - 160, 196 + i * 30, 18, '#cbd5e1', 'left', 700);
    text(ctx, v, VW / 2 + 160, 196 + i * 30, 20, '#f8fafc', 'right');
  });
  const by = 196 + rows.length * 30 + 6;
  w.hunters.forEach((h, i) => {
    text(ctx, `${h.name}: ${Math.round(h.damage)}`, VW / 2 - 225 + i * 150, by, 13, h.color, 'center', 800);
  });
  button({ x: VW / 2 - 270, y: by + 26, w: 260, h: 54, label: 'PLAY AGAIN', go: () => (screen = 'select') });
  button({ x: VW / 2 + 10, y: by + 26, w: 260, h: 54, label: `RETRY ${L.name}`, go: () => startHunt(L.id), small: true });
  text(ctx, 'Enter = choose a hunt', VW / 2, by + 102, 13, '#94a3b8', 'center', 600);
}

let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  ctx.setTransform(pxScale, 0, 0, pxScale, 0, 0);
  ctx.imageSmoothingEnabled = false;
  if (screen === 'loading') {
    ctx.fillStyle = '#05080d';
    ctx.fillRect(0, 0, VW, VH);
    text(ctx, 'Loading the hunt...', VW / 2, VH / 2, 22, '#cbd5e1');
  } else if (screen === 'title') drawTitle(dt);
  else if (screen === 'select') drawSelect(dt);
  else if (screen === 'credits') drawCredits(dt);
  else {
    if (screen === 'hunt' && !freeze) simulate(dt);
    else if (screen === 'results') {
      titleT += dt;
      fx.update(dt);
    }
    drawHuntFrame();
    if (screen === 'paused') drawPause();
    if (screen === 'results') drawResults();
  }
  clickAt = null;
  requestAnimationFrame(frame);
}

async function boot(): Promise<void> {
  requestAnimationFrame(frame);
  // the tile atlas is needed to bake maps; sprite decodes can stall in a hidden tab, so they get a time limit
  // (frames draw as soon as each image completes anyway)
  await loadTiles();
  await Promise.race([Promise.all([loadSprites(SPECIES), preloadTrainers(TRAINERS)]), new Promise((r) => setTimeout(r, 5000))]);
  if (screen === 'loading') screen = 'title';
}
void boot();

if (import.meta.env.DEV) {
  // test hooks for headless verification (stripped from production builds)
  (window as unknown as Record<string, unknown>).__lh = {
    get world() {
      return world;
    },
    get screen() {
      return screen;
    },
    set screen(s: Screen) {
      screen = s;
    },
    start: (id: LegendId = 'lugia') => startHunt(id),
    set freeze(v: boolean) {
      freeze = v;
    },
    get cam() {
      return cam;
    },
    fx,
    weaken: devWeaken,
    ignite: () => world && debugIgnite(world),
    /** advance the sim without rAF (hidden panes throttle it) */
    tick: (sec: number) => {
      for (let t = 0; t < sec; t += DT) if (screen === 'hunt') simulate(DT);
      ctx.setTransform(pxScale, 0, 0, pxScale, 0, 0);
      ctx.imageSmoothingEnabled = false;
      if (screen === 'select') drawSelect(0);
      else if (screen === 'title') drawTitle(0);
      else if (world) {
        drawHuntFrame();
        if (screen === 'results') drawResults();
      }
    },
  };
}
