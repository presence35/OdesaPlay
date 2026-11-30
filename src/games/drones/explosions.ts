import * as PIXI from 'pixi.js';

// The retro is a decision, not an accident: drones stay chunky, and every blast
// is a deliberately pixelated, oversized firework — stepped rings, square
// sparks, dithered fireball, hard palette steps — with the scale and staging of
// a proper explosion. oko supplied the curves; the art direction is ours.

export type BlastStyle = 'simple' | 'streak' | 'advanced' | 'bloom' | 'mig';

export interface Blast {
  id: number;
  x: number;
  y: number;
  born: number;
  style: BlastStyle;
  kind: string;
  mid: number;
  tint: number;
  droneScale: number;
  // The on-screen scale of the actual threat texture, used for its debris.
  spriteScale?: number;
  radius: number;
  seed: number;
}

const STYLE_MS: Record<BlastStyle, number> = { simple: 460, streak: 560, advanced: 720, bloom: 900, mig: 1200 };
export const blastMs = (style: BlastStyle) => STYLE_MS[style];

// Blasts unlock with the campaign: new fireworks are the reward for reaching
// later waves. Heavy threats always earn the best style you have unlocked.
const STYLE_UNLOCK: Record<BlastStyle, number> = { simple: 1, streak: 4, advanced: 8, bloom: 14, mig: 99 };
const HEAVY = new Set(['armored', 'tank', 'ballistic', 'cruise', 'kab', 'aviation']);
export const styleForKind = (kind: string, wave: number): BlastStyle => {
  if (kind === 'aviation') return 'mig';
  const unlocked = (Object.keys(STYLE_UNLOCK) as BlastStyle[])
    .filter(s => STYLE_UNLOCK[s] <= wave)
    .sort((a, b) => STYLE_UNLOCK[a] - STYLE_UNLOCK[b]);
  // Bloom is a smoky heavy-only finale with no pieces, so light drones top out
  // at advanced — that is where the three flag-coloured slices fly off.
  if (HEAVY.has(kind)) return unlocked[unlocked.length - 1];
  const withPieces = unlocked.filter(s => s !== 'bloom');
  return withPieces[withPieces.length - 1];
};

const TAU = Math.PI * 2;
const clamp01 = (v: number) => v < 0 ? 0 : v > 1 ? 1 : v;
const RISING_SMOKE = new Set(['swooper', 'armored', 'tank', 'cruise', 'ballistic', 'kab', 'aviation']);

// The blast debris carries the flag, not a generic fire palette.
const RUS = [0xffffff, 0x0039a6, 0xd52b1e];

const PALETTE: Record<string, number> = {
  basic: 0xffc107, swooper: 0xff7800, armored: 0xffd500,
  weaver: 0xffc107, swarm: 0x86efac, tank: 0xffd500,
  cruise: 0xffbe5a, fpv: 0xffc107, ballistic: 0xfff0b4,
  kab: 0xff7800, aviation: 0xffd500,
};
export const paletteFor = (kind: string) => PALETTE[kind] ?? PALETTE.basic;

function rng(seed: number) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Shard { ang: number; vx: number; vy: number; spin: number; size: number; drag: number; fadeStart: number; }
interface Spark { ang: number; speed: number; phase: number; size: number; color: number; }
interface Puff { ang: number; dist: number; size: number; variant: number; spin: number; }
interface Scratch { shards: Shard[]; sparks: Spark[]; puffs: Puff[]; }

