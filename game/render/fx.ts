// Cosmetic effects driven by sim GameEvents: particles, floating numbers, screen shake, banners, beams.

import type { GameEvent, LegendAttack } from '../sim/types';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: string;
  size: number;
  drag: number;
}

interface Num {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  big: boolean;
}

interface Ring {
  x: number;
  y: number;
  r: number;
  color: string;
  life: number;
  max: number;
}

interface Release {
  kind: LegendAttack;
  x: number;
  y: number;
  ang: number;
  len: number;
  life: number;
}

const BEAM: Partial<Record<LegendAttack, [string, string]>> = {
  aeroblast: ['147,197,253', '255,255,255'],
  hydropump: ['56,189,248', '224,242,254'],
  sacredfire: ['249,115,22', '254,240,138'],
  bravebird: ['251,146,60', '255,247,237'],
};

export class Fx {
  parts: Particle[] = [];
  nums: Num[] = [];
  rings: Ring[] = [];
  releases: Release[] = [];
  shake = 0;
  banner: { text: string; color: string; life: number } | null = null;
  ballShake = 0;
  flash: { color: string; life: number; max: number } | null = null;

  reset(): void {
    this.flash = null;
    this.parts = [];
    this.nums = [];
    this.rings = [];
    this.releases = [];
    this.shake = 0;
    this.banner = null;
  }

  consume(events: GameEvent[]): void {
    for (const e of events) {
      switch (e.type) {
        case 'dmg':
          this.nums.push({ x: e.x + (Math.random() - 0.5) * 24, y: e.y, text: String(e.amount), color: e.color, life: 0.9, big: !!e.big });
          break;
        case 'shake':
          this.shake = Math.min(22, Math.max(this.shake, e.mag));
          break;
        case 'burst':
          this.burst(e.x, e.y, e.color, e.n, e.speed);
          break;
        case 'text':
          this.nums.push({ x: e.x, y: e.y, text: e.text, color: e.color, life: 1.4, big: false });
          break;
        case 'banner':
          this.banner = { text: e.text, color: e.color, life: 2.8 };
          break;
        case 'ring':
          this.rings.push({ x: e.x, y: e.y, r: e.r, color: e.color, life: 0.6, max: 0.6 });
          break;
        case 'ballShake':
          this.ballShake = 0.45;
          this.shake = Math.max(this.shake, 2 + e.n);
          break;
        case 'flash':
          this.flash = { color: e.color, life: e.dur, max: e.dur };
          break;
        case 'release': {
          this.releases.push({ kind: e.kind, x: e.x, y: e.y, ang: e.ang, len: e.len || 780, life: 0.35 });
          const ca = Math.cos(e.ang);
          const sa = Math.sin(e.ang);
          if (e.kind === 'hydro') for (let i = 0; i < 70; i++) {
            const a = (i / 70) * Math.PI * 2;
            const sp = 260 + Math.random() * 140;
            this.parts.push({ x: e.x + Math.cos(a) * 110, y: e.y + Math.sin(a) * 110, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.55, max: 0.55, color: i % 3 ? '#7dd3fc' : '#e0f2fe', size: 4, drag: 3 });
          }
          if (e.kind === 'gust' || e.kind === 'whirlwind') {
            const R = e.kind === 'gust' ? 135 : 450;
            const n = e.kind === 'gust' ? 40 : 110;
            for (let i = 0; i < n; i++) {
              const a = Math.random() * Math.PI * 2;
              const d = Math.random() * R;
              this.parts.push({ x: e.x + Math.cos(a) * d, y: e.y + Math.sin(a) * d, vx: Math.cos(a + 1.3) * 260, vy: Math.sin(a + 1.3) * 260, life: 0.6, max: 0.6, color: '#e2e8f0', size: 3, drag: 2 });
            }
            this.rings.push({ x: e.x, y: e.y, r: R, color: '#e2e8f0', life: 0.5, max: 0.5 });
          }
          if (e.kind === 'sacredfire' || e.kind === 'bravebird' || e.kind === 'hydropump') {
            const cols = e.kind === 'hydropump' ? ['#7dd3fc', '#e0f2fe', '#38bdf8'] : ['#fb923c', '#fde68a', '#f97316'];
            for (let i = 0; i < 60; i++) {
              const d = Math.random() * (e.len || 600);
              const off = (Math.random() - 0.5) * 80;
              this.parts.push({ x: e.x + ca * d - sa * off, y: e.y + sa * d + ca * off - 30, vx: (Math.random() - 0.5) * 80, vy: -40 - Math.random() * 120, life: 0.7, max: 0.7, color: cols[i % 3], size: 3 + Math.random() * 3, drag: 2 });
            }
          }
          if (e.kind === 'aurora') {
            const cols = ['#a5f3fc', '#f9a8d4', '#c4b5fd', '#bbf7d0'];
            for (let i = 0; i < 90; i++) {
              const a = e.ang + (Math.random() - 0.5) * 1.0;
              const sp = 300 + Math.random() * 300;
              this.parts.push({ x: e.x, y: e.y - 20, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.6, max: 0.6, color: cols[i % 4], size: 4, drag: 1.5 });
            }
          }
          if (e.kind === 'extrasensory') {
            this.rings.push({ x: e.x, y: e.y, r: 130, color: '#e879f9', life: 0.5, max: 0.5 });
            this.rings.push({ x: e.x, y: e.y, r: 80, color: '#f0abfc', life: 0.4, max: 0.4 });
            this.burst(e.x, e.y, '#e879f9', 30, 220);
          }
          if (e.kind === 'mirrorcoat') this.burst(e.x, e.y - 40, '#fef9c3', 30, 160);
          if (e.kind === 'sunnyday') this.burst(e.x, e.y - 60, '#fde68a', 50, 260);
          break;
        }
      }
    }
  }

