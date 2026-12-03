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

function lerpColor(a: number, b: number, t: number): number {
  const k = Math.max(0, Math.min(1, t));
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return (Math.round(ar + (br - ar) * k) << 16)
    | (Math.round(ag + (bg - ag) * k) << 8)
    | Math.round(ab + (bb - ab) * k);
}

function atlasCoords(f: number, cols: number, rows: number) {
  const col = f % cols;
  const row = Math.floor(f / cols);
  return {
    u0: col / cols,
    v0: row / rows,
    u1: (col + 1) / cols,
    v1: (row + 1) / rows,
  };
}

export class Fx {
  constructor(
    private fire: WebGLTexture,
    private fireRetro: WebGLTexture,
    private smoke: WebGLTexture,
    private glow: WebGLTexture,
    private ring: WebGLTexture,
    private white: WebGLTexture,
  ) {}

  drawParticles(batch: SpriteBatch, particles: ParticleView[], max: number, hdr = false) {
    const n = Math.min(particles.length, max);
    for (let i = 0; i < n; i++) {
      const p = particles[i];
      if (p.life <= 0) continue;
      const s = 2.6 + Math.min(4.4, p.life * 4.2);
      batch.push({
        tex: this.glow,
        x: p.x,
        y: p.y,
        w: s * 2.2,
        h: s * 2.2,
        color: p.color,
        alpha: Math.min(1, p.life),
        hdr: hdr ? 1.55 : 1,
      });
    }
  }

  /** Alpha-blended soot illuminated near the blast core, drawn before additive fire. */
  drawSmoke(batch: SpriteBatch, blasts: BlastView[], now: number, frameBlend = true) {
    for (const b of blasts) {
      const dur = blastMs(b.style);
      const age = now - b.born;
      if (age < 0 || age > dur) continue;
      const e = age / dur;
      const isMig = b.style === 'mig';
      const puffs = isMig ? 9 : 5;
      const fade = Math.pow(1 - e, 0.75) * (isMig ? 0.5 : 0.26);
      if (fade <= 0.01) continue;

      const fFloat = e * (SMOKE_FRAMES - 1);
      const f0 = Math.min(SMOKE_FRAMES - 1, Math.floor(fFloat));
      const f1 = Math.min(SMOKE_FRAMES - 1, f0 + 1);
      const blend = frameBlend ? fFloat - f0 : 0;
      const uv0 = atlasCoords(f0, SMOKE_COLS, SMOKE_ROWS);
      const uv1 = atlasCoords(f1, SMOKE_COLS, SMOKE_ROWS);
      const coreWarmth = Math.pow(1 - Math.min(1, e * 1.45), 1.3);

      for (let i = 0; i < puffs; i++) {
        const r = rand(b.seed, i + 3);
        const ang = r * TAU;
        const dist = b.radius * (0.1 + e * (0.5 + r * 0.7));
        const size = b.radius * (0.7 + r * 0.7) * (0.6 + e * 1.4);
        const rot = ang + e * (r - 0.5) * 2;
        const lit = coreWarmth * (1 - r * 0.55);
        batch.push({
          tex: this.smoke,
          x: b.x + Math.cos(ang) * dist,
          y: b.y + Math.sin(ang) * dist - b.radius * e * 0.18,
          w: size, h: size, rot,
          ...uv0,
          u0Next: uv1.u0, v0Next: uv1.v0, u1Next: uv1.u1, v1Next: uv1.v1,
          blend,
          color: lerpColor(0x8a827d, 0xffaa5c, lit * 0.85),
          alpha: fade * (0.55 + r * 0.45),
        });
      }
    }
  }