function makeScratch(b: Blast): Scratch {
  const rnd = rng(Math.floor(b.id * 1e9));
  return {
    // Three perfect slices of the real sprite: white wing peels left, red wing
    // peels right, blue body drops. The random scatter read as generic dust.
    shards: Array.from({ length: 3 }, (_, i) => ({
      ang: rnd() * TAU,
      vx: i === 0 ? -(0.26 + rnd() * 0.16) : i === 2 ? (0.26 + rnd() * 0.16) : (rnd() - 0.5) * 0.12,
      vy: i === 1 ? 0.24 + rnd() * 0.1 : -0.08 + rnd() * 0.1,
      spin: (i === 0 ? -1 : i === 2 ? 1 : rnd() - 0.5) * (0.012 + rnd() * 0.01),
      size: 0.8 + rnd() * 0.8,
      drag: 0.88 + rnd() * 0.08,
      fadeStart: 0.58 + rnd() * 0.2,
    })),
    sparks: Array.from({ length: 20 }, (_, i) => ({
      ang: rnd() * TAU,
      speed: 0.5 + rnd() * 0.9,
      phase: rnd(),
      size: 0.7 + rnd() * 0.8,
      color: RUS[i % 3],
    })),
    puffs: Array.from({ length: 5 }, () => ({
      ang: rnd() * TAU,
      dist: 0.2 + rnd() * 0.9,
      size: 0.4 + rnd() * 0.5,
      variant: Math.floor(rnd() * 3),
      spin: (rnd() - 0.5) * 2,
    })),
  };
}

// ── Noise (shared with the oko smoke bake) ──────────────────────────────────
function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 0x27D4EB2D) ^ Math.imul(y, 0x165667B1) ^ seed;
  h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D); h ^= h >>> 12;
  return (h >>> 8) * (1 / 16777216);
}
function vnoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const top = hash2(xi, yi, seed) * (1 - ux) + hash2(xi + 1, yi, seed) * ux;
  const bottom = hash2(xi, yi + 1, seed) * (1 - ux) + hash2(xi + 1, yi + 1, seed) * ux;
  return top * (1 - uy) + bottom * uy;
}
function fbm(x: number, y: number, seed: number, octaves: number): number {
  let sum = 0, norm = 0, amp = 1, freq = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * vnoise(x * freq, y * freq, seed + o * 0x3D4);
    norm += amp; amp *= 0.5; freq *= 2.03;
  }
  return sum / norm;
}
function canvasTexture(size: number, paint: (data: Uint8ClampedArray) => void): PIXI.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  paint(img.data);
  ctx.putImageData(img, 0, 0);
  const tex = PIXI.Texture.from(c);
  tex.source.scaleMode = 'nearest'; // deliberate chunky pixels
  return tex;
}

// Smooth, high-resolution texture for the MiG kill — the one blast that is
// allowed to break the pixelated rule and read as a cinematic fireball.
function bakeMigBlast() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(256, 256, 0, 256, 256, 250);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.12, 'rgba(255,255,220,1)');
  grad.addColorStop(0.3, 'rgba(255,208,80,0.96)');
  grad.addColorStop(0.5, 'rgba(249,115,22,0.78)');
  grad.addColorStop(0.74, 'rgba(127,29,29,0.34)');
  grad.addColorStop(1, 'rgba(15,23,42,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);
  const img = ctx.getImageData(0, 0, 512, 512);
  const data = img.data;
  const cl = (v: number) => Math.max(0, Math.min(255, v));
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) {
    const i = (y * 512 + x) * 4;
    if (data[i + 3] === 0) continue;
    const n = (fbm(x / 512 * 7, y / 512 * 7, 0x7a1c, 3) - 0.5) * 70;
    data[i] = cl(data[i] + n);
    data[i + 1] = cl(data[i + 1] + n * 0.7);
    data[i + 2] = cl(data[i + 2] + n * 0.4);
  }
  ctx.putImageData(img, 0, 0);
  const tex = PIXI.Texture.from(c);
  tex.source.scaleMode = 'linear';
  return tex;
}

// Smooth halo behind the hard fireball.
function bakeGlow() {
  return canvasTexture(64, data => {
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const u = (x / 64 - 0.5) * 2, v = (y / 64 - 0.5) * 2;
      const d = Math.hypot(u, v);
      const a = d >= 1 ? 0 : Math.pow(1 - d, 1.7) * (0.7 + 0.6 * fbm(u * 3, v * 3, 0x51f7, 2));
      const i = (y * 64 + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(clamp01(a) * 255);
    }
  });
}

