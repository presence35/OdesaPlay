const clamp01 = (v: number) => v < 0 ? 0 : v > 1 ? 1 : v;

function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + (seed | 0);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function noise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi, seed), b = hash(xi + 1, yi, seed);
  const c = hash(xi, yi + 1, seed), d = hash(xi + 1, yi + 1, seed);
  return (a + (b - a) * ux) * (1 - uy) + (c + (d - c) * ux) * uy;
}

function fbm(x: number, y: number, seed: number, octaves: number): number {
  let sum = 0, amp = 0.5, freq = 1, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise(x * freq, y * freq, seed + i * 977) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.07;
  }
  return sum / norm;
}

export const EXPLOSION_COLS = 4;
export const EXPLOSION_ROWS = 4;
export const EXPLOSION_FRAMES = EXPLOSION_COLS * EXPLOSION_ROWS;

/** 4x4 additive fire flipbook; frames grow and erode, never linear-scale. */
export function bakeExplosionAtlas(cell: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = cell * EXPLOSION_COLS;
  canvas.height = cell * EXPLOSION_ROWS;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(canvas.width, canvas.height);
  const data = img.data;

  for (let f = 0; f < EXPLOSION_FRAMES; f++) {
    const col = f % EXPLOSION_COLS;
    const row = Math.floor(f / EXPLOSION_COLS);
    const e = f / (EXPLOSION_FRAMES - 1);
    const seed = 0x9e37 + f * 131;
    const radius = 0.13 + 0.88 * Math.pow(e, 0.55);
    const fade = Math.pow(1 - e, 0.85);
    const heat = Math.pow(1 - e, 0.6);

    for (let y = 0; y < cell; y++) {
      for (let x = 0; x < cell; x++) {
        const u = (x + 0.5) / cell * 2 - 1;
        const v = (y + 0.5) / cell * 2 - 1;
        const d = Math.hypot(u, v);
        if (d > radius + 0.15) continue;
        const q = fbm(u * 4.2 + 2.4, v * 4.2 + 7.1, seed, 3);
        const warp = (q - 0.5) * 0.7;
        const turb = fbm(u * 6.8 + warp, v * 6.8 + warp, seed + 41, 5);
        const dissolve = fbm(u * 11.5 + warp * 2.2, v * 11.5 + warp * 2.2, seed + 71, 4);
        const radial = Math.max(0, 1 - d / Math.max(0.05, radius));
        const temp = clamp01(radial * (0.35 + turb * 1.25) * (0.7 + heat * 0.6));
        if (temp < 0.02 || dissolve < 0.22 + e * 0.24) continue;

        // White-hot core, blackbody body, noisy dissolving rim.
        const core = Math.exp(-d * d * 26) * (0.18 + heat * 0.42);
        const r = clamp01(0.92 + core) * 255;
        const g = clamp01(0.22 + temp * 0.62 + core * 0.55) * 255;
        const b = clamp01(0.02 + temp * 0.14 + core * 0.35) * 255;
        const alpha = Math.pow(temp, 0.55) * fade * (1 - Math.pow(d / (radius + 0.15), 2))
          * (0.45 + 0.75 * dissolve);

        const i = ((row * cell + y) * canvas.width + col * cell + x) * 4;
        data[i] = Math.min(255, r);
        data[i + 1] = Math.min(255, g);
        data[i + 2] = Math.min(255, b);
        data[i + 3] = Math.min(255, alpha * 255);
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * Early waves should read as 8-bit: blocky pixels, four flat fire colours and
 * a hard edge, not a smooth gas bloom. Derived from the same atlas so the
 * frame timing and layout stay identical.
 */
export function retroizeAtlas(src: HTMLCanvasElement, factor = 4): HTMLCanvasElement {
  const w = src.width, h = src.height;
  const small = document.createElement('canvas');
  small.width = Math.max(1, Math.round(w / factor));
  small.height = Math.max(1, Math.round(h / factor));
  const sctx = small.getContext('2d')!;
  sctx.imageSmoothingEnabled = true;
  sctx.drawImage(src, 0, 0, small.width, small.height);

  const sdata = sctx.getImageData(0, 0, small.width, small.height);
  const d = sdata.data;
  const pal: [number, number, number][] = [
    [255, 255, 255], [255, 218, 92], [255, 128, 40], [174, 40, 24],
  ];
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    if (a < 70) { d[i + 3] = 0; continue; }
    const lum = (d[i] * 0.45 + d[i + 1] * 0.4 + d[i + 2] * 0.15) / 255;
    const idx = lum > 0.86 ? 0 : lum > 0.62 ? 1 : lum > 0.34 ? 2 : 3;
    d[i] = pal[idx][0];
    d[i + 1] = pal[idx][1];
    d[i + 2] = pal[idx][2];
    d[i + 3] = 255;
  }
  sctx.putImageData(sdata, 0, 0);

  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small, 0, 0, w, h);
  return out;
}

export function bakeGlow(size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,235,180,0.8)');
  g.addColorStop(0.45, 'rgba(255,140,40,0.35)');
  g.addColorStop(1, 'rgba(255,80,20,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}
