// Hunt maps on a 64 px cell grid (one cell = 2x2 HGSS tiles drawn at 2x). Pure data (no DOM): the same seed gives
// the same map on every client once the hunt goes online. Three generators: misty forest, Lake of Rage, Burned Tower.

export interface Vec {
  x: number;
  y: number;
}

/** world px per ground cell */
export const CELL = 64;

export type MapKind = 'forest' | 'lake' | 'tower';

/** ground codes per cell */
export const G = { GRASS: 0, PATH: 1, TALL: 2, WATER: 3, WALL: 4, FLOOR: 5 } as const;

export interface Circle {
  x: number;
  y: number;
  r: number;
}

/** A y-sorted sprite standing on the map; (x, y) is its bottom-centre (trunk base). */
export interface Prop {
  x: number;
  y: number;
  /** atlas piece name, or 'pillar' (code-drawn) */
  sprite: string;
  /** draw charred (tower) */
  dark?: boolean;
  /** units north of the base get hidden behind it */
  tall: boolean;
}

export interface Decor {
  x: number;
  y: number;
  sprite: string;
}

export interface HuntMap {
  kind: MapKind;
  w: number;
  h: number;
  seed: number;
  cols: number;
  rows: number;
  ground: Uint8Array;
  props: Prop[];
  decor: Decor[];
  /** baked scorch marks (tower) */
  scorch: Circle[];
  circles: Circle[];
  /** spatial hash of collision circles */
  grid: Map<number, number[]>;
  gcell: number;
  spawn: Vec;
  bossSpawn: Vec;
  /** where a fleeing Legendary leaves the map; null = any edge */
  exits: Vec[] | null;
  /** clearings / open areas the AI likes to wander to */
  open: Circle[];
}

export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

function distToSeg(p: Vec, a: Vec, b: Vec): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

function distToPaths(paths: Vec[][], p: Vec): number {
  let d = Infinity;
  for (const path of paths) for (let i = 0; i < path.length - 1; i++) d = Math.min(d, distToSeg(p, path[i], path[i + 1]));
  return d;
}