// Five-step fireball with ordered dithering: bright core, then yellow, orange,
// red and dark smoke at the rim. The banding is the retro signature.
function bakeFireball() {
  const ramp = [
    [0, 0, 0], [127, 29, 29], [234, 88, 12], [250, 204, 21], [255, 255, 255],
  ];
  return canvasTexture(56, data => {
    for (let y = 0; y < 56; y++) for (let x = 0; x < 56; x++) {
      const u = (x / 56 - 0.5) * 2, v = (y / 56 - 0.5) * 2;
      const d = Math.hypot(u, v);
      const noise = fbm(u * 2.6 + 6, v * 2.6 + 6, 0x2F17, 2);
      const field = Math.pow(clamp01(1 - d), 1.25) * (0.78 + 0.5 * (noise - 0.5));
      const dither = (((x & 1) ^ (y & 1)) ? 0.16 : -0.16) + (((x >> 1) & 1) ^ ((y >> 1) & 1) ? 0.08 : -0.08);
      const step = clamp01(field + dither);
      const idx = d >= 1 ? 0 : Math.min(4, Math.floor(step * 5));
      const c = ramp[idx];
      const i = (y * 56 + x) * 4;
      data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2];
      data[i + 3] = idx === 0 ? 0 : 255;
    }
  });
}

// oko's fbm smoke, baked once into three lumpy billows.
function bakeSmoke(): PIXI.Texture[] {
  const SIZE = 96, LOBES = 3, SPACING = 0.32, RADIUS = 0.52;
  const FALLOFF = 1.9, WARP = 0.4, EDGE_FREQ = 2.1, SAT = 2.2, GRAIN_FREQ = 3.1;
  return [0, 1, 2].map(variant => canvasTexture(SIZE, data => {
    const seed = (0x2F17 + variant * 0x9E37) | 0;
    const theta = hash2(variant, 99, seed) * TAU;
    const ax = Math.cos(theta), ay = Math.sin(theta);
    const lx: number[] = [], ly: number[] = [], lr: number[] = [];
    for (let k = 0; k < LOBES; k++) {
      const along = (k - (LOBES - 1) * 0.5) * SPACING;
      const across = (hash2(variant, k, seed + 3) - 0.5) * 0.28;
      lx[k] = ax * along - ay * across;
      ly[k] = ay * along + ax * across;
      lr[k] = RADIUS * (0.72 + 0.56 * hash2(variant, k, seed + 13));
    }
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const u = (x + 0.5 - SIZE / 2) / (SIZE / 2);
      const v = (y + 0.5 - SIZE / 2) / (SIZE / 2);
      const warp = (fbm(u * EDGE_FREQ, v * EDGE_FREQ, seed, 2) - 0.5) * WARP;
      let density = 0;
      for (let k = 0; k < LOBES; k++) {
        const dx = u - lx[k], dy = v - ly[k];
        const d = Math.sqrt(dx * dx + dy * dy) / lr[k] - warp;
        density += Math.exp(-FALLOFF * d * d);
      }
      const grain = fbm(u * GRAIN_FREQ, v * GRAIN_FREQ, seed + 0x99, 2);
      const a = clamp01((1 - Math.exp(-SAT * density)) * (0.78 + 0.44 * grain));
      const i = (y * SIZE + x) * 4;
      data[i] = 52; data[i + 1] = 50; data[i + 2] = 48;
      data[i + 3] = Math.round(a * 255);
    }
  }));
}

// One rotated square — the atom of the retro look.
function block(g: PIXI.Graphics, x: number, y: number, size: number, angle: number, color: number, alpha: number) {
  if (size <= 0 || alpha <= 0.01) return;
  const c = Math.cos(angle), s = Math.sin(angle), h = size / 2;
  const pts: number[] = [];
  for (const [dx, dy] of [[-h, -h], [h, -h], [h, h], [-h, h]]) {
    pts.push(x + dx * c - dy * s, y + dx * s + dy * c);
  }
  g.poly(pts).fill({ color, alpha });
}

