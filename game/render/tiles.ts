// HGSS tile atlas (cut from SirMalo's "HGSS for RMXP" by tools/cut_tiles.py): loading, prop drawing and the
// autotile (blob) composer. Tiles are 16 px drawn at 2x with smoothing off, so one 64 px map cell = 2x2 tiles.

import tilesUrl from '../assets/tiles.png';
import rects from '../assets/tiles.json';

/** draw scale: 16 px HGSS tile -> 32 world px */
export const TS = 2;

type Rect = { x: number; y: number; w: number; h: number };
const R = rects as Record<string, Rect>;

let atlas: HTMLImageElement | null = null;
/** charred copy of the atlas (tower props) */
let charred: HTMLCanvasElement | null = null;

export async function loadTiles(): Promise<void> {
  const im = new Image();
  // onload rather than decode(): decode() can stay pending while the tab is hidden
  await new Promise<void>((res, rej) => {
    im.onload = () => res();
    im.onerror = () => rej(new Error('tile atlas failed to load'));
    im.src = tilesUrl;
  });
  atlas = im;
  const c = document.createElement('canvas');
  c.width = im.naturalWidth;
  c.height = im.naturalHeight;
  const g = c.getContext('2d')!;
  g.drawImage(im, 0, 0);
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = 'rgba(28,14,8,0.58)';
  g.fillRect(0, 0, c.width, c.height);
  charred = c;
}

export function tilesReady(): boolean {
  return !!atlas;
}

export function pieceSize(name: string): { w: number; h: number } {
  const r = R[name];
  return r ? { w: r.w * TS, h: r.h * TS } : { w: 0, h: 0 };
}

/** draws a sub-rect (source px, relative to the piece) of a piece at (dx, dy) top-left, at TS scale */
export function drawSub(
  ctx: CanvasRenderingContext2D, name: string, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dark = false,
): void {
  const r = R[name];
  const src = dark ? charred : atlas;
  if (!r || !src) return;
  ctx.drawImage(src, r.x + sx, r.y + sy, sw, sh, Math.round(dx), Math.round(dy), sw * TS, sh * TS);
}

/** whole piece with its top-left at (dx, dy) */
export function drawPiece(ctx: CanvasRenderingContext2D, name: string, dx: number, dy: number, dark = false): void {
  const r = R[name];
  if (r) drawSub(ctx, name, 0, 0, r.w, r.h, dx, dy, dark);
}

/** whole piece anchored at its bottom-centre (x, y) */
export function drawProp(ctx: CanvasRenderingContext2D, name: string, x: number, y: number, dark = false): void {
  const r = R[name];
  if (r) drawSub(ctx, name, 0, 0, r.w, r.h, x - (r.w * TS) / 2, y - r.h * TS, dark);
}

// quarter sources (16 px, inside the 64x64 autotile block) for each quarter of a cell
type Q = 'TL' | 'TR' | 'BL' | 'BR';
const OUTER: Record<Q, [number, number]> = { TL: [0, 0], TR: [48, 0], BL: [0, 48], BR: [48, 48] };
const HOR: Record<Q, [number, number]> = { TL: [16, 0], TR: [32, 0], BL: [16, 48], BR: [32, 48] };
const VER: Record<Q, [number, number]> = { TL: [0, 16], TR: [48, 16], BL: [0, 32], BR: [48, 32] };
const INNER: Record<Q, [number, number]> = { TL: [32, 32], TR: [16, 32], BL: [32, 16], BR: [16, 16] };
const FILL: Record<Q, [number, number]> = { TL: [0, 0], TR: [16, 0], BL: [0, 16], BR: [16, 16] };
const QUARTERS: [Q, number, number][] = [['TL', -1, -1], ['TR', 1, -1], ['BL', -1, 1], ['BR', 1, 1]];

/**
 * Blob autotiling: every cell where `on(cx, cy)` holds is built from four 16 px quarters picked by its two
 * orthogonal neighbours and the diagonal between them (outer corner / edge / inner corner / fill).
 * `at` is the 64x64 "at_*" piece, `fill` the 32x32 "fill_*" interior. `cell` is the world size of a map cell.
 */
export function drawAutotile(
  g: CanvasRenderingContext2D, at: string, fill: string, cols: number, rows: number, cell: number, on: (cx: number, cy: number) => boolean,
): void {
  const half = cell / 2;
  for (let cy = 0; cy < rows; cy++)
    for (let cx = 0; cx < cols; cx++) {
      if (!on(cx, cy)) continue;
      for (const [q, dx, dy] of QUARTERS) {
        const h = on(cx + dx, cy);
        const v = on(cx, cy + dy);
        const d = on(cx + dx, cy + dy);
        let name = at;
        let src: [number, number];
        if (!h && !v) src = OUTER[q];
        else if (h && !v) src = HOR[q];
        else if (!h && v) src = VER[q];
        else if (!d) src = INNER[q];
        else {
          name = fill;
          src = FILL[q];
        }
        const px = cx * cell + (q === 'TR' || q === 'BR' ? half : 0);
        const py = cy * cell + (q === 'BL' || q === 'BR' ? half : 0);
        drawSub(g, name, src[0], src[1], 16, 16, px, py);
      }
    }
}