function wiggle(r: () => number, pts: Vec[], amp: number, steps: number): Vec[] {
  const out: Vec[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const nx = -(b.y - a.y);
    const ny = b.x - a.x;
    const nl = Math.hypot(nx, ny) || 1;
    const ph = r() * Math.PI * 2;
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const o = Math.sin(t * Math.PI * 2 + ph) * amp * Math.sin(t * Math.PI);
      out.push({ x: a.x + (b.x - a.x) * t + (nx / nl) * o, y: a.y + (b.y - a.y) * t + (ny / nl) * o });
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

// ------------------------------------------------------------------------------------------------- grid helpers

export function cellOf(m: HuntMap, x: number, y: number): number {
  const cx = Math.floor(x / CELL);
  const cy = Math.floor(y / CELL);
  if (cx < 0 || cy < 0 || cx >= m.cols || cy >= m.rows) return -1;
  return cy * m.cols + cx;
}

export function groundAt(m: HuntMap, x: number, y: number): number {
  const i = cellOf(m, x, y);
  return i < 0 ? -1 : m.ground[i];
}

export function isWater(m: HuntMap, x: number, y: number): boolean {
  return groundAt(m, x, y) === G.WATER;
}

function solidCell(m: HuntMap, cx: number, cy: number, blockWater: boolean): boolean {
  if (cx < 0 || cy < 0 || cx >= m.cols || cy >= m.rows) return false;
  const g = m.ground[cy * m.cols + cx];
  return g === G.WALL || (blockWater && g === G.WATER);
}

function newMap(kind: MapKind, seed: number, w: number, h: number): HuntMap {
  const cols = Math.ceil(w / CELL);
  const rows = Math.ceil(h / CELL);
  return {
    kind, w, h, seed, cols, rows, ground: new Uint8Array(cols * rows), props: [], decor: [], scorch: [], circles: [], grid: new Map(), gcell: 128,
    spawn: { x: w / 2, y: h - 260 }, bossSpawn: { x: w / 2, y: 400 }, exits: null, open: [],
  };
}

/** collision circles for a prop, by sprite */
function propCircles(p: Prop): Circle[] {
  const { x, y } = p;
  switch (p.sprite) {
    case 'clump_dark':
    case 'clump_light':
    case 'firs':
      return [
        { x: x - 32, y: y - 22, r: 27 },
        { x: x + 32, y: y - 22, r: 27 },
        { x: x - 30, y: y - 66, r: 28 },
        { x: x + 30, y: y - 66, r: 28 },
      ];
    case 'tree_a':
    case 'tree_b':
    case 'tree_orange':
    case 'tree_red':
    case 'tree_bush':
      return [{ x, y: y - 26, r: 30 }];
    case 'dead_tree':
    case 'stump':
      return [{ x, y: y - 16, r: 18 }];
    case 'boulder_b':
    case 'boulder_g2':
    case 'boulder_r':
    case 'rock_pile':
      return [{ x, y: y - 20, r: 26 }];
    case 'rock_tall':
      return [{ x, y: y - 24, r: 30 }];
    case 'crate_a':
      return [{ x, y: y - 34, r: 40 }];
    case 'crate_b':
      return [{ x: x - 16, y: y - 36, r: 36 }, { x: x + 16, y: y - 36, r: 36 }];
    case 'pillar':
      return [{ x, y: y - 18, r: 30 }];
    default:
      return [];
  }
}

function finish(m: HuntMap): HuntMap {
  m.props.sort((a, b) => a.y - b.y);
  for (const p of m.props) for (const c of propCircles(p)) m.circles.push(c);
  m.circles.forEach((c, i) => {
    const key = Math.floor(c.x / m.gcell) * 1000 + Math.floor(c.y / m.gcell);
    let arr = m.grid.get(key);
    if (!arr) m.grid.set(key, (arr = []));
    arr.push(i);
  });
  return m;
}

/** true when the rectangle (world px) only covers cells for which ok(ground) holds */
function areaOk(m: HuntMap, x0: number, y0: number, x1: number, y1: number, ok: (g: number) => boolean): boolean {
  const cx0 = Math.max(0, Math.floor(x0 / CELL));
  const cy0 = Math.max(0, Math.floor(y0 / CELL));
  const cx1 = Math.min(m.cols - 1, Math.floor(x1 / CELL));
  const cy1 = Math.min(m.rows - 1, Math.floor(y1 / CELL));
  for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) if (!ok(m.ground[cy * m.cols + cx])) return false;
  return true;
}

function blob(m: HuntMap, r: () => number, cx: number, cy: number, rad: number, set: number, onlyOn: number): void {
  const ph = r() * 6.28;
  for (let y = 0; y < m.rows; y++)
    for (let x = 0; x < m.cols; x++) {
      const px = (x + 0.5) * CELL;
      const py = (y + 0.5) * CELL;
      const a = Math.atan2(py - cy, px - cx);
      const rr = rad * (1 + 0.25 * Math.sin(a * 3 + ph));
      if (Math.hypot(px - cx, py - cy) < rr && m.ground[y * m.cols + x] === onlyOn) m.ground[y * m.cols + x] = set;
    }
}

/** forest-wall clumps + scattered trees on grass cells, keeping clear of `avoid` circles */
function plantTrees(m: HuntMap, r: () => number, avoid: Circle[], border: number, clusters: number): void {
  // tree sprites carry an opaque route-grass trunk row, so they only stand on plain grass
  const okGround = (g: number) => g === G.GRASS;
  const clearOf = (x: number, y: number, pad: number) => avoid.every((c) => Math.hypot(x - c.x, y - c.y) > c.r + pad);
  const taken: Vec[] = [];
  const tryClump = (x: number, y: number, light: boolean, fir = false): boolean => {
    if (!areaOk(m, x - 70, y - 110, x + 70, y + 10, okGround)) return false;
    if (!clearOf(x, y - 50, 70)) return false;
    if (taken.some((t) => Math.abs(t.x - x) < 60 && Math.abs(t.y - y) < 60)) return false;
    taken.push({ x, y });
    m.props.push({ x, y, sprite: fir ? 'firs' : light ? 'clump_light' : 'clump_dark', tall: true });
    return true;
  };
  // dense border lattice so the edge reads as a forest wall (rows staggered by half a clump)
  for (let j = 0; j * 64 < m.h + 200; j++) {
    const y = 120 + j * 64;
    for (let i = -1; i * 64 < m.w + 64; i++) {
      const x = i * 64 + (j % 2 ? 32 : 0) + 32;
      const edge = Math.min(x, m.w - x, y - 60, m.h + 40 - y);
      if (edge > border) continue;
      tryClump(x, y, (i + j) % 3 === 0, r() < 0.12);
    }
  }
  for (let c = 0; c < clusters; c++) {
    const cx = 200 + r() * (m.w - 400);
    const cy = 260 + r() * (m.h - 400);
    const n = 2 + Math.floor(r() * 7);
    const fir = r() < 0.25;
    for (let i = 0; i < n; i++) {
      const gx = Math.round((cx + (r() - 0.5) * 300) / 64) * 64;
      const gy = Math.round((cy + (r() - 0.5) * 240) / 64) * 64;
      tryClump(gx + (Math.round(gy / 64) % 2 ? 32 : 0), gy, r() < 0.45, fir);
    }
  }
  const singles = ['tree_a', 'tree_b', 'tree_bush', 'tree_a', 'tree_orange'];
  for (let i = 0; i < 70; i++) {
    const x = 160 + r() * (m.w - 320);
    const y = 220 + r() * (m.h - 340);
    if (!areaOk(m, x - 40, y - 60, x + 40, y + 8, okGround) || !clearOf(x, y, 50)) continue;
    if (taken.some((t) => Math.abs(t.x - x) < 90 && Math.abs(t.y - y) < 80)) continue;
    taken.push({ x, y });
    m.props.push({ x, y, sprite: singles[Math.floor(r() * singles.length)], tall: true });
  }
  const rocks = ['boulder_b', 'rock_pile', 'boulder_g2', 'rock_tall', 'boulder_r'];
  for (let i = 0; i < 26; i++) {
    const x = 160 + r() * (m.w - 320);
    const y = 220 + r() * (m.h - 340);
    if (!areaOk(m, x - 30, y - 40, x + 30, y + 4, (g) => g === G.GRASS) || !clearOf(x, y, 40)) continue;
    if (taken.some((t) => Math.abs(t.x - x) < 70 && Math.abs(t.y - y) < 60)) continue;
    taken.push({ x, y });
    m.props.push({ x, y, sprite: rocks[Math.floor(r() * rocks.length)], tall: false });
  }
}

function scatterDecor(m: HuntMap, r: () => number, n: number): void {
  for (let i = 0; i < n; i++) {
    const x = Math.floor((r() * m.w) / 32) * 32;
    const y = Math.floor((r() * m.h) / 32) * 32;
    const g = groundAt(m, x + 16, y + 16);
    if (g !== G.GRASS) continue;
    const k = r();
    if (k < 0.5) {
      // flower patch: a few tiles together
      const f = r() < 0.5 ? 'flower_o' : 'flower_w';
      const cnt = 1 + Math.floor(r() * 4);
      for (let j = 0; j < cnt; j++) {
        const fx = x + Math.floor(r() * 3 - 1) * 32;
        const fy = y + Math.floor(r() * 3 - 1) * 32;
        if (groundAt(m, fx + 16, fy + 16) === G.GRASS) m.decor.push({ x: fx, y: fy, sprite: f });
      }
    } else if (k < 0.85) m.decor.push({ x, y, sprite: 'tuft' });
    else m.decor.push({ x, y, sprite: ['rock_s1', 'rock_s2', 'rock_s3', 'bush_s'][Math.floor(r() * 4)] });
  }
}

// ------------------------------------------------------------------------------------------------- forest (Lugia)

function makeForest(seed: number): HuntMap {
  const r = rng(seed);
  const w = 3200;
  const h = 2432;
  const m = newMap('forest', seed, w, h);
  const spawn = { x: w / 2, y: h - 300 };
  const bossSpawn = { x: w * (0.3 + r() * 0.4), y: 480 + r() * 200 };
  const mid = { x: w * (0.4 + r() * 0.2), y: h * 0.5 };
  const paths: Vec[][] = [
    wiggle(r, [spawn, { x: w * 0.45, y: h * 0.72 }, mid, { x: w * 0.55, y: h * 0.3 }, bossSpawn], 90, 14),
    wiggle(r, [{ x: 0, y: h * (0.35 + r() * 0.2) }, { x: w * 0.25, y: h * 0.45 }, mid, { x: w * 0.75, y: h * 0.55 }, { x: w, y: h * (0.45 + r() * 0.2) }], 110, 14),
    wiggle(r, [{ x: w * 0.75, y: h * 0.55 }, { x: w * 0.82, y: h * 0.27 }, { x: w * 0.7, y: 120 }], 80, 12),
  ];
  const open: Circle[] = [
    { x: spawn.x, y: spawn.y, r: 240 },
    { x: mid.x, y: mid.y, r: 260 },
    { x: bossSpawn.x, y: bossSpawn.y, r: 280 },
  ];
  for (let i = 0; i < 6; i++) open.push({ x: 360 + r() * (w - 720), y: 360 + r() * (h - 720), r: 140 + r() * 140 });
  for (let y = 0; y < m.rows; y++)
    for (let x = 0; x < m.cols; x++) {
      const p = { x: (x + 0.5) * CELL, y: (y + 0.5) * CELL };
      if (distToPaths(paths, p) < 70) m.ground[y * m.cols + x] = G.PATH;
    }
  for (let i = 0; i < 14; i++) {
    const cx = 300 + r() * (w - 600);
    const cy = 300 + r() * (h - 600);
    if (Math.hypot(cx - spawn.x, cy - spawn.y) < 400) continue;
    blob(m, r, cx, cy, 110 + r() * 150, G.TALL, G.GRASS);
  }
  m.spawn = spawn;
  m.bossSpawn = bossSpawn;
  m.open = open;
  plantTrees(m, r, open, 170, 70);
  scatterDecor(m, r, 420);
  return finish(m);
}

// ------------------------------------------------------------------------------------------------- lake (Suicune)

function makeLake(seed: number): HuntMap {
  const r = rng(seed ^ 0x1a4e);
  const w = 3200;
  const h = 2432;
  const m = newMap('lake', seed, w, h);
  const cx = w / 2;
  const cy = 1080;
  const rx = 960;
  const ry = 560;
  const a1 = r() * 6.28;
  const a2 = r() * 6.28;
  const inLake = (x: number, y: number) => {
    const a = Math.atan2((y - cy) / ry, (x - cx) / rx);
    const k = 1 + 0.12 * Math.sin(a * 3 + a1) + 0.07 * Math.sin(a * 5 + a2);
    return Math.hypot((x - cx) / rx, (y - cy) / ry) < k;
  };
  for (let y = 0; y < m.rows; y++)
    for (let x = 0; x < m.cols; x++) if (inLake((x + 0.5) * CELL, (y + 0.5) * CELL)) m.ground[y * m.cols + x] = G.WATER;
  // a walking path ringing the lake, from the south camp to the north shore exit
  const ring: Vec[] = [];
  for (let i = 0; i <= 40; i++) {
    const a = (i / 40) * Math.PI * 2 + Math.PI / 2;
    ring.push({ x: cx + Math.cos(a) * (rx * 1.2 + 140), y: cy + Math.sin(a) * (ry * 1.2 + 150) });
  }
  const paths = [ring, [{ x: cx, y: h - 120 }, { x: cx, y: cy + ry * 1.2 + 150 }], [{ x: cx, y: cy - ry * 1.2 - 150 }, { x: cx, y: 0 }]];
  for (let y = 0; y < m.rows; y++)
    for (let x = 0; x < m.cols; x++) {
      const i = y * m.cols + x;
      if (m.ground[i] !== G.GRASS) continue;
      if (distToPaths(paths, { x: (x + 0.5) * CELL, y: (y + 0.5) * CELL }) < 62) m.ground[i] = G.PATH;
    }
  for (let i = 0; i < 16; i++) {
    const bx = 200 + r() * (w - 400);
    const by = 200 + r() * (h - 400);
    if (inLake(bx, by) || Math.hypot(bx - cx, by - (h - 280)) < 380) continue;
    blob(m, r, bx, by, 100 + r() * 130, G.TALL, G.GRASS);
  }
  m.spawn = { x: cx, y: h - 300 };
  m.bossSpawn = { x: cx + (r() - 0.5) * 600, y: cy - 100 };
  const exit = { x: cx, y: -70 };
  m.exits = [exit];
  // keep the shoreline (one cell of land around the water) and the exit corridor free of trees
  const avoid: Circle[] = [{ x: m.spawn.x, y: m.spawn.y, r: 260 }, { x: cx, y: 120, r: 190 }, { x: cx, y: cy - ry - 120, r: 200 }];
  for (let y = 0; y < m.rows; y++)
    for (let x = 0; x < m.cols; x++)
      if (m.ground[y * m.cols + x] === G.WATER) {
        const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
          const nx = x + dx;
          const ny = y + dy;
          return nx >= 0 && ny >= 0 && nx < m.cols && ny < m.rows && m.ground[ny * m.cols + nx] !== G.WATER;
        });
        if (edge) avoid.push({ x: (x + 0.5) * CELL, y: (y + 0.5) * CELL, r: 70 });
      }
  m.open = [{ x: cx - rx - 120, y: cy, r: 200 }, { x: cx + rx + 120, y: cy, r: 200 }, { x: cx, y: cy - ry - 140, r: 200 }, { x: cx, y: cy + ry + 160, r: 200 }];
  plantTrees(m, r, avoid, 170, 40);
  scatterDecor(m, r, 380);
  // lilies and shallow rocks on the water (no collision: Suicune runs over them)
  for (let i = 0; i < 70; i++) {
    const x = Math.floor((cx + (r() - 0.5) * rx * 2.2) / 32) * 32;
    const y = Math.floor((cy + (r() - 0.5) * ry * 2.2) / 32) * 32;
    let wet = true;
    for (let dy = -48; dy <= 80 && wet; dy += 32) for (let dx = -48; dx <= 80 && wet; dx += 32) wet = isWater(m, x + dx, y + dy);
    if (!wet) continue;
    m.decor.push({ x, y, sprite: r() < 0.8 ? 'lilies' : 'boulder_g' });
  }
  return finish(m);
}

