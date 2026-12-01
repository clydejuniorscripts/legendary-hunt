// Shared sprite helpers for the standalone prototypes in games/. Reads the same PMD manifest and RPG Maker
// overworld sheets Apex Arena ships in public/, so the games stay small and reuse its art (credits: CREDITS.md).

const BASE = import.meta.env.BASE_URL;

export interface AnimSheet {
  file: string;
  fw: number;
  fh: number;
  frames: number;
  rows: number;
  /** per-frame durations in 1/60 s */
  durations: number[];
  hit?: number;
}

export type AnimKey = 'Idle' | 'Walk' | 'Attack' | 'Shoot' | 'Charge' | 'Hurt' | 'Faint' | 'Hop';

export interface SpriteEntry {
  id: string;
  name: string;
  dex: number;
  folder: string;
  anims: Partial<Record<AnimKey, AnimSheet>>;
  portrait?: string;
}

/** PMD sheet rows: 0 down, 1 down-right, 2 right, 3 up-right, 4 up, 5 up-left, 6 left, 7 down-left. */
export type Dir8 = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

let species: Record<string, SpriteEntry> = {};
const images = new Map<string, HTMLImageElement>();

/** Loads the manifest once. `ids` limits which species are kept (and preloaded). */
export async function loadSprites(ids: string[]): Promise<void> {
  try {
    const r = await fetch(`${BASE}sprites/manifest.json`);
    const all = ((await r.json()) as { species: Record<string, SpriteEntry> }).species;
    species = {};
    for (const id of ids) if (all[id]) species[id] = all[id];
  } catch {
    species = {};
  }
  const ps: Promise<unknown>[] = [];
  for (const e of Object.values(species)) {
    for (const s of Object.values(e.anims)) ps.push(decode(img(`sprites/${s!.file}`)));
    if (e.portrait) ps.push(decode(img(`sprites/${e.portrait}`)));
  }
  await Promise.all(ps);
}

export function sprite(id: string): SpriteEntry | undefined {
  return species[id];
}

export function img(path: string): HTMLImageElement {
  let im = images.get(path);
  if (!im) {
    im = new Image();
    im.src = BASE + path;
    images.set(path, im);
  }
  return im;
}

/** Resolves once the image loads or fails. decode() can stall forever in a hidden tab, so wait on load events. */
function decode(im: HTMLImageElement): Promise<unknown> {
  if (im.complete) return Promise.resolve();
  return new Promise((done) => {
    im.addEventListener('load', done, { once: true });
    im.addEventListener('error', done, { once: true });
  });
}

/** Direction row for a movement vector (screen space, +y down). */
export function dirFrom(dx: number, dy: number): Dir8 {
  const a = Math.atan2(dy, dx); // 0 = right, +pi/2 = down
  const oct = Math.round(a / (Math.PI / 4)); // -4..4
  // right=2, down-right=1, down=0, down-left=7, left=6, up-left=5, up=4, up-right=3
  const map: Record<number, Dir8> = { 0: 2, 1: 1, 2: 0, 3: 7, 4: 6, [-4]: 6, [-3]: 5, [-2]: 4, [-1]: 3 };
  return map[oct];
}

/** Frame index for a looping animation `t` seconds in. */
export function frameAt(sheet: AnimSheet, t: number, loop = true): number {
  const total = sheet.durations.reduce((a, b) => a + b, 0) / 60;
  let tt = loop ? t % total : Math.min(t, total - 0.0001);
  for (let i = 0; i < sheet.durations.length; i++) {
    tt -= sheet.durations[i] / 60;
    if (tt < 0) return i;
  }
  return sheet.durations.length - 1;
}

export function animLength(sheet: AnimSheet): number {
  return sheet.durations.reduce((a, b) => a + b, 0) / 60;
}

export interface DrawOpts {
  scale: number;
  alpha?: number;
  /** 0..1 white flash */
  flash?: number;
}

const tmp = document.createElement('canvas');
const tctx = tmp.getContext('2d')!;

/** Draws a PMD frame centred on (x, y). Falls back to Idle when the sheet is missing. */
export function drawPmd(
  ctx: CanvasRenderingContext2D, e: SpriteEntry, key: AnimKey, dir: Dir8, frame: number, x: number, y: number, o: DrawOpts,
): void {
  const sheet = e.anims[key] ?? e.anims.Idle;
  if (!sheet) return;
  const im = img(`sprites/${sheet.file}`);
  if (!im.complete || !im.naturalWidth) return;
  const row = sheet.rows >= 8 ? dir : 0;
  const sx = Math.min(frame, sheet.frames - 1) * sheet.fw;
  const sy = row * sheet.fh;
  const w = sheet.fw * o.scale;
  const h = sheet.fh * o.scale;
  const dx = Math.round(x - w / 2);
  const dy = Math.round(y - h / 2);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  if (o.alpha !== undefined) ctx.globalAlpha *= o.alpha;
  if ((o.flash ?? 0) > 0.01) {
    tmp.width = sheet.fw;
    tmp.height = sheet.fh;
    tctx.clearRect(0, 0, sheet.fw, sheet.fh);
    tctx.globalCompositeOperation = 'source-over';
    tctx.drawImage(im, sx, sy, sheet.fw, sheet.fh, 0, 0, sheet.fw, sheet.fh);
    tctx.globalCompositeOperation = 'source-atop';
    tctx.globalAlpha = o.flash!;
    tctx.fillStyle = '#fff';
    tctx.fillRect(0, 0, sheet.fw, sheet.fh);
    tctx.globalAlpha = 1;
    ctx.drawImage(tmp, dx, dy, w, h);
  } else {
    ctx.drawImage(im, sx, sy, sheet.fw, sheet.fh, dx, dy, w, h);
  }
  ctx.restore();
}

/** RPG Maker XP trainer charset in public/overworlds/<key>.png: 4 cols (stand, step, stand, step) x 4 rows. */
export type Facing = 'down' | 'left' | 'right' | 'up';
const FACING_ROW: Record<Facing, number> = { down: 0, left: 1, right: 2, up: 3 };

export function facingFrom(dx: number, dy: number): Facing {
  if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? 'left' : 'right';
  return dy < 0 ? 'up' : 'down';
}

/** Draws an overworld trainer with feet at (x, footY). `step` is the walk frame 0..3 (0 = standing). */
export function drawTrainer(
  ctx: CanvasRenderingContext2D, key: string, facing: Facing, step: number, x: number, footY: number, scale: number,
): void {
  const im = img(`overworlds/${key}.png`);
  if (!im.complete || !im.naturalWidth) return;
  const fw = im.naturalWidth / 4;
  const fh = im.naturalHeight / 4;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(im, (step % 4) * fw, FACING_ROW[facing] * fh, fw, fh, Math.round(x - (fw * scale) / 2), Math.round(footY - fh * scale), fw * scale, fh * scale);
  ctx.restore();
}

export function preloadTrainers(keys: string[]): Promise<unknown> {
  return Promise.all(keys.map((k) => decode(img(`overworlds/${k}.png`))));
}
