import { SpriteBatch } from './batch';
import type { BlastView, ParticleView } from './types';
import { EXPLOSION_COLS, EXPLOSION_FRAMES, EXPLOSION_ROWS } from './bake/explosions';
import { SMOKE_COLS, SMOKE_FRAMES, SMOKE_ROWS } from './bake/smoke';

const STYLE_MS: Record<string, number> = { simple: 460, streak: 560, advanced: 720, bloom: 900, mig: 1200 };
const TAU = Math.PI * 2;

const PALETTE: Record<string, number> = {
  basic: 0xffc107, swooper: 0xff7800, weaver: 0xffc107, swarm: 0x86efac, tank: 0xffd500,
  cruise: 0xffbe5a, fpv: 0xffc107, ballistic: 0xfff0b4,
  kab: 0xff7800, aviation: 0xffd500,
};
export const paletteFor = (kind: string) => PALETTE[kind] ?? PALETTE.basic;
export const blastMs = (style: string) => STYLE_MS[style] ?? 600;

const rand = (seed: number, i: number) => {
  const x = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

export class Fx {
  constructor(
    private fire: WebGLTexture,
    private fireRetro: WebGLTexture,
    private smoke: WebGLTexture,
    private glow: WebGLTexture,
    private ring: WebGLTexture,
    private white: WebGLTexture,
  ) {}

  drawParticles(batch: SpriteBatch, particles: ParticleView[], max: number) {
    const n = Math.min(particles.length, max);
    for (let i = 0; i < n; i++) {
      const p = particles[i];
      if (p.life <= 0) continue;
      const s = 3 + Math.min(4, p.life * 4);
      batch.push({ tex: this.white, x: p.x, y: p.y, w: s, h: s, color: p.color, alpha: Math.min(1, p.life) });
    }
  }

  /** Alpha-blended soot, drawn before the additive fire. */
  drawSmoke(batch: SpriteBatch, blasts: BlastView[], now: number) {
    for (const b of blasts) {
      const dur = blastMs(b.style);
      const age = now - b.born;
      if (age < 0 || age > dur) continue;
      const e = age / dur;
      const isMig = b.style === 'mig';
      const puffs = isMig ? 9 : 5;
      const fade = Math.pow(1 - e, 0.75) * (isMig ? 0.5 : 0.24);
      if (fade <= 0.01) continue;
      for (let i = 0; i < puffs; i++) {
        const r = rand(b.seed, i + 3);
        const ang = r * TAU;
        const dist = b.radius * (0.1 + e * (0.5 + r * 0.7));
        const size = b.radius * (0.7 + r * 0.7) * (0.6 + e * 1.4);
        const frame = Math.min(SMOKE_FRAMES - 1, Math.floor(e * SMOKE_FRAMES));
        const col = frame % SMOKE_COLS;
        const row = Math.floor(frame / SMOKE_COLS);
        const rot = ang + e * (r - 0.5) * 2;
        batch.push({
          tex: this.smoke,
          x: b.x + Math.cos(ang) * dist,
          y: b.y + Math.sin(ang) * dist - b.radius * e * 0.18,
          w: size, h: size, rot,
          u0: col / SMOKE_COLS, v0: row / SMOKE_ROWS,
          u1: (col + 1) / SMOKE_COLS, v1: (row + 1) / SMOKE_ROWS,
          alpha: fade * (0.55 + r * 0.45),
        });
      }
    }
  }

  /** A few soot puffs over the fire, so the blast has depth instead of a flat orb. */
  drawSmokeTop(batch: SpriteBatch, blasts: BlastView[], now: number) {
    for (const b of blasts) {
      const dur = blastMs(b.style);
      const age = now - b.born;
      if (age < 0 || age > dur) continue;
      const e = age / dur;
      if (e < 0.08) continue;
      const isMig = b.style === 'mig';
      const count = isMig ? 6 : 2;
      const fade = Math.pow(1 - e, 1.2) * (isMig ? 0.5 : 0.3);
      for (let i = 0; i < count; i++) {
        const r = rand(b.seed, i + 501);
        const ang = -Math.PI / 2 + (r - 0.5) * 1.8;
        const dist = b.radius * (0.25 + e * 0.7) * (0.4 + r);
        const size = b.radius * (0.45 + r * 0.55) * (0.6 + e);
        const frame = Math.min(SMOKE_FRAMES - 1, Math.floor(e * SMOKE_FRAMES));
        const col = frame % SMOKE_COLS;
        const row = Math.floor(frame / SMOKE_COLS);
        batch.push({
          tex: this.smoke,
          x: b.x + Math.cos(ang) * dist,
          y: b.y + Math.sin(ang) * dist,
          w: size, h: size,
          rot: ang,
          u0: col / SMOKE_COLS, v0: row / SMOKE_ROWS,
          u1: (col + 1) / SMOKE_COLS, v1: (row + 1) / SMOKE_ROWS,
          alpha: fade * (0.6 + r * 0.4),
        });
      }
    }
  }

  /** Additive fire, sparks, debris, rings and the MiG secondaries. */
  drawFire(body: SpriteBatch, batch: SpriteBatch, blasts: BlastView[], now: number, _cell: number, maxSparks: number, retro = false) {
    for (const b of blasts) {
      const dur = blastMs(b.style);
      const age = now - b.born;
      if (age < 0 || age > dur) continue;
      const e = age / dur;
      const isMig = b.style === 'mig';
      // The look is fixed when the blast is born, so the final kill of wave 5
      // keeps its retro fire even after the wave counter has moved on.
      const blastRetro = b.retro ?? retro;
      const fireTex = blastRetro ? this.fireRetro : this.fire;
      const fade = Math.pow(1 - e, 0.72);
      const radius = b.radius * (0.35 + 1.15 * Math.pow(e, 0.45));
      const frame = Math.min(EXPLOSION_FRAMES - 1, Math.floor(Math.pow(e, 0.7) * EXPLOSION_FRAMES));
      const col = frame % EXPLOSION_COLS;
      const row = Math.floor(frame / EXPLOSION_COLS);
      const u0 = col / EXPLOSION_COLS, u1 = (col + 1) / EXPLOSION_COLS;
      const v0 = row / EXPLOSION_ROWS, v1 = (row + 1) / EXPLOSION_ROWS;
      const layers = blastRetro || isMig ? 2 : 3;

      for (let i = 0; i < layers; i++) {
        const r = rand(b.seed, i + 11);
        const scale = (isMig ? 3.0 : 3.0) - i * 0.55 + r * 0.2;
        const rot = r * TAU + e * (r - 0.5) * 1.4;
        body.push({
          tex: fireTex,
          x: b.x + (r - 0.5) * radius * 0.16,
          y: b.y + (rand(b.seed, i + 29) - 0.5) * radius * 0.16,
          w: radius * scale, h: radius * scale,
          rot, u0, v0, u1, v1,
          alpha: Math.min(1, fade * (0.5 + i * 0.2)),
          color: i === 0 ? 0xffffff : i === 1 ? 0xffd49a : 0xff9a50,
        });
      }

      // Glow bed: small, dim, colour-graded. The fire carries the shape.
      // Retro blasts skip the halo entirely; it is the smooth part that made
      // wave 1 look like a modern engine.
      if (!blastRetro) {
        batch.push({ tex: this.glow, x: b.x, y: b.y, w: radius * 1.8, h: radius * 1.8, alpha: fade * (isMig ? 0.14 : 0.2), color: paletteFor(b.kind) });
        if (isMig) {
          batch.push({ tex: this.glow, x: b.x, y: b.y, w: radius * 0.9, h: radius * 0.9, alpha: fade * 0.14, color: 0xffa050 });
        }
      }

      // The screen-space shockwave owns the ring; no sprite bubble.

      // Sparks and debris.
      const count = Math.min(maxSparks, Math.round((isMig ? 64 : 14 + radius / 6) * (blastRetro ? 0.55 : 1)));
      for (let i = 0; i < count; i++) {
        const r = rand(b.seed, i + 101);
        const ang = r * TAU;
        const sp = 0.3 + rand(b.seed, i + 211) * 1.1;
        const dist = radius * (0.2 + e * 2.1) * sp;
        const sx = b.x + Math.cos(ang) * dist;
        const sy = b.y + Math.sin(ang) * dist + e * e * radius * 0.5;
        const s = Math.max(1, (isMig ? 4 : 3) * (1 - e) * (0.6 + r));
        const colors = [0xffffff, 0xffe08a, 0xff8a3d, 0xd52b1e];
        batch.push({ tex: this.white, x: sx, y: sy, w: s, h: s * (1.2 + r), rot: ang, color: colors[i % 4], alpha: fade * 0.95 });
      }

      const debris = isMig ? 16 : 4;
      for (let i = 0; i < debris; i++) {
        const r = rand(b.seed, i + 307);
        const ang = r * TAU;
        const dist = radius * (0.3 + e * 1.7);
        const s = (1.4 + r * 2.2) * (1 - e * 0.7) * (isMig ? 1.6 : 1);
        batch.push({
          tex: this.white,
          x: b.x + Math.cos(ang) * dist,
          y: b.y + Math.sin(ang) * dist + e * e * radius * 0.35,
          w: s * 0.6, h: s * 1.8, rot: ang + e * 7,
          color: isMig
            ? (i % 6 === 0 ? 0xd52b1e : i % 2 ? 0x64748b : 0x334155)
            : (i % 3 === 0 ? 0xffffff : i % 3 === 1 ? 0x0039a6 : 0xd52b1e),
          alpha: fade * 0.75,
        });
      }

      // MiG secondaries: three delayed blooms around the main fireball.
      if (isMig) {
        const secs = [
          { at: 0.12, dx: -0.55, dy: 0.25, r: 0.5 },
          { at: 0.2, dx: 0.5, dy: -0.2, r: 0.42 },
          { at: 0.3, dx: 0.15, dy: 0.55, r: 0.38 },
        ];
        for (let i = 0; i < secs.length; i++) {
          const sec = secs[i];
          if (e < sec.at) continue;
          const e2 = Math.min(1, (e - sec.at) / 0.5);
          const r2 = radius * sec.r;
          const f2 = Math.pow(1 - e2, 0.7);
          body.push({
            tex: fireTex,
            x: b.x + b.radius * sec.dx * (0.4 + e),
            y: b.y + b.radius * sec.dy * (0.4 + e),
            w: r2 * 2.1, h: r2 * 2.1,
            rot: b.seed + i,
            u0, v0, u1, v1, alpha: f2 * 0.7,
          });
          batch.push({
            tex: this.glow, x: b.x + b.radius * sec.dx * (0.4 + e),
            y: b.y + b.radius * sec.dy * (0.4 + e),
            w: r2 * 3.4, h: r2 * 3.4, alpha: f2 * 0.7, color: 0xffc070,
          });
        }
      }
    }
  }

  drawReticle(batch: SpriteBatch, x: number, y: number, _active: boolean) {
    // Small enough not to cover the drone it is aimed at.
    const s = 12;
    batch.push({ tex: this.white, x: x - s / 2 - 3, y, w: s, h: 2, color: 0x67e8f9, alpha: 0.9 });
    batch.push({ tex: this.white, x: x + s / 2 + 3, y, w: s, h: 2, color: 0x67e8f9, alpha: 0.9 });
    batch.push({ tex: this.white, x, y: y - s / 2 - 3, w: 2, h: s, color: 0x67e8f9, alpha: 0.9 });
    batch.push({ tex: this.white, x, y: y + s / 2 + 3, w: 2, h: s, color: 0x67e8f9, alpha: 0.9 });
    batch.push({ tex: this.white, x, y, w: 2.5, h: 2.5, color: 0xffffff, alpha: 0.95 });
  }

  drawHelper(batch: SpriteBatch, x: number, y: number, now: number) {
    // A real ring of ticks around the tap point: this is the tutorial circle.
    const r = 34;
    const a = 0.5 + 0.28 * Math.sin(now * 0.006);
    const dots = 24;
    for (let i = 0; i < dots; i++) {
      const ang = (i / dots) * TAU;
      const len = i % 6 === 0 ? 9 : 5;
      batch.push({
        tex: this.white,
        x: x + Math.cos(ang) * r,
        y: y + Math.sin(ang) * r,
        w: 2, h: len,
        rot: ang - Math.PI / 2,
        color: 0x67e8f9,
        alpha: a,
      });
    }
    batch.push({ tex: this.white, x, y, w: 3, h: 3, color: 0xa5f3fc, alpha: Math.min(1, a + 0.2) });
  }
}
