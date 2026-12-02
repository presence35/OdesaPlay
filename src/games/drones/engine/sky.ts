import { SpriteBatch } from './batch';
import { bakeNebula, bakePortal } from './bake/nebula';
import { bakeStarfield } from './bake/starfield';
import type { QualitySettings } from './quality';
import { TextureStore } from './assets';
import type { SkyEventKind } from './types';

const EVENT_TTL = 600_000;
const EVENT_FADE_MS = 420;

interface EventEntry { key: string; at: number }

export class Sky {
  private normalKey = '';
  private normalWave = -1;
  private normalW = 0;
  private normalH = 0;
  // The next wave's starfield is baked during the current wave, not at the
  // instant the wave flips, so the transition never blocks the frame.
  private nextKey = '';
  private nextWave = -1;
  private nextW = 0;
  private nextH = 0;
  private nextTimer: ReturnType<typeof setTimeout> | null = null;
  private events = new Map<SkyEventKind, EventEntry>();
  private pending = new Set<SkyEventKind>();
  private event: SkyEventKind | null = null;
  private fade = 0;
  private seed = Math.floor(Math.random() * 1e9);
  private eventSeed = Math.floor(Math.random() * 1e9);
  private lastW = 430;
  private lastH = 932;
  private destroyed = false;

  constructor(
    private store: TextureStore,
    private quality: QualitySettings,
    private onBaked: () => void,
  ) {}

  setQuality(q: QualitySettings) {
    this.quality = q;
    this.normalWave = -1;
    this.dropNext();
  }

  private dropNext() {
    if (this.nextTimer) { clearTimeout(this.nextTimer); this.nextTimer = null; }
    if (this.nextKey) this.store.delete(this.nextKey);
    this.nextKey = '';
    this.nextWave = -1;
  }

  prebake(kind: SkyEventKind) {
    if (this.pending.has(kind)) return;
    const existing = this.events.get(kind);
    if (existing && performance.now() - existing.at < EVENT_TTL) {
      this.events.set(kind, { ...existing, at: performance.now() });
      return;
    }
    this.pending.add(kind);
    // Never bake inside the frame that triggered the event.
    setTimeout(() => {
      this.pending.delete(kind);
      if (this.destroyed) return;
      const { w, h } = this.bakeSize(this.lastW, this.lastH);
      // The portal is square and baked alone: it is a hole in the sky, not a
      // sky of its own.
      const side = Math.round(Math.min(w, h) * 1.05);
      const palettes = ['cyan', 'amber', 'violet'] as const;
      const canvas = kind === 'starlink'
        ? bakePortal(
            side,
            this.eventSeed + 11,
            palettes[Math.floor(this.eventSeed / 7) % 3],
            (Math.floor(this.eventSeed / 13) % 3) as 0 | 1 | 2,
          )
        : bakeNebula({ width: w, height: h, seed: this.eventSeed + 77 });
      const key = `sky:event:${kind}:${canvas.width}x${canvas.height}`;
      this.store.set(key, canvas, canvas.width, canvas.height);
      this.events.set(kind, { key, at: performance.now() });
      this.evict();
      this.onBaked();
    }, 80);
  }

  setEvent(kind: SkyEventKind | null) {
    this.event = kind;
    if (kind) this.prebake(kind);
  }

  reset() {
    this.event = null;
    this.fade = 0;
    this.pending.clear();
  }

  get activeEvent() { return this.event; }

  private bakeSize(w = 1, h = 1) {
    const screenAspect = w > 1 && h > 1 ? w / h : 0.46;
    let width = Math.min(this.quality.skyWidth, 560);
    let height = Math.round(width / screenAspect);
    if (height > 900) { height = 900; width = Math.round(height * screenAspect); }
    if (width * height > 420_000) {
      const k = Math.sqrt(420_000 / (width * height));
      width = Math.round(width * k);
      height = Math.round(height * k);
    }
    return { w: width, h: height };
  }

  ensureNormal(w: number, h: number, wave: number) {
    if (wave === this.normalWave && w === this.normalW && h === this.normalH && this.store.get(this.normalKey)) {
      this.scheduleNext(w, h, wave);
      return;
    }
    // Adopt the sky that was baked ahead of time, if it is the right one.
    if (wave === this.nextWave && w === this.nextW && h === this.nextH && this.store.get(this.nextKey)) {
      if (this.normalKey) this.store.delete(this.normalKey);
      this.normalKey = this.nextKey;
      this.nextKey = '';
      this.normalWave = wave;
      this.normalW = w;
      this.normalH = h;
      this.scheduleNext(w, h, wave);
      return;
    }
    const { w: bw, h: bh } = this.bakeSize(w, h);
    const canvas = bakeStarfield(bw, bh, this.seed, wave);
    if (this.normalKey) this.store.delete(this.normalKey);
    this.normalKey = `sky:normal:${wave}:${bw}x${bh}`;
    this.normalWave = wave;
    this.normalW = w;
    this.normalH = h;
    this.store.set(this.normalKey, canvas, bw, bh);
    this.scheduleNext(w, h, wave);
  }