// A shockwave built from discrete blocks, not a smooth curve. The count grows
// with radius so the steps stay even instead of spreading into gaps.
function pixelRing(g: PIXI.Graphics, x: number, y: number, r: number, size: number, color: number, alpha: number) {
  if (r <= 1 || alpha <= 0.01) return;
  const n = Math.min(72, Math.max(12, Math.round((TAU * r) / (size * 1.35))));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    block(g, x + Math.cos(a) * r, y + Math.sin(a) * r, size, a, color, alpha);
  }
}

// ── Renderer ─────────────────────────────────────────────────────────────────

export class BlastRenderer {
  private g = new PIXI.Graphics();
  private flashGfx = new PIXI.Graphics();
  private spriteLayer = new PIXI.Container();
  private sprites: PIXI.Sprite[] = [];
  private used = 0;
  private scratch = new Map<number, Scratch>();
  private glow = bakeGlow();
  private fireball = bakeFireball();
  private migBlast = bakeMigBlast();
  private smoke = bakeSmoke();
  private shardCache = new Map<string, PIXI.Texture[]>();

  constructor(
    private layer: PIXI.Container,
    private droneTexture: PIXI.Texture,
    private textureFor: (kind: string) => PIXI.Texture,
  ) {
    layer.addChild(this.flashGfx, this.spriteLayer, this.g);
  }

  // Debris is sliced from the picture that actually flew in: a MiG throws jet
  // pieces, a missile throws missile pieces, and only the retro drone throws
  // the white/blue/red flag wings.
  private shardsFor(b: Blast): PIXI.Texture[] {
    const key = b.kind || 'basic';
    const cached = this.shardCache.get(key);
    if (cached) return cached;
    const tex = this.textureFor(key) || this.droneTexture;
    // A source can be null after a context loss or a failed load. Never build
    // a texture on null — that is what produces the addressModeU crash.
    if (!tex?.source) {
      const fallback = [this.droneTexture, this.droneTexture, this.droneTexture];
      this.shardCache.set(key, fallback);
      return fallback;
    }
    const w = tex.width || 1, h = tex.height || 1;
    const pieces = [0, 1, 2].map(i => new PIXI.Texture({
      source: tex.source,
      frame: new PIXI.Rectangle(
        Math.floor((w * i) / 3), 0,
        Math.max(1, Math.ceil(w / 3)), h,
      ),
    }));
    this.shardCache.set(key, pieces);
    return pieces;
  }

  private sprite(tex: PIXI.Texture, x: number, y: number, radius: number, alpha: number, rotation: number, tint: number, exactScale?: number, additive = false) {
    let sp = this.sprites[this.used];
    if (!sp) {
      sp = new PIXI.Sprite();
      sp.anchor.set(0.5);
      this.spriteLayer.addChild(sp);
      this.sprites.push(sp);
    }
    this.used++;
    sp.texture = tex;
    sp.visible = true;
    sp.position.set(x, y);
    sp.scale.set(exactScale ?? (radius * 2) / tex.width);
    sp.alpha = alpha;
    sp.rotation = rotation;
    sp.tint = tint;
    // Pooled sprites are reused, so reset the mode on every claim. Additive
    // stacks light instead of paint — the glow actually burns into the sky.
    sp.blendMode = additive ? 'add' : 'normal';
  }

  // The old quick pop — still used for light targets, and deliberately plain
  // next to the circus so both styles read as choices.
  private drawSimple(b: Blast, e: number, fade: number, cheap: boolean) {
    const step = 3 + 2 * e;
    if (cheap) {
      pixelRing(this.g, b.x, b.y, b.radius * (0.35 + 1.05 * e), step, b.mid, 0.9 * fade);
      return;
    }
    this.sprite(this.fireball, b.x, b.y, b.radius * 0.32 * (1 - e * 0.5), 0.9 * fade, 0, 0xffffff);
    pixelRing(this.g, b.x, b.y, b.radius * (0.12 + 1.35 * e), step, RUS[1], 0.7 * fade);
    pixelRing(this.g, b.x, b.y, b.radius * (0.35 + 1.05 * e), step, b.mid, 0.95 * fade);
    const dist = b.radius * (0.55 + 0.7 * e);
    for (let i = 0; i < 12; i++) {
      const a = b.seed + (i * TAU) / 12;
      block(this.g, b.x + Math.cos(a) * dist, b.y + Math.sin(a) * dist, 4 * fade + 2, a, RUS[i % 3], fade);
    }
  }

