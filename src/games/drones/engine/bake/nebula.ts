export interface NebulaOptions {
  width: number;
  height: number;
  seed: number;
}

const clamp01 = (v: number) => v < 0 ? 0 : v > 1 ? 1 : v;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a || 1e-6));
  return t * t * (3 - 2 * t);
};

function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + (seed | 0);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function noise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  return mix(mix(a, b, ux), mix(c, d, ux), uy);
}

function fbm(x: number, y: number, seed: number, octaves: number): number {
  let sum = 0, amp = 0.5, freq = 1, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise(x * freq, y * freq, seed + i * 1013) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

interface RealStar { ra: number; dec: number; mag: number; warm?: boolean }

// Twenty-four naked-eye stars, J2000 RA (hours) and Dec (degrees). Projected
// straight onto the frame, so the bright stars sit where they really are.
const REAL_STARS: RealStar[] = [
  { ra: 6.75, dec: -16.7, mag: -1.4, warm: false }, // Sirius
  { ra: 6.40, dec: -52.7, mag: -0.7, warm: true },  // Canopus
  { ra: 14.26, dec: 19.2, mag: 0.0, warm: true },   // Arcturus
  { ra: 18.62, dec: 38.8, mag: 0.0, warm: false },  // Vega
  { ra: 5.28, dec: 46.0, mag: 0.1, warm: true },    // Capella
  { ra: 5.24, dec: -8.2, mag: 0.1, warm: false },   // Rigel
  { ra: 7.66, dec: 5.2, mag: 0.3, warm: false },    // Procyon
  { ra: 5.92, dec: 7.4, mag: 0.4, warm: true },     // Betelgeuse
  { ra: 1.63, dec: -57.2, mag: 0.5, warm: false },  // Achernar
  { ra: 19.85, dec: 8.9, mag: 0.8, warm: false },   // Altair
  { ra: 4.60, dec: 16.5, mag: 0.9, warm: true },    // Aldebaran
  { ra: 16.49, dec: -26.4, mag: 1.0, warm: true },  // Antares
  { ra: 13.42, dec: -11.2, mag: 1.0, warm: false }, // Spica
  { ra: 7.75, dec: 28.0, mag: 1.1, warm: true },    // Pollux
  { ra: 22.96, dec: -29.6, mag: 1.2, warm: false }, // Fomalhaut
  { ra: 20.69, dec: 45.3, mag: 1.3, warm: false },  // Deneb
  { ra: 10.14, dec: 12.0, mag: 1.4, warm: false },  // Regulus
  { ra: 7.58, dec: 31.9, mag: 1.6, warm: false },   // Castor
  { ra: 5.42, dec: 6.4, mag: 1.6, warm: false },    // Bellatrix
  { ra: 5.60, dec: -1.2, mag: 1.7, warm: false },   // Alnilam
  { ra: 5.68, dec: -1.9, mag: 1.8, warm: false },   // Alnitak
  { ra: 2.53, dec: 89.3, mag: 2.0, warm: true },    // Polaris
  { ra: 11.06, dec: 61.8, mag: 1.8, warm: false },  // Dubhe
  { ra: 6.98, dec: -29.0, mag: 1.5, warm: false },  // Adhara
  { ra: 11.03, dec: 56.4, mag: 2.4, warm: false },  // Merak
  { ra: 11.90, dec: 53.7, mag: 2.4, warm: false },  // Phecda
  { ra: 12.26, dec: 57.0, mag: 3.3, warm: false },  // Megrez
  { ra: 12.90, dec: 56.0, mag: 1.8, warm: false },  // Alioth
  { ra: 13.40, dec: 54.9, mag: 2.2, warm: false },  // Mizar
  { ra: 13.79, dec: 49.3, mag: 1.9, warm: false },  // Alkaid
  { ra: 0.15, dec: 59.2, mag: 2.3, warm: true },    // Caph (Cassiopeia)
  { ra: 0.68, dec: 56.5, mag: 2.2, warm: true },    // Schedar
  { ra: 0.95, dec: 60.7, mag: 2.2, warm: false },   // Gamma Cas
  { ra: 1.43, dec: 60.2, mag: 2.7, warm: false },   // Ruchbah
  { ra: 1.91, dec: 63.7, mag: 3.4, warm: false },   // Segin
  // Summer triangle and the wings around it.
  { ra: 18.62, dec: 38.8, mag: 0.0, warm: false },  // Vega (Ліра)
  { ra: 18.83, dec: 33.4, mag: 3.5, warm: false },  // Sheliak
  { ra: 18.98, dec: 32.7, mag: 3.3, warm: true },   // Sulafat
  { ra: 20.37, dec: 40.3, mag: 2.2, warm: false },  // Sadr (Лебідь)
  { ra: 20.77, dec: 34.0, mag: 2.5, warm: true },   // Gienah
  { ra: 19.75, dec: 45.1, mag: 2.9, warm: false },  // Delta Cygni
  { ra: 19.51, dec: 28.0, mag: 3.1, warm: true },   // Albireo
  { ra: 19.85, dec: 8.9, mag: 0.8, warm: false },   // Altair (Орел)
  { ra: 19.77, dec: 10.6, mag: 2.7, warm: true },   // Tarazed
  // Scorpius tail.
  { ra: 16.00, dec: -22.6, mag: 2.3, warm: false }, // Dschubba
  { ra: 17.62, dec: -43.0, mag: 1.9, warm: true },  // Sargas
  { ra: 17.56, dec: -37.1, mag: 1.6, warm: false }, // Shaula
  // Leo.
  { ra: 10.33, dec: 19.8, mag: 2.0, warm: true },   // Algieba
  { ra: 11.24, dec: 20.5, mag: 2.6, warm: false },  // Zosma
  { ra: 11.82, dec: 14.6, mag: 2.1, warm: false },  // Denebola
  // Taurus horn and the Gemini twins.
  { ra: 5.44, dec: 28.6, mag: 1.7, warm: false },   // Elnath
  { ra: 6.63, dec: 16.4, mag: 1.9, warm: true },    // Alhena
  // Andromeda.
  { ra: 0.14, dec: 29.1, mag: 2.1, warm: false },   // Alpheratz
  { ra: 1.16, dec: 35.6, mag: 2.1, warm: true },    // Mirach
];

// Real constellation geometry, same RA/Dec projection as the stars above.
const CONSTELLATION_LINES: [number, number][][] = [
  // Big Dipper: bowl, then handle.
  [[11.06, 61.8], [11.03, 56.4], [11.90, 53.7], [12.26, 57.0], [11.06, 61.8]],
  [[12.26, 57.0], [12.90, 56.0], [13.40, 54.9], [13.79, 49.3]],
  // Cassiopeia's W.
  [[1.91, 63.7], [1.43, 60.2], [0.95, 60.7], [0.68, 56.5], [0.15, 59.2]],
  // Orion's belt (ÐšÐ¾ÑÐ°Ñ€Ñ–).
  [[5.68, -1.9], [5.60, -1.2], [5.53, -0.3]],
  // Cygnus, the swan, down the Milky Way.
  [[20.69, 45.3], [20.37, 40.3], [19.51, 28.0]],
  [[20.37, 40.3], [19.75, 45.1]],
  [[20.37, 40.3], [20.77, 34.0]],
  // Lyra.
  [[18.62, 38.8], [18.83, 33.4], [18.98, 32.7], [18.62, 38.8]],
  // Aquila: Altair and its companion.
  [[19.85, 8.9], [19.77, 10.6]],
  // Scorpius: claws to the sting.
  [[16.00, -22.6], [16.49, -26.4], [17.62, -43.0], [17.56, -37.1], [16.49, -26.4]],
  // Leo: the sickle and the tail.
  [[10.14, 12.0], [10.33, 19.8], [11.24, 20.5], [11.82, 14.6]],
  // Taurus: the horn from Aldebaran.
  [[4.60, 16.5], [5.44, 28.6]],
  // Gemini: the twins.
  [[7.58, 31.9], [7.75, 28.0], [6.63, 16.4]],
  // Andromeda: the chained princess.
  [[0.14, 29.1], [1.16, 35.6]],
];


// Where the player is, for the star projection. Odesa until the IP lookup says
// otherwise; the sky is then the sky over that latitude at that hour.
const observer = { lat: 46.4857, lon: 30.7438 };
export function setObserver(lat: number, lon: number) {
  if (Number.isFinite(lat) && Number.isFinite(lon)) {
    observer.lat = lat;
    observer.lon = lon;
  }
}

const DEG = Math.PI / 180;

/** Local sidereal time in degrees, so the field turns with the date. */
function localSidereal(at: Date) {
  const jd = at.getTime() / 86400000 + 2440587.5;
  const T = (jd - 2451545.0) / 36525;
  let gmst = 280.46061837 + 360.98564736629 * (jd - 2451545.0)
    + 0.000387933 * T * T - (T * T * T) / 38710000;
  gmst = ((gmst % 360) + 360) % 360;
  return ((gmst + observer.lon) % 360 + 360) % 360;
}

/** RA/Dec → alt/az for the observer. Alt < 0 is below the horizon. */
function altAz(raHours: number, decDeg: number, lstDeg: number) {
  const ha = (lstDeg - raHours * 15) * DEG;
  const dec = decDeg * DEG;
  const lat = observer.lat * DEG;
  const sinAlt = Math.sin(dec) * Math.sin(lat) + Math.cos(dec) * Math.cos(lat) * Math.cos(ha);
  const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt))) / DEG;
  let az = Math.atan2(
    -Math.cos(dec) * Math.sin(ha),
    Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.sin(lat) * Math.cos(ha),
  ) / DEG;
  az = ((az % 360) + 360) % 360;
  return { alt, az };
}