  burst(x: number, y: number, color: string, n: number, speed: number): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.3 + Math.random() * 0.7);
      this.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 40, life: 0.5 + Math.random() * 0.3, max: 0.8, color, size: 2 + Math.random() * 3, drag: 3 });
    }
  }

  update(dt: number): void {
    for (const p of this.parts) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const f = Math.exp(-p.drag * dt);
      p.vx *= f;
      p.vy *= f;
      p.life -= dt;
    }
    this.parts = this.parts.filter((p) => p.life > 0);
    if (this.parts.length > 1500) this.parts.splice(0, this.parts.length - 1500);
    for (const n of this.nums) {
      n.y -= 38 * dt;
      n.life -= dt;
    }
    this.nums = this.nums.filter((n) => n.life > 0);
    for (const r of this.rings) r.life -= dt;
    this.rings = this.rings.filter((r) => r.life > 0);
    for (const r of this.releases) r.life -= dt;
    this.releases = this.releases.filter((r) => r.life > 0);
    this.shake = Math.max(0, this.shake - dt * 40);
    if (this.flash) {
      this.flash.life -= dt;
      if (this.flash.life <= 0) this.flash = null;
    }
    this.ballShake = Math.max(0, this.ballShake - dt);
    if (this.banner) {
      this.banner.life -= dt;
      if (this.banner.life <= 0) this.banner = null;
    }
  }

  /** world-space effects; ctx already translated by the camera */
  drawWorld(ctx: CanvasRenderingContext2D): void {
    for (const r of this.releases) {
      const k = r.life / 0.35;
      const c = BEAM[r.kind];
      if (!c) continue;
      ctx.save();
      ctx.translate(r.x, r.y - 40);
      ctx.rotate(r.ang);
      const g = ctx.createLinearGradient(0, -60, 0, 60);
      g.addColorStop(0, `rgba(${c[0]},0)`);
      g.addColorStop(0.5, `rgba(${c[1]},${0.95 * k})`);
      g.addColorStop(1, `rgba(${c[0]},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(0, -55 * k - 10, r.len + 20, 110 * k + 20);
      ctx.fillStyle = `rgba(${c[1]},${k})`;
      ctx.fillRect(0, -8, r.len + 20, 16);
      ctx.restore();
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.parts) {
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life / p.max));
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.restore();
    for (const r of this.rings) {
      const k = 1 - r.life / r.max;
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = 1 - k;
      ctx.lineWidth = 4 * (1 - k) + 1;
      ctx.beginPath();
      ctx.ellipse(r.x, r.y, r.r * (0.4 + k * 0.7), r.r * (0.4 + k * 0.7) * 0.75, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.textAlign = 'center';
    for (const n of this.nums) {
      const a = Math.min(1, n.life / 0.4);
      ctx.globalAlpha = a;
      const isNum = /^\d+$/.test(n.text);
      ctx.font = `900 ${isNum ? (n.big ? 22 : 16) : 15}px system-ui, sans-serif`;
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#0b0f17';
      ctx.strokeText(n.text, n.x, n.y);
      ctx.fillStyle = n.color;
      ctx.fillText(n.text, n.x, n.y);
    }
    ctx.globalAlpha = 1;
  }

  /** full-screen flash (rebirth, Sunny Day); screen space */
  drawScreen(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    if (!this.flash) return;
    const k = this.flash.life / this.flash.max;
    ctx.save();
    ctx.globalAlpha = Math.min(1, k * 1.3) * 0.6;
    ctx.fillStyle = this.flash.color;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
}