  // Streak (wave 4+): white-hot pinprick, long slivers, two fast rings — and
  // the drone still comes apart, just faster than the advanced style.
  private drawStreak(b: Blast, e: number, fade: number, elapsed: number, cheap: boolean) {
    const r = b.radius;
    const ring = Math.pow(e, 0.45);
    this.sprite(this.glow, b.x, b.y, r * 0.7 * (1 - e * 0.6), 0.75 * fade, 0, 0xffffff, undefined, true);
    pixelRing(this.g, b.x, b.y, r * 1.5 * ring, 3 + 3 * e, RUS[0], 0.9 * fade);
    pixelRing(this.g, b.x, b.y, r * 1.9 * ring, 2 + 2 * e, RUS[1], 0.7 * fade);
    if (cheap) return;
    for (let i = 0; i < 12; i++) {
      const a = b.seed + (i / 12) * TAU;
      const d = r * (0.35 + 1.5 * ring);
      block(this.g, b.x + Math.cos(a) * d, b.y + Math.sin(a) * d,
        (14 + 8 * (1 - e)) * (1 - e * 0.5), a, RUS[i % 3], 0.8 * fade * (1 - e * 0.4));
    }
    for (let i = 0; i < 8; i++) {
      const a = b.seed + i * (TAU / 8);
      const d = r * (0.5 + 1.3 * ring);
      block(this.g, b.x + Math.cos(a) * d, b.y + Math.sin(a) * d, 3 * fade, a, RUS[2], fade);
    }
    const sc = this.scratch.get(b.id)!;
    const shards = this.shardsFor(b);
    sc.shards.forEach((s, i) => {
      const drag = Math.pow(s.drag, clamp01(elapsed / 400) * 3);
      const sx = b.x + s.vx * elapsed * drag * 0.7;
      const sy = b.y + s.vy * elapsed * drag * 0.7 + 0.0000225 * elapsed * elapsed;
      const life = e < s.fadeStart ? 1
        : clamp01(1 - (e - s.fadeStart) / Math.max(0.05, 1 - s.fadeStart));
      if (life > 0.02) {
        this.sprite(shards[i], sx, sy, 0,
          fade * life * 0.9, s.spin * elapsed, b.tint, (b.spriteScale ?? b.droneScale) * 0.85);
      }
    });
  }

  // Bloom (wave 14+): slow wide rings and a lingering smoke plume, no shards.
  private drawBloom(b: Blast, e: number, fade: number, cheap: boolean) {
    const r = b.radius;
    const ring = Math.pow(e, 0.35);
    this.sprite(this.glow, b.x, b.y, r * (0.5 + e), 0.8 * fade, 0, b.mid, undefined, true);
    this.sprite(this.fireball, b.x, b.y, r * 0.7 * (1 - e * 0.4), 0.7 * fade, 0, 0xffffff);
    pixelRing(this.g, b.x, b.y, r * 1.6 * ring, 4 + 4 * e, RUS[0], 0.8 * fade);
    pixelRing(this.g, b.x, b.y, r * 2.2 * ring, 3 + 3 * e, RUS[1], 0.6 * fade);
    if (!cheap) pixelRing(this.g, b.x, b.y, r * 2.8 * ring, 2 + 2 * e, RUS[2], 0.4 * fade);
    if (cheap) return;
    const sc = this.scratch.get(b.id)!;
    for (const p of sc.puffs) {
      this.sprite(this.smoke[p.variant],
        b.x + Math.cos(p.ang) * r * p.dist,
        b.y + Math.sin(p.ang) * r * p.dist - r * 0.65 * e,
        r * p.size * (0.8 + e * 1.8), fade * 0.8 * (1 - e * 0.35),
        p.spin + e * b.seed, 0xffffff);
    }
    for (let i = 0; i < 10; i++) {
      const a = b.seed + i * (TAU / 10);
      const d = r * (0.4 + 1.2 * e);
      block(this.g, b.x + Math.cos(a) * d, b.y + Math.sin(a) * d - r * 0.2 * e,
        3 * (1 - e * 0.5), a, RUS[i % 3], (1 - e) * fade);
    }
  }

