import type { QualityTier } from './types';

export interface QualitySettings {
  tier: QualityTier;
  dpr: number;
  skyWidth: number;
  bloom: boolean;
  maxParticles: number;
  explosionCell: number;
}

const TIERS: Record<QualityTier, QualitySettings> = {
  top:   { tier: 'top',    dpr: 3.0, skyWidth: 1024, bloom: true,  maxParticles: 1100, explosionCell: 192 },
  high:  { tier: 'high',   dpr: 2.0, skyWidth: 768,  bloom: true,  maxParticles: 700,  explosionCell: 160 },
  medium:{ tier: 'medium', dpr: 1.5, skyWidth: 512,  bloom: false, maxParticles: 400,  explosionCell: 128 },
  low:   { tier: 'low',    dpr: 1.0, skyWidth: 384,  bloom: false, maxParticles: 150,  explosionCell: 96 },
};

export function tierSettings(tier: QualityTier): QualitySettings {
  return TIERS[tier];
}

export function detectTier(gl: WebGL2RenderingContext): QualityTier {
  const forced = new URLSearchParams(location.search).get('gfx');
  if (forced === 'top' || forced === 'high' || forced === 'medium' || forced === 'low') return forced;
  try {
    const saved = localStorage.getItem('drones_quality');
    if (saved === 'top' || saved === 'high' || saved === 'medium' || saved === 'low') return saved;
  } catch {}

  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
  const dpr = window.devicePixelRatio || 1;
  let renderer = '';
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
  } catch {}

  const apple = /Apple|A1[5-9]|M[1-4]/i.test(renderer);
  // Safari hides deviceMemory, so DPR is the honest signal for a modern iPhone.
  if (apple && dpr >= 2.8) return 'top';
  if (memory >= 6 && dpr >= 2) return 'high';
  if (memory >= 4) return 'medium';
  return 'low';
}

/** Drops a tier on sustained slow frames, raises it only after a long calm run. */
export class QualityGovernor {
  private slowFor = 0;
  private fastFor = 0;
  private frames = 0;
  private total = 0;
  private lastChange = 0;
  private order: QualityTier[] = ['low', 'medium', 'high', 'top'];

  constructor(public tier: QualityTier, private now: () => number, private maxTier: QualityTier = tier) {}

  sample(dt: number): QualityTier | null {
    this.frames++;
    this.total += dt;
    if (this.frames < 90) return null;
    const avg = this.total / this.frames;
    this.frames = 0;
    this.total = 0;
    const t = this.now();
    if (t - this.lastChange < 3000) return null;

    if (avg > 20) {
      this.slowFor++;
      this.fastFor = 0;
    } else if (avg < 14) {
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
    if (this.fastFor >= 6 && i < maxI) {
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