export function bakeNebula(opts: NebulaOptions): HTMLCanvasElement {
  const { width, height, seed } = opts;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(width, height);
  const data = img.data;
  const aspect = width / height;
  // The band turns with the sidereal clock as well: the same night sky should
  // not look identical a week later.
  const tilt = 0.52 + (hash2(seed, 7, 3) - 0.5) * 0.18
    + (localSidereal(new Date()) / 360) * Math.PI * 0.55;
  const c = Math.cos(tilt), s = Math.sin(tilt);
  const bandOffset = (hash2(seed, 3, 9) - 0.5) * 0.08;
  const dustSeed = seed * 17 + 11;

  for (let y = 0; y < height; y++) {
    const v = y / height;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const px = (u - 0.5) * aspect;
      const py = v - 0.5;
      const gx = px * c - py * s;
      const gy = px * s + py * c + bandOffset;

      // Near-black sky, faintly lighter overhead.
      let r = mix(3, 1, v);
      let g = mix(6, 3, v);
      let b = mix(14, 7, v);

      // The Milky Way: a broad, warped band of unresolved light.
      const warp = (fbm(gx * 2.4 + 3.1, gy * 4.5 + 1.7, seed + 11, 4) - 0.5) * 0.5;
      const bandD = gy + warp * 0.1;
      const band = Math.exp(-(bandD * bandD) / (2 * 0.055 * 0.055));
      const cloud = fbm(gx * 2.2 + 5.3, bandD * 6.0 + 2.1, seed + 41, 5);
      const fine = fbm(gx * 7.0 + bandD * 2.5, bandD * 12.0, seed + 71, 4);
      const clump = fbm(gx * 1.3 + 7.1, bandD * 3.5 + 2.3, seed + 173, 3);
      const wisps = fbm(gx * 11.0 + bandD * 3.0, bandD * 22.0, seed + 131, 4);
      const lum = band * (0.32 + cloud * 1.05) * (0.7 + fine * 0.6) * (0.55 + clump * 0.9);

      // Warm galactic bulge near one end.
      const bulge = Math.exp(-(((gx - 0.14) ** 2) * 7 + bandD * bandD * 70));

      // Dark dust lanes carved through the band.
      const dl = fbm(gx * 5.5 + bandD * 2.0, bandD * 16.0, dustSeed, 4);
      const rift = smooth(0.47, 0.74, dl) * band;
      const ext = 1 - rift * 0.9;

      // Colour, not white: a blue band that drifts toward violet and teal,
      // with the warm core only at the bulge.
      const hue = fbm(gx * 1.5 + 9.3, bandD * 3.4 + 4.1, seed + 97, 3);
      const warm = Math.min(1, bulge * 1.7);
      const cr = mix(mix(58, 118, hue), 255, warm);
      const cg = mix(mix(86, 152, hue), 206, warm);
      const cb = mix(mix(196, 236, hue), 158, warm);
      const light = (lum * (0.34 + wisps * 0.55) + bulge * 0.8) * ext;
      r += light * cr;
      g += light * cg;
      b += light * cb;

      const i = (y * width + x) * 4;
      data[i] = Math.max(0, Math.min(255, r));
      data[i + 1] = Math.max(0, Math.min(255, g));
      data[i + 2] = Math.max(0, Math.min(255, b));
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Stars: a dense real-ish field, plus the actual bright stars on top.
  let st = seed * 2654435761 >>> 0;
  const rnd = () => {
    st = (st * 1664525 + 1013904223) >>> 0;
    return st / 4294967296;
  };
  const starColor = () => {
    const pick = rnd();
    return pick > 0.92 ? [255, 214, 172] : pick > 0.7 ? [226, 238, 255] : [196, 222, 255];
  };
  const drawStar = (x: number, y: number, bright: number, spike = true) => {
    const size = bright > 0.985 ? 2.0 : bright > 0.9 ? 1.2 : 0.65;
    const a = 0.18 + bright * 0.82;
    const col = starColor();
    ctx.fillStyle = `rgba(${col[0]},${col[1]},${col[2]},${a.toFixed(3)})`;
    ctx.fillRect(x, y, size, size);
    if (spike && bright > 0.975) {
      ctx.strokeStyle = `rgba(${col[0]},${col[1]},${col[2]},${(a * 0.65).toFixed(3)})`;
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(x - 7, y); ctx.lineTo(x + 7, y);
      ctx.moveTo(x, y - 7); ctx.lineTo(x, y + 7);
      ctx.stroke();
    }
  };

  const count = Math.round(width * height / 620);
  for (let i = 0; i < count; i++) {
    drawStar(rnd() * width, Math.pow(rnd(), 1.25) * height * 0.96, rnd());
  }
  // Extra density along the band.
  const bandCount = Math.round(count * 0.35);
  for (let i = 0; i < bandCount; i++) {
    const t = rnd() * 2 - 1;
    const along = (rnd() - 0.5) * aspect;
    const across = t * 0.09;
    const wx = along * c + across * s;
    const wy = -along * s + across * c - bandOffset;
    drawStar((wx / aspect + 0.5) * width, (wy + 0.5) * height, 0.4 + rnd() * 0.6, false);
  }

  // Constellation lines, faintly, so the real patterns can be found.
  // Projected through the actual sky for this date and place: a constellation
  // only appears while it is up, so the field turns over the hours and days.
  const lst = localSidereal(new Date());
  ctx.strokeStyle = 'rgba(170,205,255,0.20)';
  ctx.lineWidth = 0.9;
  ctx.lineJoin = 'round';
  const screen = (ra: number, dec: number) => {
    const { alt, az } = altAz(ra, dec, lst);
    if (alt < 1) return null;
    return { x: (az / 360) * width, y: (1 - alt / 90) * height };
  };
  for (const poly of CONSTELLATION_LINES) {
    const pts = poly.map(([ra, dec]) => screen(ra, dec));
    if (pts.some(p => !p)) continue;
    ctx.beginPath();
    pts.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p!.x, p!.y); else ctx.lineTo(p!.x, p!.y);
    });
    ctx.stroke();
  }

  // Real naked-eye stars.
  for (const rs of REAL_STARS) {
    const at = screen(rs.ra, rs.dec);
    if (!at) continue;
    const sx = at.x;
    const sy = at.y;
    const bright = Math.max(0.55, Math.min(1, 1 - (rs.mag + 1.5) / 4));
    const col = rs.warm ? [255, 216, 176] : [214, 232, 255];
    const size = 1.4 + (1 - bright) * 0.6;
    ctx.fillStyle = `rgba(${col[0]},${col[1]},${col[2]},0.95)`;
    ctx.fillRect(sx, sy, size, size);
    if (rs.mag < 1.2) {
      ctx.strokeStyle = `rgba(${col[0]},${col[1]},${col[2]},0.5)`;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(sx - 6, sy); ctx.lineTo(sx + 6, sy);
      ctx.moveTo(sx, sy - 6); ctx.lineTo(sx, sy + 6);
      ctx.stroke();
    }
  }

  return canvas;
}