  private drawMig(b: Blast, e: number, fade: number, elapsed: number, cheap: boolean) {
    const r = b.radius;
    const grow = Math.pow(clamp01(e / 0.32), 0.55);
    const shrink = e > 0.32 ? 1 - ((e - 0.32) / 0.68) * 0.3 : 1;
    const radius = r * (0.22 + 1.3 * grow) * shrink;
    this.sprite(this.migBlast, b.x, b.y, radius, 0.96 * fade, b.seed * 0.12, 0xffffff);
    // Smooth shockwave rings, unlike the pixel rings on ordinary blasts.
    const ring = r * (0.3 + 2.0 * Math.pow(e, 0.55));
    this.g.circle(b.x, b.y, ring)
      .stroke({ color: 0xfff3c4, width: Math.max(1, 12 * (1 - e)), alpha: 0.8 * fade });
    this.g.circle(b.x, b.y, ring * 0.72)
      .stroke({ color: 0xf59e0b, width: Math.max(1, 7 * (1 - e)), alpha: 0.55 * fade });
    if (cheap) return;
    const sc = this.scratch.get(b.id)!;
    for (const p of sc.puffs) {
      this.sprite(this.smoke[p.variant],
        b.x + Math.cos(p.ang) * r * p.dist,
        b.y + Math.sin(p.ang) * r * p.dist - r * 0.7 * e,
        r * p.size * (0.9 + e * 1.9), fade * 0.75 * (1 - e * 0.4),
        p.spin + e * b.seed, 0xffffff);
    }
    const shards = this.shardsFor(b);
    sc.shards.forEach((s, i) => {
      const drag = Math.pow(s.drag, clamp01(elapsed / 500) * 2.4);
      const life = clamp01(1 - Math.max(0, e - 0.5) / 0.5);
      if (life <= 0.02) return;
      this.sprite(shards[i], b.x + s.vx * elapsed * drag * 1.2,
        b.y + s.vy * elapsed * drag * 1.2 + 0.00004 * elapsed * elapsed,
        0, fade * life, s.spin * elapsed, b.tint, b.spriteScale ?? b.droneScale);
    });
    for (let i = 0; i < 28; i++) {
      const a = b.seed + (i / 28) * TAU;
      const d = r * (0.5 + 2.2 * e);
      const life = clamp01(1 - e * 0.8);
      block(this.g, b.x + Math.cos(a) * d, b.y + Math.sin(a) * d,
        3 + 5 * life, a, RUS[i % 3], fade * life * 0.9);
    }
  }