  /** Upper soot puffs over the fire so blasts have volumetric depth instead of a flat orb. */
  drawSmokeTop(batch: SpriteBatch, blasts: BlastView[], now: number, frameBlend = true) {
    for (const b of blasts) {
      const dur = blastMs(b.style);
      const age = now - b.born;
      if (age < 0 || age > dur) continue;
      const e = age / dur;
      if (e < 0.08) continue;
      const isMig = b.style === 'mig';
      const count = isMig ? 6 : 2;
      const fade = Math.pow(1 - e, 1.2) * (isMig ? 0.5 : 0.3);

      const fFloat = e * (SMOKE_FRAMES - 1);
      const f0 = Math.min(SMOKE_FRAMES - 1, Math.floor(fFloat));
      const f1 = Math.min(SMOKE_FRAMES - 1, f0 + 1);
      const blend = frameBlend ? fFloat - f0 : 0;
      const uv0 = atlasCoords(f0, SMOKE_COLS, SMOKE_ROWS);
      const uv1 = atlasCoords(f1, SMOKE_COLS, SMOKE_ROWS);

      for (let i = 0; i < count; i++) {
        const r = rand(b.seed, i + 501);
        const ang = -Math.PI / 2 + (r - 0.5) * 1.8;
        const dist = b.radius * (0.25 + e * 0.7) * (0.4 + r);
        const size = b.radius * (0.45 + r * 0.55) * (0.6 + e);
        batch.push({
          tex: this.smoke,
          x: b.x + Math.cos(ang) * dist,
          y: b.y + Math.sin(ang) * dist,
          w: size, h: size,
          rot: ang,
          ...uv0,
          u0Next: uv1.u0, v0Next: uv1.v0, u1Next: uv1.u1, v1Next: uv1.v1,
          blend,
          alpha: fade * (0.6 + r * 0.4),
        });
      }
    }
  }

