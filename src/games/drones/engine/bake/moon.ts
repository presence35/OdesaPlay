// The real Moon over Odesa, from the low-precision lunar series.
//
// Position and phase come from the date, not from the run: on a new moon the
// game has no moon, on the fourteenth day it has the full one the city waits
// for. That honesty is cheap — the series below is the leading dozen terms,
// which is a fraction of a degree for a stylised sky.

const RAD = Math.PI / 180;

export interface MoonView {
  /** Degrees above the horizon. */
  alt: number;
  /** Degrees from north, clockwise. */
  az: number;
  /** 0 = new, 1 = full. */
  illum: number;
  /** Lit side on the right (waxing) or left (waning). */
  waxing: boolean;
}

function jd(ms: number) {
  return ms / 86400000 + 2440587.5;
}

export function moonView(ms: number, lat: number, lon: number): MoonView {
  const T = (jd(ms) - 2451545) / 36525;
  const Lp = 218.3164477 + 481267.88123421 * T;
  const D = 297.8501921 + 445267.1114034 * T;
  const M = 357.5291092 + 35999.0502909 * T;
  const Mp = 134.9633964 + 477198.8675055 * T;
  const F = 93.2720950 + 483202.0175233 * T;

  // Ecliptic longitude and latitude: the terms that actually move the disc.
  const lonEcl = Lp
    + 6.289 * Math.sin(Mp * RAD) + 1.274 * Math.sin((2 * D - Mp) * RAD)
    + 0.658 * Math.sin(2 * D * RAD) + 0.214 * Math.sin(2 * Mp * RAD)
    - 0.186 * Math.sin(M * RAD) - 0.114 * Math.sin(2 * F * RAD)
    + 0.059 * Math.sin((2 * D - 2 * Mp) * RAD)
    + 0.057 * Math.sin((2 * D - M - Mp) * RAD)
    + 0.053 * Math.sin((2 * D + Mp) * RAD) + 0.046 * Math.sin((2 * D - M) * RAD)
    + 0.041 * Math.sin((M - Mp) * RAD) - 0.035 * Math.sin(D * RAD)
    - 0.031 * Math.sin((M + Mp) * RAD) - 0.015 * Math.sin((2 * F - 2 * D) * RAD)
    + 0.011 * Math.sin((2 * D - 4 * Mp) * RAD);
  const latEcl = 5.128 * Math.sin(F * RAD) + 0.281 * Math.sin((Mp + F) * RAD)
    + 0.278 * Math.sin((Mp - F) * RAD) + 0.173 * Math.sin((2 * D - F) * RAD)
    + 0.055 * Math.sin((2 * Mp + F) * RAD) + 0.046 * Math.sin((2 * D - Mp - F) * RAD)
    + 0.033 * Math.sin((2 * D + F) * RAD) + 0.017 * Math.sin((2 * Mp - F) * RAD);

  const eps = (23.4392911 - 0.0130042 * T) * RAD;
  const lonR = lonEcl * RAD, latR = latEcl * RAD;
  const ra = Math.atan2(
    Math.sin(lonR) * Math.cos(eps) - Math.tan(latR) * Math.sin(eps),
    Math.cos(lonR),
  );
  const dec = Math.asin(
    Math.sin(latR) * Math.cos(eps) + Math.cos(latR) * Math.sin(eps) * Math.sin(lonR),
  );

  const gmst = 280.46061837 + 360.98564736629 * (jd(ms) - 2451545);
  const ha = (gmst + lon) * RAD - ra;
  const latR2 = lat * RAD;
  const alt = Math.asin(
    Math.sin(latR2) * Math.sin(dec) + Math.cos(latR2) * Math.cos(dec) * Math.cos(ha),
  ) / RAD;
  const az = (Math.atan2(
    -Math.sin(ha),
    Math.tan(dec) * Math.cos(latR2) - Math.sin(latR2) * Math.cos(ha),
  ) / RAD + 360) % 360;

  // Elongation from the Sun gives both the phase and which limb is lit.
  const Msun = 357.5291092 + 35999.0502909 * T;
  const sunLon = 280.46646 + 36000.76983 * T
    + 1.914602 * Math.sin(Msun * RAD) - 0.004817 * Math.sin(2 * Msun * RAD);
  const elong = ((lonEcl - sunLon) % 360 + 360) % 360;

  return {
    alt,
    az,
    illum: (1 - Math.cos(elong * RAD)) / 2,
    waxing: elong < 180,
  };
}