// ------------------------------------------------------------------------------------------------- tower (Ho-Oh)

function makeTower(seed: number): HuntMap {
  const r = rng(seed ^ 0x40e);
  const w = 2560;
  const h = 1920;
  const m = newMap('tower', seed, w, h);
  for (let y = 0; y < m.rows; y++)
    for (let x = 0; x < m.cols; x++) {
      const wall = x === 0 || x === m.cols - 1 || y <= 1 || y === m.rows - 1;
      m.ground[y * m.cols + x] = wall ? G.WALL : G.FLOOR;
    }
  const cx = w / 2;
  const cy = h / 2 + 40;
  m.spawn = { x: cx, y: h - 230 };
  m.bossSpawn = { x: cx, y: cy - 120 };
  m.exits = [{ x: cx, y: -90 }];
  m.open = [{ x: cx, y: cy, r: 300 }, { x: cx - 700, y: cy, r: 200 }, { x: cx + 700, y: cy, r: 200 }, { x: cx, y: 420, r: 200 }];
  // a ring of charred pillars like the Burned Tower's, plus a few in the corners
  const n = 12;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.PI / n;
    const x = cx + Math.cos(a) * 720;
    const y = cy + Math.sin(a) * 470;
    if (Math.hypot(x - m.spawn.x, y - m.spawn.y) < 260) continue;
    m.props.push({ x: Math.round(x), y: Math.round(y), sprite: 'pillar', tall: true, dark: true });
  }
  for (const [x, y] of [[300, 380], [w - 300, 380], [300, h - 300], [w - 300, h - 300]]) m.props.push({ x, y, sprite: 'pillar', tall: true, dark: true });
  // rubble: charred crates, rock piles, burnt trunks
  const rubble = ['crate_a', 'crate_b', 'rock_pile', 'boulder_b', 'dead_tree', 'stump', 'rock_pile'];
  const taken: Vec[] = m.props.map((p) => ({ x: p.x, y: p.y }));
  for (let i = 0; i < 40 && taken.length < 34; i++) {
    const x = 200 + r() * (w - 400);
    const y = 300 + r() * (h - 520);
    if (Math.hypot(x - m.spawn.x, y - m.spawn.y) < 300 || Math.hypot(x - cx, y - cy) < 330) continue;
    if (taken.some((t) => Math.hypot(t.x - x, t.y - y) < 170)) continue;
    taken.push({ x, y });
    const s = rubble[Math.floor(r() * rubble.length)];
    m.props.push({ x: Math.round(x), y: Math.round(y), sprite: s, tall: s === 'crate_a' || s === 'crate_b' || s === 'dead_tree', dark: true });
  }
  for (let i = 0; i < 30; i++) m.scorch.push({ x: 120 + r() * (w - 240), y: 200 + r() * (h - 320), r: 50 + r() * 70 });
  for (let i = 0; i < 10; i++) {
    const x = Math.floor((200 + r() * (w - 400)) / 64) * 64;
    const y = Math.floor((260 + r() * (h - 460)) / 64) * 64;
    m.decor.push({ x, y, sprite: r() < 0.5 ? 'room_dark' : 'manhole' });
  }
  return finish(m);
}