/**
 * The Starlink portal: a black hole with a tilted accretion disc, chromatic
 * fringing and a bright photon ring. Square, transparent outside, so the sky
 * stays behind it and threats can pour out of one point.
 */
export type PortalPalette = 'cyan' | 'amber' | 'violet';

const PORTAL: Record<PortalPalette, { core: string; hot: string; mid: string; far: string; warm: string }> = {
  cyan: { core: '#eafcff', hot: '#8ef0ff', mid: '#22b6e6', far: '#0b3f8f', warm: '#ffd166' },
  amber: { core: '#fff7e6', hot: '#ffd27a', mid: '#ff9a3c', far: '#7a1f0b', warm: '#67e8f9' },
  violet: { core: '#f6e9ff', hot: '#c9a4ff', mid: '#8b5cf6', far: '#2a0b52', warm: '#67e8f9' },
};

export function bakePortal(size: number, seed: number, palette: PortalPalette = 'cyan', variant: 0 | 1 | 2 = 0): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2 - (variant === 2 ? size * 0.06 : 0);
  const cy = size / 2 - (variant === 2 ? size * 0.05 : 0);
  // The black disc is the smallest part of the picture: it is a hole, not a
  // planet, and the old one read like a ball.
  const R = size * (variant === 1 ? 0.095 : 0.115);
  const P = PORTAL[palette];

  const halo = ctx.createRadialGradient(cx, cy, R * 0.9, cx, cy, size * 0.48);
  halo.addColorStop(0, 'rgba(140,240,255,0.20)');
  halo.addColorStop(0.45, 'rgba(34,120,220,0.08)');
  halo.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.translate(cx, cy);
  // 0: tilted disc. 1: nearly edge-on blade. 2: a wide, swung-out spiral.
  ctx.rotate(variant === 1 ? -0.02 : variant === 2 ? 0.42 : -0.13);
  ctx.translate(-cx, -cy);
  ctx.globalCompositeOperation = 'lighter';

  // Accretion streamers, each with a chromatic fringe.
  for (let i = 0; i < 260; i++) {
    const t = i / 260;
    const rx = R * (1.10 + t * (variant === 1 ? 2.2 : 1.42)) + hash2(i, seed, 3) * R * 0.10;
    const ry = rx * (variant === 1 ? 0.05 : variant === 2 ? 0.22 : 0.155);
    // Variant 2 only draws part of the circle, so the disc reads as arms.
    const base = variant === 2 ? Math.PI * (0.15 + hash2(i, seed, 5) * 1.3) : 0;
    const a0 = base + hash2(i, seed, 7) * Math.PI * 2;
    const span = (variant === 2 ? 0.5 : 0.10) + hash2(i, seed, 11) * (variant === 2 ? 1.1 : 0.7);
    const hot = 0.35 + 0.65 * hash2(i, seed, 13);
    const w = 0.7 + hash2(i, seed, 17) * 1.6;
    const col = hot > 0.82 ? P.core : hot > 0.6 ? P.hot : hot > 0.35 ? P.mid : P.far;
    const off = 1.4 + hash2(i, seed, 19) * 2.2;
    ctx.lineWidth = w;
    ctx.globalAlpha = 0.10 + hot * 0.30;
    ctx.strokeStyle = P.warm;
    ctx.beginPath(); ctx.ellipse(cx - off, cy, rx, ry, 0, a0, a0 + span); ctx.stroke();
    ctx.globalAlpha = 0.12 + hot * 0.38;
    ctx.strokeStyle = col;
    ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, a0, a0 + span); ctx.stroke();
    ctx.globalAlpha = 0.08 + hot * 0.22;
    ctx.strokeStyle = '#ffffff';
    ctx.beginPath(); ctx.ellipse(cx + off, cy, rx, ry, 0, a0, a0 + span); ctx.stroke();
  }

  if (variant === 1) {
    // Edge-on: the jet is what sells it — a thin column above and below.
    for (const dir of [-1, 1]) {
      const jet = ctx.createLinearGradient(cx, cy, cx, cy + dir * size * 0.46);
      jet.addColorStop(0, P.hot);
      jet.addColorStop(0.35, P.mid);
      jet.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 0.42;
      ctx.fillStyle = jet;
      ctx.beginPath();
      ctx.moveTo(cx - R * 0.16, cy);
      ctx.lineTo(cx + R * 0.16, cy);
      ctx.lineTo(cx + R * 0.46, cy + dir * size * 0.46);
      ctx.lineTo(cx - R * 0.46, cy + dir * size * 0.46);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Photon ring: the bright lensed arc above the horizon.
  for (let k = 0; k < 5; k++) {
    const rr = R * (1.03 + k * 0.045);
    ctx.globalAlpha = 0.55 - k * 0.09;
    ctx.lineWidth = size * 0.006 * (1 + k * 0.5);
    ctx.strokeStyle = k === 0 ? '#ffffff' : P.hot;
    ctx.beginPath(); ctx.arc(cx, cy - R * 0.02, rr, Math.PI * 1.02, Math.PI * 1.98); ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';

  // Event horizon.
  ctx.globalAlpha = 1;
  const hole = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 1.02);
  hole.addColorStop(0, '#000000');
  hole.addColorStop(0.86, '#000000');
  hole.addColorStop(0.97, 'rgba(0,0,0,0.9)');
  hole.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = hole;
  ctx.beginPath(); ctx.arc(cx, cy, R * 1.02, 0, Math.PI * 2); ctx.fill();

  // The edge is the whole illusion. A crisp circle reads as a sticker, so the
  // shadow bleeds outward and a soft lensing glow sits on top of it.
  const collar = ctx.createRadialGradient(cx, cy, R * 0.98, cx, cy, R * 1.62);
  collar.addColorStop(0, 'rgba(0,0,0,0.62)');
  collar.addColorStop(0.42, 'rgba(0,0,0,0.26)');
  collar.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = collar;
  ctx.beginPath(); ctx.arc(cx, cy, R * 1.62, 0, Math.PI * 2); ctx.fill();

  ctx.globalCompositeOperation = 'lighter';
  const lens = ctx.createRadialGradient(cx, cy, R * 0.99, cx, cy, R * 1.34);
  lens.addColorStop(0, 'rgba(255,255,255,0.30)');
  lens.addColorStop(0.28, 'rgba(190,240,255,0.13)');
  lens.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = lens;
  // A ring, not a disc: filling the circle paints the horizon itself white.
  ctx.beginPath();
  ctx.arc(cx, cy, R * 1.34, 0, Math.PI * 2);
  ctx.arc(cx, cy, R * 0.99, 0, Math.PI * 2, true);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';

  ctx.globalAlpha = 0.9;
  ctx.lineWidth = size * 0.004;
  ctx.strokeStyle = P.hot;
  ctx.beginPath(); ctx.arc(cx, cy, R * 1.01, -0.5, 0.5); ctx.stroke();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = size * 0.0022;
  ctx.beginPath(); ctx.arc(cx, cy, R * 1.01, 0.2, 1.1); ctx.stroke();
  ctx.restore();

  // Specks thrown off the disc.
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 140; i++) {
    const ang = hash2(i, seed, 23) * Math.PI * 2;
    const dist = R * (1.4 + hash2(i, seed, 29) * 2.4);
    const x = cx + Math.cos(ang) * dist;
    const y = cy + Math.sin(ang) * dist * 0.42;
    const r = 0.4 + hash2(i, seed, 31) * 1.1;
    ctx.globalAlpha = 0.10 + hash2(i, seed, 37) * 0.5;
    ctx.fillStyle = hash2(i, seed, 41) > 0.7 ? P.warm : '#ffffff';
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  return canvas;
}