  private drawBlast(b: Blast, e: number, fade: number, elapsed: number, cheap: boolean) {
    const r = b.radius;
    // High-frequency flicker makes the fireball breathe instead of just scale.
    const flick = 0.94 + 0.06 * Math.sin(elapsed * 0.055 + b.seed * 7);
    const br = r * (e < 0.22 ? e / 0.22 : clamp01(1 - (e - 0.22) / 0.78)) * flick;
    const ring = Math.pow(e, 0.4);
    const seedSpin = b.seed + e * 0.8;

    if (!cheap) {
      // Additive bloom stacks light. A brief cyan/red split gives the first
      // instant a modern chromatic edge without leaving the pixel look.
      this.sprite(this.glow, b.x, b.y, br * 1.9, 0.85 * fade, 0, b.mid, undefined, true);
      if (e < 0.2) {
        const split = 1 - e / 0.2;
        const off = (2 + 5 * split) * (r / 60);
        this.sprite(this.glow, b.x - off, b.y, br * 1.5, 0.35 * split * fade, 0, 0x22d3ee, undefined, true);
        this.sprite(this.glow, b.x + off, b.y, br * 1.5, 0.35 * split * fade, 0, 0xef4444, undefined, true);
      }
      // Slightly smaller fireball so the three wing/body slices stay readable.
      this.sprite(this.fireball, b.x, b.y, br * 1.18, 0.85 * fade, seedSpin, 0xffffff);
      if (e < 0.32) {
        // White-hot inner core burns off faster than the body of the flame.
        const core = 1 - e / 0.32;
        this.sprite(this.fireball, b.x, b.y, br * 0.62, 0.9 * core * fade, -seedSpin * 0.5, 0xffffff, undefined, true);
      }
      if (e < 0.07) {
        const punch = 1 - e / 0.07;
        pixelRing(this.g, b.x, b.y, r * 0.4 * punch, 6, 0xffffff, punch);
      }
    } else {
      this.sprite(this.fireball, b.x, b.y, br, 0.8 * fade, 0, 0xffffff);
    }

    const step = 3 + 4 * e;
    pixelRing(this.g, b.x, b.y, r * 1.45 * ring, step, RUS[0], 0.95 * fade);
    pixelRing(this.g, b.x, b.y, r * 1.78 * ring, step * 0.85, RUS[1], 0.8 * fade);
    if (!cheap) pixelRing(this.g, b.x, b.y, r * 2.1 * ring, step * 0.7, RUS[2], 0.6 * fade);
    if (cheap) return;

    const sc = this.scratch.get(b.id)!;

    // Impact rays: chunky bars thrown clear of the core.
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU + b.seed;
      const d = r * (0.5 + 1.5 * ring);
      const len = 10 + 14 * (1 - e);
      block(this.g, b.x + Math.cos(a) * d, b.y + Math.sin(a) * d, len, a,
        RUS[i % 3], 0.78 * fade * (1 - e * 0.4));
    }

    // Three perfect slices of the actual drone, with drag and gravity.
    const gravity = 0.000045;
    const shards = this.shardsFor(b);
    sc.shards.forEach((s, i) => {
      const drag = Math.pow(s.drag, clamp01(elapsed / 400) * 3);
      const sx = b.x + s.vx * elapsed * drag;
      const sy = b.y + s.vy * elapsed * drag + 0.5 * gravity * elapsed * elapsed;
      const life = e < s.fadeStart ? 1
        : clamp01(1 - (e - s.fadeStart) / Math.max(0.05, 1 - s.fadeStart));
      if (life <= 0.02) return;
      // Pieces start at the threat's own rendered scale so they briefly
      // reassemble into the real art before drifting apart.
      this.sprite(shards[i], sx, sy, 0,
        fade * life, s.spin * elapsed, b.tint, b.spriteScale ?? b.droneScale);
    });

    // Square sparks with a short pixel trail.
    for (const s of sc.sparks) {
      const dist = r * s.speed * 1.3 * (1 - Math.exp(-2.2 * e));
      const sx = b.x + Math.cos(s.ang) * dist;
      const sy = b.y + Math.sin(s.ang) * dist - r * 0.1 * e * e;
      const life = clamp01(1 - e * (0.7 + s.phase * 0.3));
      if (life <= 0.02) continue;
      const sz = (3 + 3 * s.size) * life;
      for (let t = 3; t >= 1; t--) {
        const px = sx - Math.cos(s.ang) * t * sz;
        const py = sy - Math.sin(s.ang) * t * sz;
        block(this.g, px, py, sz * (1 - t * 0.22), s.ang, s.color, fade * life * (1 - t * 0.22));
      }
      block(this.g, sx, sy, sz * 1.1, s.ang, 0xffffff, fade * life * 0.9);
    }