  /** Additive fire, velocity-aligned sparks, debris, and MiG secondaries. */
  drawFire(
    body: SpriteBatch,
    batch: SpriteBatch,
    blasts: BlastView[],
    now: number,
    _cell: number,
    maxSparks: number,
    retro = false,
    hdr = false,
    frameBlend = true,
  ) {
    for (const b of blasts) {
      const dur = blastMs(b.style);
      const age = now - b.born;
      if (age < 0 || age > dur) continue;
      const e = age / dur;
      const isMig = b.style === 'mig';
      // Fix retro look at birth so the final kill of wave 5 keeps its 8-bit fire.
      const blastRetro = b.retro ?? retro;
      const fireTex = blastRetro ? this.fireRetro : this.fire;
      const fade = Math.pow(1 - e, 0.72);
      const radius = b.radius * (0.35 + 1.15 * Math.pow(e, 0.45));

      const fFloat = Math.pow(e, 0.7) * (EXPLOSION_FRAMES - 1);
      const f0 = Math.min(EXPLOSION_FRAMES - 1, Math.floor(fFloat));
      const f1 = Math.min(EXPLOSION_FRAMES - 1, f0 + 1);
      const blend = !blastRetro && frameBlend ? fFloat - f0 : 0;
      const uv0 = atlasCoords(f0, EXPLOSION_COLS, EXPLOSION_ROWS);
      const uv1 = atlasCoords(f1, EXPLOSION_COLS, EXPLOSION_ROWS);

      const layers = blastRetro || isMig ? 2 : 3;
      const hdrCore = hdr ? (isMig ? 2.1 : 1.75) : 1.0;

      for (let i = 0; i < layers; i++) {
        const r = rand(b.seed, i + 11);
        const scale = 3.0 - i * 0.55 + r * 0.2;
        const rot = r * TAU + e * (r - 0.5) * 1.4;
        body.push({
          tex: fireTex,
          x: b.x + (r - 0.5) * radius * 0.16,
          y: b.y + (rand(b.seed, i + 29) - 0.5) * radius * 0.16,
          w: radius * scale, h: radius * scale,
          rot,
          ...uv0,
          u0Next: uv1.u0, v0Next: uv1.v0, u1Next: uv1.u1, v1Next: uv1.v1,
          blend,
          alpha: Math.min(1, fade * (0.52 + i * 0.2)),
          color: i === 0 ? 0xffffff : i === 1 ? 0xffd49a : 0xff9a50,
          hdr: i === 0 ? hdrCore : hdr ? 1.35 : 1.0,
        });
      }

      if (!blastRetro) {
        batch.push({
          tex: this.glow,
          x: b.x,
          y: b.y,
          w: radius * 1.9,
          h: radius * 1.9,
          alpha: fade * (isMig ? 0.16 : 0.22),
          color: paletteFor(b.kind),
          hdr: hdr ? 1.45 : 1.0,
        });
        if (isMig) {
          batch.push({
            tex: this.glow,
            x: b.x,
            y: b.y,
            w: radius * 1.0,
            h: radius * 1.0,
            alpha: fade * 0.18,
            color: 0xffa050,
            hdr: hdr ? 1.9 : 1.0,
          });
        }
      }

      // Velocity-aligned sparks with subtle curl drift.
      const count = Math.min(maxSparks, Math.round((isMig ? 64 : 16 + radius / 5.5) * (blastRetro ? 0.55 : 1)));
      for (let i = 0; i < count; i++) {
        const r = rand(b.seed, i + 101);
        const r2 = rand(b.seed, i + 211);
        const ang = r * TAU + Math.sin(e * 4.0 + r * 9.0) * 0.16;
        const sp = 0.35 + r2 * 1.15;
        const dist = radius * (0.2 + e * 2.15) * sp;
        const sx = b.x + Math.cos(ang) * dist;
        const sy = b.y + Math.sin(ang) * dist + e * e * radius * 0.5;
        const speed = (1 - e * 0.55) * sp;
        const thickness = Math.max(1.1, (isMig ? 3.4 : 2.6) * (1 - e * 0.75) * (0.5 + r));
        const streakLen = thickness * (2.6 + speed * 4.5);
        const colors = [0xffffff, 0xffe08a, 0xff8a3d, 0xff5a2a];
        batch.push({
          tex: blastRetro ? this.white : this.glow,
          x: sx,
          y: sy,
          w: streakLen,
          h: thickness * (blastRetro ? 1 : 1.8),
          rot: ang,
          color: colors[i % 4],
          alpha: fade * 0.95,
          hdr: hdr ? 1.65 : 1.0,
        });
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
          const sf = Math.pow(e2, 0.7) * (EXPLOSION_FRAMES - 1);
          const sf0 = Math.min(EXPLOSION_FRAMES - 1, Math.floor(sf));
          const sf1 = Math.min(EXPLOSION_FRAMES - 1, sf0 + 1);
          const suv0 = atlasCoords(sf0, EXPLOSION_COLS, EXPLOSION_ROWS);
          const suv1 = atlasCoords(sf1, EXPLOSION_COLS, EXPLOSION_ROWS);
          body.push({
            tex: fireTex,
            x: b.x + b.radius * sec.dx * (0.4 + e),
            y: b.y + b.radius * sec.dy * (0.4 + e),
            w: r2 * 2.1, h: r2 * 2.1,
            rot: b.seed + i,
            ...suv0,
            u0Next: suv1.u0, v0Next: suv1.v0, u1Next: suv1.u1, v1Next: suv1.v1,
            blend: !blastRetro && frameBlend ? sf - sf0 : 0,
            alpha: f2 * 0.75,
            hdr: hdr ? 1.8 : 1.0,
          });
          batch.push({
            tex: this.glow,
            x: b.x + b.radius * sec.dx * (0.4 + e),
            y: b.y + b.radius * sec.dy * (0.4 + e),
            w: r2 * 3.4, h: r2 * 3.4,
            alpha: f2 * 0.65,
            color: 0xffc070,
            hdr: hdr ? 1.6 : 1.0,
          });
        }
      }
    }
  }

  drawReticle(batch: SpriteBatch, x: number, y: number, _active: boolean) {
    // 19px across: small enough to sit on a drone, big enough to find.
    const s = 7;
    batch.push({ tex: this.white, x: x - s / 2 - 2.5, y, w: s, h: 1.5, color: 0x67e8f9, alpha: 0.9 });
    batch.push({ tex: this.white, x: x + s / 2 + 2.5, y, w: s, h: 1.5, color: 0x67e8f9, alpha: 0.9 });
    batch.push({ tex: this.white, x, y: y - s / 2 - 2.5, w: 1.5, h: s, color: 0x67e8f9, alpha: 0.9 });
    batch.push({ tex: this.white, x, y: y + s / 2 + 2.5, w: 1.5, h: s, color: 0x67e8f9, alpha: 0.9 });
    batch.push({ tex: this.white, x, y, w: 1.6, h: 1.6, color: 0xffffff, alpha: 0.95 });
  }

  drawHelper(batch: SpriteBatch, x: number, y: number, now: number) {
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