  private scheduleNext(w: number, h: number, wave: number) {
    if (wave >= 21) return;
    if (this.nextWave === wave + 1 && this.nextW === w && this.nextH === h) return;
    if (this.nextTimer) clearTimeout(this.nextTimer);
    this.nextTimer = setTimeout(() => {
      this.nextTimer = null;
      if (this.destroyed) return;
      const next = wave + 1;
      if (next !== this.normalWave) {
        const { w: bw, h: bh } = this.bakeSize(w, h);
        const canvas = bakeStarfield(bw, bh, this.seed, next);
        if (this.nextKey) this.store.delete(this.nextKey);
        this.nextKey = `sky:next:${next}:${bw}x${bh}`;
        this.nextWave = next;
        this.nextW = w;
        this.nextH = h;
        this.store.set(this.nextKey, canvas, bw, bh);
        this.onBaked();
      }
    }, 1400);
  }

  update(now: number, wave: number, w: number, h: number, dt: number) {
    this.lastW = w;
    this.lastH = h;
    this.ensureNormal(w, h, wave);
    const target = this.event ? 1 : 0;
    const step = Math.min(1, Math.max(0, dt) / EVENT_FADE_MS);
    // A hard 420 ms ramp. Exponential easing filled the sky in ~200 ms, which
    // read as a cut; the eye wants to be walked in.
    if (this.fade < target) this.fade = Math.min(target, this.fade + step);
    else if (this.fade > target) this.fade = Math.max(target, this.fade - step);
    this.evict(now);
  }

  draw(batch: SpriteBatch, w: number, h: number, now = 0) {
    const normal = this.store.get(this.normalKey);
    if (normal) batch.push({ tex: normal.tex, x: w / 2, y: h / 2, w, h });
    if (!this.event || this.fade <= 0.01) return;
    // Smoothstep over the 420 ms ramp, so the first frames are almost nothing.
    const a = this.fade * this.fade * (3 - 2 * this.fade);
    // Starlink is drawn in the HUD now: a signal card, not a bubble in the sky.
    if (this.event === 'starlink') {
      // A portal, not a sky: one point everything comes out of.
      const e = this.events.get('starlink');
      const tex = e ? this.store.get(e.key) : null;
      if (!tex) return;
      const pulse = 1 + 0.018 * Math.sin(now / 360);
      // An object in the sky, not a wall of glow: it used to fill the width.
      const side = Math.min(w * 0.70, h * 0.42) * pulse;
      batch.push({
        tex: tex.tex,
        x: w / 2,
        y: h * 0.4,
        w: side,
        h: side,
        alpha: a,
        rot: Math.sin(now / 4200) * 0.05,
      });
      return;
    }
    const e = this.events.get(this.event);
    const tex = e ? this.store.get(e.key) : null;
    if (!tex) return;

    {
      // The galaxy is alive: a slow parallax drift on a slightly oversized
      // bake, so no edge ever comes into frame.
      const dx = Math.sin(now / 5200) * 0.011;
      const dy = Math.cos(now / 7300) * 0.008;
      batch.push({
        tex: tex.tex,
        x: w / 2 + dx * w,
        y: h / 2 + dy * h,
        w: w * 1.06, h: h * 1.06,
        alpha: a,
        color: 0xffffff,
      });
    }
  }

  private evict(now = performance.now()) {
    const live = [...this.events.entries()]
      .sort((a, b) => a[1].at - b[1].at);
    for (const [kind, e] of live) {
      const tooOld = now - e.at > EVENT_TTL && kind !== this.event;
      const tooMany = this.events.size > 2 && kind !== this.event;
      if (tooOld || tooMany) {
        this.store.delete(e.key);
        this.events.delete(kind);
      }
    }
  }

  destroy() {
    this.destroyed = true;
    this.dropNext();
    if (this.normalKey) this.store.delete(this.normalKey);
    for (const e of this.events.values()) this.store.delete(e.key);
    this.events.clear();
  }
}