    // Rising / drifting smoke from the oko bake.
    const rising = RISING_SMOKE.has(b.kind);
    for (const p of sc.puffs) {
      const radius = r * p.size * (0.6 + e * 1.4);
      const drift = rising ? -r * 0.4 * e : r * 0.12 * e;
      this.sprite(this.smoke[p.variant],
        b.x + Math.cos(p.ang) * r * p.dist,
        b.y + Math.sin(p.ang) * r * p.dist + drift,
        radius, fade * 0.6 * (1 - e * 0.6), p.spin + e * b.seed, 0xffffff);
    }

    // Late embers: the fireball collapses into flecks that wobble and lift as
    // they cool, instead of sitting on a fixed radius.
    if (e > 0.4) {
      const glowLife = clamp01((e - 0.4) / 0.6);
      for (let i = 0; i < 12; i++) {
        const a = b.seed + i * (TAU / 12);
        const d = r * (0.25 + 0.95 * glowLife);
        const wobble = Math.sin(elapsed * 0.018 + i * 1.7) * r * 0.07;
        const rise = r * 0.34 * glowLife + Math.cos(elapsed * 0.012 + i) * r * 0.03;
        const twinkle = 0.5 + 0.5 * Math.abs(Math.sin(elapsed * 0.03 + i * 2.3));
        block(this.g, b.x + Math.cos(a) * d + wobble, b.y + Math.sin(a) * d - rise,
          3 * (1 - glowLife * 0.5), a, RUS[i % 3],
          (1 - glowLife) * fade * 0.85 * twinkle);
      }
    }
  }

  draw(blasts: Blast[], now: number, cheap: boolean, w: number, h: number) {
    this.g.clear();
    this.flashGfx.clear();
    this.used = 0;
    const live = new Set(blasts.map(b => b.id));
    for (const id of this.scratch.keys()) if (!live.has(id)) this.scratch.delete(id);

    let flash = 0;
    for (const b of blasts) {
      const elapsed = now - b.born;
      const e = clamp01(elapsed / blastMs(b.style));
      const fade = 1 - e * e;
      if (b.style !== 'simple' && !this.scratch.has(b.id)) this.scratch.set(b.id, makeScratch(b));
      if (b.style === 'simple') this.drawSimple(b, e, fade, cheap);
      else if (b.style === 'streak') this.drawStreak(b, e, fade, elapsed, cheap);
      else if (b.style === 'bloom') this.drawBloom(b, e, fade, cheap);
      else if (b.style === 'mig') this.drawMig(b, e, fade, elapsed, cheap);
      else {
        this.drawBlast(b, e, fade, elapsed, cheap);
      }
      if (e < 0.06) {
        const punch = b.style === 'mig' ? 0.4 : b.style === 'advanced' ? 0.32 : b.style === 'bloom' ? 0.18 : 0.12;
        flash = Math.max(flash, punch * (1 - e / 0.06));
      }
    }
    // Cap the accumulated flash so a wall of simultaneous blasts cannot wash
    // the whole screen white.
    flash = Math.min(flash, 0.36);
    if (flash > 0.01) this.flashGfx.rect(0, 0, w, h).fill({ color: 0xfff3c4, alpha: flash });

    for (let i = this.used; i < this.sprites.length; i++) this.sprites[i].visible = false;
  }

  destroy() {
    this.layer.removeChild(this.flashGfx, this.spriteLayer, this.g);
    this.g.destroy();
    this.flashGfx.destroy();
    for (const sp of this.sprites) sp.destroy();
    this.sprites = [];
    // Texture-only teardown. Destroying a TextureSource that PIXI's asset
    // cache still owns leaves a null GPU sampler behind and blanks the next
    // frame with "addressModeU".
    this.glow.destroy();
    this.fireball.destroy();
    this.migBlast.destroy();
    for (const tex of this.smoke) tex.destroy();
    // Shards share their Source with live threat art. Destroy only the Texture,
    // never the shared Source — destroying it blanks the next spawn.
    for (const pieces of this.shardCache.values()) {
      for (const tex of pieces) if (tex !== this.droneTexture) tex.destroy();
    }
    this.shardCache.clear();
    this.scratch.clear();
  }
}
