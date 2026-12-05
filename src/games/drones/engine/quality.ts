import { supportsFloatRender } from './gl';
import type { QualityTier } from './types';

export interface QualitySettings {
  tier: QualityTier;
  dpr: number;
  skySize: number;
  hdr: boolean;
  bloomLevels: number;
  portalOctaves: number;
  portalLensing: boolean;
  maxShockwaves: number;
  maxParticles: number;
  explosionCell: number;
  frameBlend: boolean;
}

const isMobileLike = () =>
  typeof window !== 'undefined' &&
  ((window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
    Math.min(window.innerWidth, window.innerHeight) < 768);

const TIERS: Record<QualityTier, QualitySettings> = {
  ultra: {
    tier: 'ultra',
    dpr: 3.0,
    // 1024 stretched over a 1688-tall device buffer was a 1.6x upscale: the
    // band read soft next to the stars, which are drawn at screen resolution.
    skySize: 1280,
    hdr: true,
    bloomLevels: 4,
    portalOctaves: 6,
    portalLensing: true,
    maxShockwaves: 4,
    maxParticles: 1400,
    explosionCell: 256,
    frameBlend: true,
  },
  top: {
    tier: 'top',
    dpr: 2.0,
    skySize: 1152,
    hdr: true,
    bloomLevels: 3,
    portalOctaves: 4,
    portalLensing: true,
    maxShockwaves: 3,
    maxParticles: 1000,
    explosionCell: 192,
    frameBlend: true,
  },
  mid: {
    tier: 'mid',
    dpr: 1.5,
    skySize: 768,
    hdr: false,
    bloomLevels: 2,
    portalOctaves: 3,
    // The Einstein ring is the point of the portal, and a mid-tier phone is
    // exactly where the portal still has to read. One extra texture sample.
    portalLensing: true,
    maxShockwaves: 1,
    maxParticles: 450,
    explosionCell: 160,
    frameBlend: true,
  },
  low: {
    tier: 'low',
    dpr: 1.0,
    skySize: 512,
    hdr: false,
    bloomLevels: 0,
    portalOctaves: 0,
    portalLensing: true,
    maxShockwaves: 0,
    maxParticles: 150,
    explosionCell: 128,
    frameBlend: false,
  },
};

export function tierSettings(tier: QualityTier, gl?: WebGL2RenderingContext): QualitySettings {
  const base = TIERS[tier];
  // Cap phones at 2.0 DPR because 3x+ on 2D art burns fill-rate and throttles thermals.
  const dpr = isMobileLike() ? Math.min(base.dpr, 2.0) : base.dpr;
  const hdr = base.hdr && (!gl || supportsFloatRender(gl));
  return { ...base, dpr, hdr };
}

function isTier(v: string | null): v is QualityTier {
  return v === 'ultra' || v === 'top' || v === 'mid' || v === 'low';
}

export function detectTier(gl: WebGL2RenderingContext): QualityTier {
  const forced = new URLSearchParams(location.search).get('gfx');
  if (isTier(forced)) return forced;
  try {
    const saved = localStorage.getItem('drones_quality');
    if (isTier(saved)) return saved;
  } catch {}
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
  const dpr = window.devicePixelRatio || 1;
  const floatOk = supportsFloatRender(gl);
  let renderer = '';
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
  } catch {}
  const appleFlagship = /Apple|A1[5-9]|M[1-4]/i.test(renderer);
  // Start desktops on 'top' (2.0 DPR, 3-level bloom) so 60fps holds cleanly even inside iframes; QualityGovernor can promote to 'ultra' if headroom is ample.
  if (floatOk && !isMobileLike() && memory >= 8) return 'top';
  if (floatOk && ((appleFlagship && dpr >= 2.8) || (memory >= 6 && dpr >= 2))) return 'top';
  if (memory >= 4) return 'mid';
  return 'low';
}

/** Drops a tier on sustained slow frames, raises it only after a long calm run. */
export class QualityGovernor {
  private slowFor = 0;
  private fastFor = 0;
  private frames = 0;
  private total = 0;
  private lastChange = 0;
  private order: QualityTier[] = ['low', 'mid', 'top', 'ultra'];

  constructor(public tier: QualityTier, private now: () => number, private maxTier: QualityTier = 'top') {}

  sample(dt: number): QualityTier | null {
    if (dt <= 0) return null;
    this.frames++;
    this.total += dt;
    if (this.frames < 60) return null;
    const avg = this.total / this.frames;
    this.frames = 0;
    this.total = 0;
    const t = this.now();
    if (t - this.lastChange < 5000) return null;
    if (avg > 21.5) {
      this.slowFor++;
      this.fastFor = 0;
    } else if (avg < 12.5) {
      this.fastFor++;
      this.slowFor = 0;
    } else {
      this.slowFor = 0;
      this.fastFor = 0;
    }
    const i = this.order.indexOf(this.tier);
    if (this.slowFor >= 2 && i > 0) {
      this.tier = this.order[i - 1];
      this.slowFor = 0;
      this.lastChange = t;
      this.persist();
      return this.tier;
    }
    const maxI = this.order.indexOf(this.maxTier);
    if (this.fastFor >= 8 && i < maxI) {
      this.tier = this.order[i + 1];
      this.fastFor = 0;
      this.lastChange = t;
      this.persist();
      return this.tier;
    }
    return null;
  }

  private persist() {
    try { localStorage.setItem('drones_quality', this.tier); } catch {}
  }
}