/**
 * The disc from the real albedo: NASA LRO map projected onto a sphere, shaded
 * by a Lambert term, so every phase falls out of the geometry. Craters, maria
 * and the ray systems are the Moon's own.
 */
export function bakeMoonDisc(
  map: HTMLImageElement | null,
  illum: number,
  waxing: boolean,
  size = 256,
  detail: 0 | 1 | 2 = 2,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const out = ctx.createImageData(size, size);
  const R = size / 2 - 1;

  let src: Uint8ClampedArray | null = null;
  let sw = 0, sh = 0;
  if (map && detail > 0) {
    const c = document.createElement('canvas');
    c.width = map.naturalWidth;
    c.height = map.naturalHeight;
    const sctx = c.getContext('2d')!;
    sctx.drawImage(map, 0, 0);
    src = sctx.getImageData(0, 0, c.width, c.height).data;
    sw = c.width;
    sh = c.height;
  }

  const cosPhase = 2 * illum - 1;
  const sinPhase = Math.sqrt(Math.max(0, 1 - cosPhase * cosPhase));
  const lx = sinPhase * (waxing ? 1 : -1);
  const lz = cosPhase;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const i = (py * size + px) * 4;
      const y = (py - size / 2 + 0.5) / R;
      const x = (px - size / 2 + 0.5) / R;
      const r2 = x * x + y * y;
      if (r2 > 1.03) { out.data[i + 3] = 0; continue; }
      const edge = Math.min(1, Math.max(0, (1 - r2) / 0.016));
      const z = Math.sqrt(Math.max(0, 1 - Math.min(1, r2)));

      let ar = 0.66, ag = 0.64, ab = 0.62;
      if (src) {
        const lat = Math.asin(Math.max(-1, Math.min(1, -y)));
        const lon = Math.atan2(x, z);
        const u = (lon / (2 * Math.PI) + 0.5) * (sw - 1);
        const v = (0.5 - lat / Math.PI) * (sh - 1);
        const x0 = Math.min(sw - 1, Math.max(0, Math.floor(u)));
        const y0 = Math.min(sh - 1, Math.max(0, Math.floor(v)));
        const x1 = Math.min(sw - 1, x0 + 1);
        const y1 = Math.min(sh - 1, y0 + 1);
        const fx = u - x0, fy = v - y0;
        const a = (y0 * sw + x0) * 4, b = (y0 * sw + x1) * 4;
        const c = (y1 * sw + x0) * 4, d = (y1 * sw + x1) * 4;
        const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy);
        const w01 = (1 - fx) * fy, w11 = fx * fy;
        ar = (src[a] * w00 + src[b] * w10 + src[c] * w01 + src[d] * w11) / 255;
        ag = (src[a + 1] * w00 + src[b + 1] * w10 + src[c + 1] * w01 + src[d + 1] * w11) / 255;
        ab = (src[a + 2] * w00 + src[b + 2] * w10 + src[c + 2] * w01 + src[d + 2] * w11) / 255;
      }

      // Wrapped Lambert: a full moon reads flat, a crescent keeps its edge.
      const ndl = Math.max(0, x * lx + z * lz);
      const lit = Math.pow(ndl, 0.42);
      const earth = 0.06;
      const k = (earth + (1 - earth) * lit) * (0.88 + 0.12 * z);
      const warm = 1 - 0.03 * y;
      out.data[i] = Math.min(255, ar * 255 * k * warm + 2);
      out.data[i + 1] = Math.min(255, ag * 255 * k * warm * 0.99);
      out.data[i + 2] = Math.min(255, ab * 255 * k * warm * 0.95 + 7);
      out.data[i + 3] = 255 * edge;
    }
  }
  ctx.putImageData(out, 0, 0);
  return canvas;
}