export function makeMap(kind: MapKind, seed: number): HuntMap {
  return kind === 'lake' ? makeLake(seed) : kind === 'tower' ? makeTower(seed) : makeForest(seed);
}

// ------------------------------------------------------------------------------------------------- collision

/**
 * Pushes a circle of radius `rad` out of props, walls (and water when `blockWater`) and keeps it inside the map.
 * Mutates `p`.
 */
export function collide(m: HuntMap, p: Vec, rad: number, blockWater = true): void {
  const gx0 = Math.floor(p.x / m.gcell);
  const gy0 = Math.floor(p.y / m.gcell);
  for (let gx = gx0 - 1; gx <= gx0 + 1; gx++)
    for (let gy = gy0 - 1; gy <= gy0 + 1; gy++) {
      const arr = m.grid.get(gx * 1000 + gy);
      if (!arr) continue;
      for (const i of arr) {
        const t = m.circles[i];
        const dx = p.x - t.x;
        const dy = p.y - t.y;
        const d = Math.hypot(dx, dy);
        const min = t.r + rad;
        if (d < min && d > 0.001) {
          p.x = t.x + (dx / d) * min;
          p.y = t.y + (dy / d) * min;
        }
      }
    }
  // solid cells: if the centre is inside one, hop to the nearest free cell; otherwise push out of the edges
  const ccx = Math.floor(p.x / CELL);
  const ccy = Math.floor(p.y / CELL);
  if (solidCell(m, ccx, ccy, blockWater)) {
    let best: Vec | null = null;
    let bd = Infinity;
    for (let rr = 1; rr < 12 && !best; rr++)
      for (let dy = -rr; dy <= rr; dy++)
        for (let dx = -rr; dx <= rr; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== rr) continue;
          const nx = ccx + dx;
          const ny = ccy + dy;
          if (nx < 0 || ny < 0 || nx >= m.cols || ny >= m.rows || solidCell(m, nx, ny, blockWater)) continue;
          // nearest point of that cell to p
          const qx = Math.max(nx * CELL + rad, Math.min((nx + 1) * CELL - rad, p.x));
          const qy = Math.max(ny * CELL + rad, Math.min((ny + 1) * CELL - rad, p.y));
          const d = Math.hypot(qx - p.x, qy - p.y);
          if (d < bd) {
            bd = d;
            best = { x: qx, y: qy };
          }
        }
    if (best) {
      p.x = best.x;
      p.y = best.y;
    }
  } else {
    const r0x = Math.floor((p.x - rad) / CELL);
    const r1x = Math.floor((p.x + rad) / CELL);
    const r0y = Math.floor((p.y - rad) / CELL);
    const r1y = Math.floor((p.y + rad) / CELL);
    for (let cy = r0y; cy <= r1y; cy++)
      for (let cx = r0x; cx <= r1x; cx++) {
        if (!solidCell(m, cx, cy, blockWater)) continue;
        const qx = Math.max(cx * CELL, Math.min((cx + 1) * CELL, p.x));
        const qy = Math.max(cy * CELL, Math.min((cy + 1) * CELL, p.y));
        const dx = p.x - qx;
        const dy = p.y - qy;
        const d = Math.hypot(dx, dy);
        if (d < rad && d > 0.0001) {
          p.x = qx + (dx / d) * rad;
          p.y = qy + (dy / d) * rad;
        }
      }
  }
  p.x = Math.max(30, Math.min(m.w - 30, p.x));
  p.y = Math.max(30, Math.min(m.h - 30, p.y));
}

/** nearest walkable (non-water, non-wall) point to p, searching outward cell by cell */
export function nearestLand(m: HuntMap, p: Vec): Vec {
  const q = { x: p.x, y: p.y };
  collide(m, q, 14, true);
  return q;
}

/** nearest water cell centre to p (for Suicune), or null */
export function nearestWater(m: HuntMap, p: Vec, maxCells = 40): Vec | null {
  const ccx = Math.floor(p.x / CELL);
  const ccy = Math.floor(p.y / CELL);
  for (let rr = 0; rr < maxCells; rr++)
    for (let dy = -rr; dy <= rr; dy++)
      for (let dx = -rr; dx <= rr; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== rr) continue;
        const nx = ccx + dx;
        const ny = ccy + dy;
        if (nx < 0 || ny < 0 || nx >= m.cols || ny >= m.rows) continue;
        if (m.ground[ny * m.cols + nx] === G.WATER) return { x: (nx + 0.5) * CELL, y: (ny + 0.5) * CELL };
      }
  return null;
}
