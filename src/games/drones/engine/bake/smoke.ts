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
    sum += noise(x * freq, y * freq, seed + i * 733) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.04;
  }
  return sum / norm;
}

export const SMOKE_COLS = 4;
export const SMOKE_ROWS = 4;
export const SMOKE_FRAMES = SMOKE_COLS * SMOKE_ROWS;

/** 4x4 alpha-blended soot atlas. Dark, warm on the inner edge, noisy edge. */
export function bakeSmokeAtlas(cell: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = cell * SMOKE_COLS;
  canvas.height = cell * SMOKE_ROWS;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(canvas.width, canvas.height);
  const data = img.data;

  for (let f = 0; f < SMOKE_FRAMES; f++) {
    const col = f % SMOKE_COLS;
    const row = Math.floor(f / SMOKE_COLS);
    const e = f / (SMOKE_FRAMES - 1);
    const seed = 0x51f7 + f * 97;
    const radius = 0.3 + 0.62 * Math.pow(e, 0.4);
    const fade = Math.pow(1 - e, 0.7);

    for (let y = 0; y < cell; y++) {
      for (let x = 0; x < cell; x++) {
        const u = (x + 0.5) / cell * 2 - 1;
        const v = (y + 0.5) / cell * 2 - 1;
        const d = Math.hypot(u, v);
        if (d > radius + 0.2) continue;
        const warp = (fbm(u * 2.6, v * 2.6, seed, 3) - 0.5) * 0.55;
        const detail = fbm(u * 6.5 + warp, v * 6.5 + warp, seed + 41, 4);
        const density = Math.max(0, 1 - d / Math.max(0.05, radius)) * (0.45 + 0.75 * detail);
        if (density < 0.06) continue;
        const coreFace = Math.max(0, 1 - d * 0.8) * (0.5 + 0.5 * detail);
        const r = 26 + coreFace * 105;
        const g = 22 + coreFace * 64;
        const b = 20 + coreFace * 38;
        const a = Math.min(1, density * 1.4) * fade;
        const i = ((row * cell + y) * canvas.width + col * cell + x) * 4;
        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = b;
        data[i + 3] = Math.min(255, a * 255);
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

export function bakeRing(size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.28, size / 2, size / 2, size * 0.5);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.72, 'rgba(255,240,190,0.9)');
  g.addColorStop(0.84, 'rgba(255,170,70,0.55)');
  g.addColorStop(1, 'rgba(255,120,40,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}
