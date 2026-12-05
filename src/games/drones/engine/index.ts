import { SpriteBatch } from './batch';
import { CONSTELLATIONS, localSidereal, projectSkyStereographic } from './bake/nebula';
import { planetPositions, altAz, type PlanetKey } from './bake/planets';

const PLANET_TINT: Record<PlanetKey, number> = {
  venus: 0xfff1cc,
  mars: 0xff9a6a,
  jupiter: 0xffe2b0,
  saturn: 0xf3e2ad,
};
import { createProgram, createTexture, whiteTexture, SPRITE_FS, SPRITE_VS } from './gl';
import { loadImage, TextureStore, type TextureEntry } from './assets';
import { TextCache } from './text';
import { PostFX, type ShockwaveState } from './post';
import { Sky } from './sky';
import { HUD_STRIP, HUD_KERB, HUD_CELL_H, hudGeo, hudCellX } from './layout';
import { Fx } from './fx';
import { bakeGlow } from './bake/explosions';
import { bakeRing } from './bake/smoke';
import { bakeGpuAtlases } from './bake/gpuAtlases';
import { bakeDriver, bakePixel, bakeTruckArmor, bakeTruckRetro } from './bake/truck';
import { bakeMoonDisc, moonView } from './bake/moon';
// NASA LRO albedo map (public domain): the real face, not a guess.
const MOON_MAP_URL = '/games/drones/moon-map.jpg';
import { threatUrl } from '../threatArt';
import { detectTier, QualityGovernor, tierSettings, type QualitySettings } from './quality';
import type { EngineConfig, FrameView, QualityTier, SkyEventKind } from './types';

const TRUCK_SCALE = 0.21;
// The rig's wheels stand on the kerb, not inside the strip where the score row
// lives.
const TRUCK_BOTTOM_GAP = HUD_KERB;
const GUN_SCALE = 0.10;
const GUN_ANCHOR = { x: 88, y: 246 };
const GUN_BASE_ANGLE = Math.atan2(20 - GUN_ANCHOR.y, 238 - GUN_ANCHOR.x);
const GUN_BED = { x: 140, y: 96 };
const DRIVER_AT = { x: 293, y: 86 };
const DRIVER_SIZE = { w: 78, h: 90 };
const WHEEL_CENTERS = [{ x: 129, y: 217 }, { x: 450, y: 214 }];

const HEAVY_SHOCK_KINDS = new Set(['aviation', 'ballistic', 'cruise', 'kab', 'tank']);

/**
 * One exhaust particle. A puff is smoke and heat at once: `soot` darkens it,
 * `heat` makes it glow additively for the first part of its life. That is what
 * a jet plume needs — a hot core that becomes a grey trail — and it is also
 * what makes the truck's diesel exhaust read as something leaving a pipe.
 */
interface Puff {
  x: number; y: number; vx: number; vy: number;
  life: number; max: number;
  size: number; grow: number;
  rot: number; spin: number;
  drag: number; lift: number;
  soot: number; heat: number;
  stretch: number;
  /** Overrides the smoke and glow hue: the truck burns blue and yellow. */
  tint?: number;
  /**
   * How much of the soft haze the puff wears, 0-1. The truck's plume is chunky
   * pixels on wave 1 and soft diesel haze later in the run, the same ramp the
   * rest of the art takes: the early levels must not look finished.
   */
  haze?: number;
}

const PUFF_LIMIT = 340;
// The local flash at the city line: longer than a spark, shorter than the fire.
const GROUND_FLASH_MS = 520;

const lerpHex = (a: number, b: number, t: number) => {
  const k = Math.max(0, Math.min(1, t));
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return (Math.round(ar + (br - ar) * k) << 16)
    | (Math.round(ag + (bg - ag) * k) << 8)
    | Math.round(ab + (bb - ab) * k);
};

function segmentDistance(px: number, py: number, a: { x: number; y: number }, b: { x: number; y: number }) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / len));
  return Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy));
}

export class Engine {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private spriteProg: WebGLProgram;
  private uRes: WebGLUniformLocation | null;
  private uTex: WebGLUniformLocation | null;
  private uCam: WebGLUniformLocation | null;
  private uOrigin: WebGLUniformLocation | null;
  private camZoom = 1;
  private camTarget = 1;
  private lastTruckX = 0;
  private lastTruckVx = 0;
  private truckVx = 0;
  // The truck art faces right. Driven left, the whole rig is mirrored rather
  // than shown reversing down the road.
  private truckFacing: 1 | -1 = 1;
  private truckBounce = 0;
  private truckBounceVel = 0;
  private puffs: Puff[] = [];
  private moonTex: TextureEntry | null = null;
  private moonMap: HTMLImageElement | null = null;
  // One attempt only: a blocked or missing JPEG used to queue a fresh Image on
  // every frame, which is sixty requests a second for a garnish.
  private moonMapTried = false;
  private moonHasMap = false;
  private moonAt = 0;
  private moonAlt = -90;
  private moonAz = 0;
  // The moon crosses the sky in real time at about a quarter of a degree a
  // minute, which is invisible in a 20-minute run. It drifts at a visible rate
  // instead; the disc and the card's ring share the drift, the printed numbers
  // stay the real ones.
  private moonDriftAt = Date.now();
  private moonAzNow() {
    return this.moonAz + ((Date.now() - this.moonDriftAt) / 1000) * 0.03;
  }
  private moonIllum = 0;
  private moonWaxing = true;
  private moonTier: 0 | 1 | 2 = 2;
  /** Blast light caught on the moon, recorded by drawMoon and emitted after the
   *  additive batch begins. */
  private moonLight: { x: number; y: number; d: number; rim: number; hdr: boolean } | null = null;
  /** How much blast light the moon is holding, 0-1: hit hard, then fades. */
  private moonFlare = 0;
  private moonFlareWall = 0;
  /** When the last truck puff landed in each health cell (20 blue + 20 yellow). */
  private barLand = new Array(40).fill(0);
  /** How much gas each health cell holds, 0-1. The truck's exhaust feeds it. */
  private barFill = new Array(40).fill(0);
  /** What the cell is drawn at, chasing barFill. A cell that snapped from 0 to
   *  1 in the frame a puff landed read as a solid block appearing, not gas. */
  private barShow = new Array(40).fill(0);
  /** Gas velocity per cell, so a landing puff sloshes instead of snapping. */
  private barVel = new Array(40).fill(0);
  /**
   * The gas front: 1 the moment a puff lands in a cell, fading to 0 in about a
   * sixth of a second. Drawn as a bright band falling from the lid to the
   * current level, so the exhaust is seen going *down into* the box instead of
   * stopping at the top edge and a square filling itself afterwards.
   */
  private barSink = new Array(40).fill(0);
  private exhaustFlip = false;
  private truckEmitAcc = 0;
  // The pour is an event with an end, not a permanent trickle: a wave gets a
  // fixed budget of exhaust and then the pipe goes quiet, whatever the cells
  // are doing. Diffusion keeps them a hair under full, so a fill test alone
  // poured forever.
  private pourUntil = 0;
  private shocks: ShockwaveState[] = [];
  private seenShockIds = new Set<number>();
  private flash = 0;
  private alpha: SpriteBatch;
  private add: SpriteBatch;
  private worldText: SpriteBatch;
  private store: TextureStore;
  private text: TextCache;
  private post: PostFX;
  private sky: Sky;
  private fx: Fx;
  private quality: QualitySettings;
  private governor: QualityGovernor;
  private white: WebGLTexture;
  private explosionAtlas: WebGLTexture;
  private explosionAtlasRetro: WebGLTexture;
  private smokeAtlas: WebGLTexture;
  private glow: WebGLTexture;
  private ringTex: WebGLTexture;
  private threatFamily: Record<string, string>;
  private threatKeys = new Map<string, string>();
  private threatKeysRetro = new Map<string, string>();
  private dpr = 2;
  private w = 1;
  private h = 1;
  private gunRot = 0;
  private destroyed = false;
  private contextLost = false;
  private iconPack = 'russian';

  private constructor(
    private container: HTMLElement,
    private config: EngineConfig,
    gl: WebGL2RenderingContext,
  ) {
    this.gl = gl;
    this.canvas = gl.canvas as HTMLCanvasElement;
    this.spriteProg = createProgram(gl, SPRITE_VS, SPRITE_FS);
    this.uRes = gl.getUniformLocation(this.spriteProg, 'uRes');
    this.uTex = gl.getUniformLocation(this.spriteProg, 'uTex');
    this.uCam = gl.getUniformLocation(this.spriteProg, 'uCam');
    this.uOrigin = gl.getUniformLocation(this.spriteProg, 'uOrigin');
    this.alpha = new SpriteBatch(gl);
    this.add = new SpriteBatch(gl);
    this.worldText = new SpriteBatch(gl);
    this.store = new TextureStore(gl);
    this.white = whiteTexture(gl);
    const tier = detectTier(gl);
    this.quality = tierSettings(tier, gl);
    this.governor = new QualityGovernor(tier, () => performance.now(), tier);
    this.text = new TextCache(gl, Math.max(3, this.quality.dpr));
    this.post = new PostFX(gl, 1, 1, this.quality.hdr, this.quality.bloomLevels);
    this.sky = new Sky(gl, this.quality);
    const atlases = bakeGpuAtlases(gl, this.quality.explosionCell);
    this.explosionAtlas = atlases.fire;
    this.explosionAtlasRetro = atlases.fireRetro;
    this.smokeAtlas = atlases.smoke;
    this.glow = createTexture(gl, bakeGlow(128), true, true);
    this.ringTex = createTexture(gl, bakeRing(160), true, true);
    this.fx = new Fx(this.explosionAtlas, this.explosionAtlasRetro, this.smokeAtlas, this.glow, this.white);
    this.threatFamily = config.threatArt;

    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
      window.dispatchEvent(new CustomEvent('odesa:gpu-crash'));
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      if (this.destroyed) return;
      this.contextLost = false;
      this.rebuildAfterContextRestore();
    });
    this.resize();
  }

  static async create(container: HTMLElement, config: EngineConfig): Promise<Engine> {
    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.touchAction = 'none';
    container.appendChild(canvas);
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    if (!gl) {
      canvas.remove();
      throw new Error('WebGL2 unavailable');
    }
    const engine = new Engine(container, config, gl);
    await engine.loadBase();
    await engine.setIconPack(config.iconPack);
    return engine;
  }

  private async rebuildAfterContextRestore() {
    const gl = this.gl;
    this.spriteProg = createProgram(gl, SPRITE_VS, SPRITE_FS);
    this.uRes = gl.getUniformLocation(this.spriteProg, 'uRes');
    this.uTex = gl.getUniformLocation(this.spriteProg, 'uTex');
    this.uCam = gl.getUniformLocation(this.spriteProg, 'uCam');
    this.uOrigin = gl.getUniformLocation(this.spriteProg, 'uOrigin');
    this.alpha = new SpriteBatch(gl);
    this.add = new SpriteBatch(gl);
    this.worldText = new SpriteBatch(gl);
    this.store = new TextureStore(gl);
    this.white = whiteTexture(gl);
    this.text = new TextCache(gl, Math.max(3, this.quality.dpr));
    this.post = new PostFX(gl, this.canvas.width, this.canvas.height, this.quality.hdr, this.quality.bloomLevels);
    this.sky = new Sky(gl, this.quality);
    const atlases = bakeGpuAtlases(gl, this.quality.explosionCell);
    this.explosionAtlas = atlases.fire;
    this.explosionAtlasRetro = atlases.fireRetro;
    this.smokeAtlas = atlases.smoke;
    this.glow = createTexture(gl, bakeGlow(128), true, true);
    this.ringTex = createTexture(gl, bakeRing(160), true, true);
    this.fx = new Fx(this.explosionAtlas, this.explosionAtlasRetro, this.smokeAtlas, this.glow, this.white);
    await this.loadBase();
    await this.setIconPack(this.iconPack);
  }

  private async loadBase() {
    await Promise.all([
      this.store.load('truck', '/games/drones/truck-body.png'),
      this.store.load('wheel-l', '/games/drones/truck-wheel-l.png'),
      this.store.load('wheel-r', '/games/drones/truck-wheel-r.png'),
      this.store.load('gun', '/games/drones/gun.png'),
      this.store.load('bullet', '/games/drones/bullet.png'),
      this.store.load('drone', '/games/drones/drone.png'),
    ]);
    await this.buildTruckSkins();
    const driver = bakeDriver();
    this.store.set('driver', driver, 96, 112);
    this.store.set('driver-retro', bakePixel(driver, 3), 96, 112, true);
    try {
      const gun = await loadImage('/games/drones/gun.png');
      this.store.set('gun-retro', bakePixel(gun, 5), gun.naturalWidth, gun.naturalHeight, true);
    } catch {}
  }

  private async buildTruckSkins() {
    try {
      const [body, wl, wr] = await Promise.all([
        loadImage('/games/drones/truck-body.png'),
        loadImage('/games/drones/truck-wheel-l.png'),
        loadImage('/games/drones/truck-wheel-r.png'),
      ]);
      this.store.set('truck-retro', bakeTruckRetro(body), body.naturalWidth, body.naturalHeight, true);
      this.store.set('truck-armor', bakeTruckArmor(body), body.naturalWidth, body.naturalHeight);
      this.store.set('wheel-l-retro', bakeTruckRetro(wl), wl.naturalWidth, wl.naturalHeight, true);
      this.store.set('wheel-r-retro', bakeTruckRetro(wr), wr.naturalWidth, wr.naturalHeight, true);
    } catch {}
  }

  async setIconPack(pack: string) {
    this.iconPack = pack;
    const families = ['shahed', 'recon', 'fpv', 'cruise', 'ballistic', 'kab', 'aviation'];
    await Promise.all(families.map(async f => {
      const key = `threat:${pack}:${f}`;
      const retroKey = `threat-retro:${pack}:${f}`;
      if (this.store.get(key) && this.store.get(retroKey)) return;
      try {
        const img = await loadImage(`${threatUrl(pack, f)}`);
        this.store.set(key, img, img.naturalWidth, img.naturalHeight);
        this.store.set(retroKey, bakePixel(img, 4), img.naturalWidth, img.naturalHeight, true);
      } catch {
        await this.store.load(key, `${threatUrl(pack, f)}`);
      }
    }));
    for (const [kind, family] of Object.entries(this.threatFamily)) {
      this.threatKeys.set(kind, `threat:${pack}:${family}`);
      this.threatKeysRetro.set(kind, `threat-retro:${pack}:${family}`);
    }
  }

  setQuality(tier: QualityTier) {
    const next = tierSettings(tier, this.gl);
    if (next.tier === this.quality.tier) return;
    const prevCell = this.quality.explosionCell;
    const prevDpr = this.quality.dpr;
    this.quality = next;
    this.governor.tier = tier;
    this.sky.setQuality(next);
    if (next.dpr !== prevDpr) {
      this.text.clear();
      this.text = new TextCache(this.gl, Math.max(3, next.dpr));
    }
    if (next.explosionCell !== prevCell) {
      const oldAtlas = this.explosionAtlas;
      const oldRetro = this.explosionAtlasRetro;
      const oldSmoke = this.smokeAtlas;
      const atlases = bakeGpuAtlases(this.gl, next.explosionCell);
      this.explosionAtlas = atlases.fire;
      this.explosionAtlasRetro = atlases.fireRetro;
      this.smokeAtlas = atlases.smoke;
      this.gl.deleteTexture(oldAtlas);
      this.gl.deleteTexture(oldRetro);
      this.gl.deleteTexture(oldSmoke);
      this.fx = new Fx(this.explosionAtlas, this.explosionAtlasRetro, this.smokeAtlas, this.glow, this.white);
    }
    this.resize();
  }

  get tier(): QualityTier { return this.quality.tier; }

  private resize() {
    const cw = Math.max(1, this.container.clientWidth);
    const ch = Math.max(1, this.container.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, this.quality.dpr);
    this.dpr = dpr;
    this.w = cw;
    this.h = ch;
    this.canvas.width = Math.round(cw * dpr);
    this.canvas.height = Math.round(ch * dpr);
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    this.post.configure(this.canvas.width, this.canvas.height, this.quality.hdr, this.quality.bloomLevels);
  }

  prebakeSky() {
    this.sky.ensureNormal(this.w, this.h);
  }

  setEvent(kind: SkyEventKind | null) {
    this.sky.setEvent(kind);
  }

  /** Called when a new run starts so no sky event, flash, or shockwave carries over. */
  reset() {
    this.sky.reset();
    this.flash = 0;
    this.shocks.length = 0;
    this.seenShockIds.clear();
    this.camZoom = 1;
    this.camTarget = 1;
    this.truckBounce = 0;
    this.truckBounceVel = 0;
    this.truckVx = 0;
    this.lastTruckX = 0;
    this.lastTruckVx = 0;
    this.truckFacing = 1;
    this.puffs.length = 0;
    this.resetBar();
  }

  /** A dry bar at the start of a wave: the truck's pipe refills it, which is
   *  the only thing that ever puts gas in these squares. */
  resetBar() {
    this.barLand.fill(0);
    this.barFill.fill(0);
    this.barShow.fill(0);
    this.barVel.fill(0);
    this.barSink.fill(0);
  }

  sync(view: FrameView) {
    if (this.destroyed || this.contextLost) return;
    const gl = this.gl;
    if (this.container.clientWidth !== this.w || this.container.clientHeight !== this.h) this.resize();
    if (this.canvas.width !== Math.round(this.w * this.dpr)) this.resize();
    // The frame baseline: one place sets the viewport and scissor for everything
    // that follows. A bake or a post pass can leave any state it likes; nothing
    // else has to know about it.
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.disable(gl.SCISSOR_TEST);

    const paused = !!view.paused;
    // The portal shader is the heaviest pass in the game and only runs during a
    // Starlink event. Letting it trigger the governor would persist a permanent
    // downgrade for a temporary cost.
    if (!paused && view.event !== 'starlink') {
      const next = this.governor.sample(view.dt);
      if (next) this.setQuality(next);
    }

    const w = this.w, h = this.h;
    const shake = paused ? 0 : view.screenShake;
    const ox = shake > 0.2 ? (Math.random() - 0.5) * shake : 0;
    const oy = shake > 0.2 ? (Math.random() - 0.5) * shake : 0;

    const dtSec = Math.min(0.05, Math.max(0, view.dt) / 1000);
    const frameScale = dtSec * 60;
    if (!paused) {
      // Trigger concurrent refraction shockwaves for heavy blasts and camera punch for MiG kills.
      if (this.quality.maxShockwaves > 0) {
        for (const b of view.blasts) {
          if (this.seenShockIds.has(b.id) || view.now - b.born > 90) continue;
          const isMig = b.style === 'mig';
          if (!isMig && !HEAVY_SHOCK_KINDS.has(b.kind)) continue;
          this.seenShockIds.add(b.id);
          if (this.seenShockIds.size > 200) this.seenShockIds.clear();
          if (isMig) {
            this.camTarget = 1.05;
            this.flash = 0.2;
          }
          this.shocks.push({
            x: b.x / w,
            y: b.y / h,
            r: 0.01,
            s: isMig ? 0.34 : 0.18,
          });
          while (this.shocks.length > this.quality.maxShockwaves) this.shocks.shift();
        }
      }
      const rLerp = 1 - Math.pow(0.91, frameScale);
      const sDecay = Math.pow(0.935, frameScale);
      for (let i = this.shocks.length - 1; i >= 0; i--) {
        const sh = this.shocks[i];
        sh.r += (1.15 - sh.r) * rLerp;
        sh.s *= sDecay;
        if (sh.s < 0.015) this.shocks.splice(i, 1);
      }
      this.camZoom += (this.camTarget - this.camZoom) * (1 - Math.pow(0.86, frameScale));
      this.camTarget += (1 - this.camTarget) * (1 - Math.pow(0.94, frameScale));
      this.flash *= Math.pow(0.82, frameScale);
      if (this.flash < 0.01) this.flash = 0;

      this.sky.setEvent(view.event);
      this.sky.update(view.wave, w, h, view.dt);
    }

    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    this.post.begin();

    // The sky runs on a monotonic millisecond clock, paused or not: drift, the
    // shimmer and the turn all come off it, which is why the pause screen is
    // alive and the fight behind it is not.
    //
    // It must stay `performance.now()`-scale. Feeding it Date.now() put ~1.7e9
    // seconds into the shader, where a float's step at that magnitude is ~128
    // units — every time term quantised to a constant and the sky froze. That is
    // how the paused sky lost its motion.
    this.sky.draw(
      w, h, this.dpr, view.now, view.blackout, this.post.isHdr,
      view.portalPos, view.spawnPulses, view.blasts,
      view.groundHits ?? [], view.wave, view.skyTurn ?? view.now,
      // A card is open: the hole in the spotlight should show the figures, not
      // full-brightness dust. Dimming the sky is what stops it reading as a sun.
      view.quiet ? 0.42 : 1,
    );

    this.alpha.begin();
    // The strip is the whole HUD now, so it starts at 92 px from the bottom.
    this.alpha.push({ tex: this.white, x: w / 2, y: h - HUD_STRIP / 2, w, h: HUD_STRIP, color: 0x070c16, alpha: 0.92 });
    // The kerb is the wave's progress. It used to be a yellow line, which read
    // as a ground marker you were supposed to understand; the one thing at the
    // bottom of the screen the eye follows is the wave, so the line says how
    // much of it is left.
    this.alpha.push({ tex: this.white, x: w / 2, y: h - HUD_KERB, w, h: 3, color: 0x24334d, alpha: 1 });
    if (view.hud.waveTargets > 0) {
      const prog = Math.max(0, Math.min(1, view.hud.waveKills / view.hud.waveTargets));
      if (prog > 0.001) {
        this.alpha.push({ tex: this.white, x: (w * prog) / 2, y: h - HUD_KERB, w: w * prog, h: 3, color: 0x67e8f9, alpha: 1 });
      }
    }

    if (!paused) {
      const dtSec = Math.min(0.05, view.dt / 1000);
      this.truckVx = (view.truck.x - this.lastTruckX) / Math.max(0.001, dtSec);
      if (Math.abs(this.lastTruckVx) > 70 && Math.abs(this.truckVx) < 25) {
        this.truckBounceVel = -Math.min(26, Math.abs(this.lastTruckVx) * 0.055);
      }
      this.truckBounceVel += (-110 * this.truckBounce - 13 * this.truckBounceVel) * dtSec;
      this.truckBounce = Math.min(18, this.truckBounce + this.truckBounceVel * dtSec);
      if (this.truckBounce < 0) { this.truckBounce = 0; this.truckBounceVel *= -0.35; }
      // The rig faces where the game sent it, not where velocity happens to
      // point: a stop that settles a pixel backwards used to mirror the whole
      // truck for a frame, which read as turning around on a dime.
      if (view.truck.face) this.truckFacing = view.truck.face;
      this.lastTruckX = view.truck.x;
      this.lastTruckVx = this.truckVx;
      this.updatePuffs(view);
    }

    this.drawMoon(view, w, h);
    this.drawPlanets(view, w, h);
    // The batch draws quads grouped by texture, not in push order, so a bullet
    // (its own texture) could land behind the moon (another texture). Flush the
    // sky layer now: everything the fight draws afterwards is on top of it.
    this.alpha.flush(this.spriteProg, this.uRes, this.uTex, this.uCam, this.uOrigin, w, h, 1);
    this.alpha.begin();
    this.drawTruck(view, ox, oy);
    this.drawEnemies(view, ox, oy);
    // The sky card is a still life of one object. A frozen fireball or a bullet
    // hanging mid-flight inside the spotlight is the one thing that breaks it,
    // so none of the transient layers are drawn at all.
    const quiet = !!view.quiet;
    if (!quiet) this.fx.drawSmoke(this.alpha, view.blasts, view.now, this.quality.frameBlend);

    this.add.begin();
    // After begin(): the gas glows live in the additive batch, so pushing them
    // before it was cleared emptied the exhaust every frame. This also puts the
    // stream in front of the truck, where it can be seen.
    if (!quiet) {
      this.drawMoonLight();
      this.pushPuffSmoke(ox, oy);
      this.pushPuffHeat(ox, oy);
      this.pushExhaustStream(view, ox, oy);
      this.drawGroundFlash(view, ox, oy);
      this.drawMissiles(view, ox, oy);
      this.fx.drawParticles(this.add, view.particles, this.quality.maxParticles, this.post.isHdr);
      this.fx.drawFire(
        this.alpha, this.add, view.blasts, view.now,
        this.quality.explosionCell, 90, view.wave <= 5,
        this.post.isHdr, this.quality.frameBlend,
      );
    }

    this.worldText.begin();
    if (!quiet) {
      this.fx.drawSmokeTop(this.worldText, view.blasts, view.now, this.quality.frameBlend);
      this.drawWorldText(view, ox, oy);
    }

    if (view.flashRed > 0.01 && !quiet) {
      this.worldText.push({ tex: this.white, x: w / 2, y: h * 0.25, w, h: h * 0.5, color: 0x0057b7, alpha: view.flashRed * 0.3 });
      this.worldText.push({ tex: this.white, x: w / 2, y: h * 0.75, w, h: h * 0.5, color: 0xffdd00, alpha: view.flashRed * 0.18 });
    }
    if (view.migFlash > 0.01 && !quiet) {
      this.worldText.push({ tex: this.white, x: w / 2, y: h / 2, w, h, color: 0xffffff, alpha: Math.min(0.22, view.migFlash / 900 * 0.22) });
    }

    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.alpha.flush(this.spriteProg, this.uRes, this.uTex, this.uCam, this.uOrigin, w, h, this.camZoom);
    gl.blendFunc(gl.ONE, gl.ONE);
    this.add.flush(this.spriteProg, this.uRes, this.uTex, this.uCam, this.uOrigin, w, h, this.camZoom);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.worldText.flush(this.spriteProg, this.uRes, this.uTex, this.uCam, this.uOrigin, w, h, this.camZoom);

    const chroma = view.migFlash > 0 ? Math.min(1.4, view.migFlash / 700) : 0;
    this.post.present(view.now, quiet ? 0 : chroma, this.quality.tier === 'low' ? 0 : 0.045, {
      // A shockwave lens over the spotlight would bend the one object the
      // player stopped to look at.
      shocks: quiet ? [] : this.shocks,
      flash: quiet ? 0 : this.flash,
      zoom: this.camZoom,
      // The sky already bent? No: the map moved to the display pass, so this
      // is the one bend, and it covers the moon and the threats too.
      lens: this.sky.portalLens(),
    });

    // HUD draws post-composite so typography stays crisp and unbloomed.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.alpha.begin();
    this.drawHud(view, w, h);
    // Touch gets no reticle: the finger is the aim, and a crosshair sitting
    // under it just covered the thing being shot at.
    if (view.helper) this.fx.drawHelper(this.alpha, view.helper.x, view.helper.y, view.now);
    // A mouse is different: the cursor is hidden over the canvas, so without
    // this the desktop has no pointer at all. Small and drawn last, on top of
    // the HUD, so it never loses the thing it is pointing at.
    if (view.mouse && view.aim) this.fx.drawReticle(this.alpha, view.aim.x, view.aim.y, true);
    this.alpha.flush(this.spriteProg, this.uRes, this.uTex, this.uCam, this.uOrigin, w, h, 1);
  }

  private tex(key: string) {
    return this.store.get(key);
  }

  /**
   * The Moon, where it really is over Odesa, in the phase it really has. It is
   * exaggerated to 36 px — the true half-degree is two pixels — but the shape,
   * the side that is lit and the presence of it at all are honest.
   */
  /** Where the moon is on screen, with the real numbers behind the disc. The
   *  long-press card reads exactly what was drawn, not a second guess. */
  /** The moon's screen position, and the planets' — refreshed every frame. */
  private planetPts: { key: PlanetKey; x: number; y: number; ra: number; dec: number; dist: number }[] = [];

  moonInfo() {
    if (!this.moonTex || this.moonIllum < 0.03) return null;
    const top = this.h * 0.16;
    const bottom = this.h * 0.36;
    const shownAlt = Math.max(0, Math.min(70, this.moonAlt));
    const lift = Math.pow(shownAlt / 70, 0.65);
    return {
      x: this.w * Math.min(0.93, Math.max(0.07, (this.moonAzNow() - 45) / 270)),
      y: bottom - lift * (bottom - top),
      r: (this.moonTier === 0 ? 40 : this.moonTier === 1 ? 50 : 60) / 2,
      illum: this.moonIllum,
      alt: this.moonAlt,
      az: this.moonAz,
      waxing: this.moonWaxing,
    };
  }

  /** The figure under a finger, if any. Touch is imprecise, so the hit is a wide
   *  distance to the nearest drawn line; the spotlight then covers the figure. */
  /** The landmark under a press, for the skyline card. */
  landmarkAt(x: number, y: number) {
    const base = this.h - HUD_KERB;
    for (const m of this.sky.landmarks) {
      if (x < m.x - 4 || x > m.x + m.w + 4) continue;
      if (y < m.top - 12 || y > base) continue;
      return {
        name: this.config.skylineLabels[m.kind] ?? '',
        x: m.x + m.w / 2,
        y: m.top,
        r: Math.max(20, Math.min(54, m.w / 2)),
      };
    }
    return null;
  }

  constellationAt(x: number, y: number) {
    const lst = localSidereal(new Date());
    const w = this.w, h = this.h;
    let best: { en: string; uk: string } | null = null;
    let bestD = 36;
    let box = { x0: 0, y0: 0, x1: 0, y1: 0 };
    for (const figure of CONSTELLATIONS) {
      const lines = figure.lines.map(line =>
        line.map(([ra, dec]) => projectSkyStereographic(ra, dec, lst, w, h)));
      if (lines.some(line => line.some(p => !p))) continue;
      const pts = lines.flat() as { x: number; y: number }[];
      // The same gate the sky uses before it draws a figure: fully on screen, a
      // readable size, no limb stretched across the sky. Without it a press
      // could open a card for a constellation that was never drawn, which is
      // how an empty halo got the label CASSIOPEIA.
      if (!pts.every(p => p.x > w * 0.05 && p.x < w * 0.95 && p.y > h * 0.05 && p.y < h * 0.84)) continue;
      const x0 = Math.min(...pts.map(p => p.x)), x1 = Math.max(...pts.map(p => p.x));
      const y0 = Math.min(...pts.map(p => p.y)), y1 = Math.max(...pts.map(p => p.y));
      if (Math.hypot(x1 - x0, y1 - y0) < Math.min(w, h) * 0.14) continue;
      const maxLimb = Math.min(w, h) * 0.3;
      let tooLong = false;
      for (const line of lines as { x: number; y: number }[][]) {
        for (let k = 0; k < line.length - 1; k++) {
          if (Math.hypot(line[k + 1].x - line[k].x, line[k + 1].y - line[k].y) > maxLimb) { tooLong = true; break; }
        }
        if (tooLong) break;
      }
      if (tooLong) continue;
      let d = Infinity;
      for (const line of lines as { x: number; y: number }[][]) {
        for (let k = 0; k < line.length - 1; k++) d = Math.min(d, segmentDistance(x, y, line[k], line[k + 1]));
      }
      if (d < bestD) {
        bestD = d;
        best = { en: figure.en, uk: figure.uk };
        box = { x0, y0, x1, y1 };
      }
    }
    if (!best) return null;
    return {
      names: best,
      x: (box.x0 + box.x1) / 2,
      y: (box.y0 + box.y1) / 2,
      r: Math.hypot(box.x1 - box.x0, box.y1 - box.y0) / 2,
    };
  }

  /** The planet under a finger, if any. Same wide margin as the other sky
   *  objects: a steady point is small, a fingertip is not. */
  planetAt(x: number, y: number) {
    let best: { key: PlanetKey; x: number; y: number; ra: number; dec: number; dist: number } | null = null;
    let bestD = 26;
    for (const p of this.planetPts) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestD) { bestD = d; best = p; }
    }
    if (!best) return null;
    const { alt, az } = altAz(best.ra, best.dec, localSidereal(new Date()));
    return { ...best, alt, az };
  }

  private drawPlanets(_view: FrameView, w: number, h: number) {
    const now = new Date();
    const lst = localSidereal(now);
    this.planetPts = [];
    for (const p of planetPositions(now)) {
      const pt = projectSkyStereographic(p.ra, p.dec, lst, w, h);
      if (!pt) continue; // below the horizon: not there, so not drawn
      this.planetPts.push({ key: p.key, x: pt.x, y: pt.y, ra: p.ra, dec: p.dec, dist: p.dist });
      // Venus and Jupiter are the two that stop people in the street; give them
      // the bigger halo. A planet does not twinkle, so no phase is passed.
      const big = p.key === 'venus' || p.key === 'jupiter';
      const d = big ? 5 : 4;
      const tint = PLANET_TINT[p.key];
      this.alpha.push({ tex: this.glow, x: pt.x, y: pt.y, w: d * (big ? 9 : 7), h: d * (big ? 9 : 7), color: tint, alpha: big ? 0.22 : 0.16 });
      this.alpha.push({ tex: this.white, x: pt.x, y: pt.y, w: d, h: d, color: 0xfffdf6, alpha: 0.95 });
    }
  }

  private drawMoon(view: FrameView, w: number, h: number) {
    const wall = Date.now();
    if (!this.moonMap && !this.moonMapTried) {
      this.moonMapTried = true;
      const map = new Image();
      map.onload = () => { this.moonMap = map; };
      map.src = MOON_MAP_URL;
    }
    // The art budget follows the campaign: a lamp for the ramp, the Moon later.
    const tier: 0 | 1 | 2 = view.wave <= 5 ? 0 : view.wave < 14 ? 1 : 2;
    const mapReady = !!this.moonMap;
    if (!this.moonTex || this.moonTier !== tier || this.moonHasMap !== mapReady
      || wall - this.moonAt > 600000) {
      const m = moonView(wall, 46.48, 30.73);
      const size = tier === 0 ? 96 : tier === 1 ? 160 : 256;
      this.moonTex = this.store.set(
        'moon', bakeMoonDisc(this.moonMap, m.illum, m.waxing, size, tier), size, size,
      );
      this.moonAt = wall;
      this.moonAlt = m.alt;
      this.moonAz = m.az;
      this.moonIllum = m.illum;
      this.moonWaxing = m.waxing;
      this.moonTier = tier;
      this.moonHasMap = mapReady;
    }
    const tex = this.moonTex;
    // Only the new moon is absent. The game sky is a night sky, so a moon that
    // is technically below the horizon still sits in it: phase and side are
    // real, the height is the approximation. Nobody will check the altitude, so
    // it is placed where it reads best rather than where it really is.
    if (!tex || this.moonIllum < 0.03) return;
    const top = h * 0.16;
    const bottom = h * 0.36;
    const shownAlt = Math.max(0, Math.min(70, this.moonAlt));
    const lift = Math.pow(shownAlt / 70, 0.65);
    const y = bottom - lift * (bottom - top);
    const x = w * Math.min(0.93, Math.max(0.07, (this.moonAzNow() - 45) / 270));
    const d = tier === 0 ? 40 : tier === 1 ? 50 : 60;
    // The city losing power is the moon's best night: nothing else is lit, so
    // the lit limb carries the sky. The disc never dims, and the haze around it
    // grows as the blackout deepens.
    const night = view.blackout;
    const a = 1;
    const halo = (0.05 + 0.10 * this.moonIllum) * (1 + 1.8 * night);
    const hdr = this.post.isHdr;
    // The band opens a dark lane where the moon sits: a soft patch of shadow, so
    // the galaxy never runs a bright stripe through the disc.
    this.alpha.push({
      tex: this.glow, x, y,
      w: d * 5.4, h: d * 5.4,
      color: 0x02040a, alpha: 0.3 * (1 - 0.4 * night),
    });
    // What the galaxy puts on the Moon: a cool haze around it, tinted like the
    // band, then the warm haze every moon has.
    this.alpha.push({ tex: this.glow, x, y, w: d * 3.6, h: d * 3.6, color: 0x9db2ff, alpha: halo * 0.45, hdr: hdr ? 1.3 : 1 });
    this.alpha.push({ tex: this.glow, x, y, w: d * 3.2, h: d * 3.2, color: 0xfff1cf, alpha: halo, hdr: hdr ? 1.5 : 1 });
    this.alpha.push({ tex: this.glow, x, y, w: d * 1.5, h: d * 1.5, color: 0xfff8e6, alpha: halo * 0.55, hdr: hdr ? 1.9 : 1 });
    // With the street dark the moon is the only lamp: a tight core glow over the
    // disc and a wide cool one around it, both only in the blackout.
    if (night > 0.01) {
      this.alpha.push({ tex: this.glow, x, y, w: d * 2.1, h: d * 2.1, color: 0xfffdf2, alpha: 0.42 * night });
      this.alpha.push({ tex: this.glow, x, y, w: d * 6.5, h: d * 6.5, color: 0xcfdcff, alpha: 0.13 * night });
    }
    // Blast light lands on the moon, the way it does on the skyline, but the
    // moon keeps it: a hit blooms on the lit face and fades over about a second
    // instead of dying with the blast.
    //
    // The light is directional - a blast on the left lights the left limb - so
    // the additive copy is offset toward the blasts' centroid rather than laid
    // over the whole disc. It is only recorded here: the additive batch begins
    // after this layer flushes, and pushing into it from here was wiped.
    let hit = 0, lx = 0, ly = 0, lw = 0;
    for (const b of view.blasts) {
      const age = view.now - b.born;
      if (age < 0 || age > 900) continue;
      const dd = Math.hypot(b.x - x, b.y - y);
      const wgt = (1 - age / 900) * Math.exp(-dd / (w * 0.34));
      hit += wgt;
      lx += b.x * wgt; ly += b.y * wgt; lw += wgt;
    }
    hit = Math.min(1, hit);
    const dt = Math.min(0.1, Math.max(0, (wall - this.moonFlareWall) / 1000));
    this.moonFlareWall = wall;
    this.moonFlare = Math.max(hit, this.moonFlare * Math.exp(-dt * 2.0));
    const rim = this.moonFlare;
    this.moonLight = null;
    if (rim > 0.01) {
      const dx = lw > 0 ? (lx / lw - x) : 0;
      const dy = lw > 0 ? (ly / lw - y) : 0;
      const len = Math.max(1, Math.hypot(dx, dy));
      this.moonLight = {
        x: x + (dx / len) * d * 0.16,
        y: y + (dy / len) * d * 0.16,
        d, rim, hdr,
      };
    }
    this.alpha.push({ tex: tex.tex, x, y, w: d, h: d, alpha: a });
  }

  /** The blast light on the moon. Called after `add.begin()`: the batch is
   *  cleared when it starts, so anything pushed before that is discarded. */
  private drawMoonLight() {
    const m = this.moonLight;
    const tex = this.moonTex;
    if (!m || !tex) return;
    // Multiplied, so the maria and the unlit limb add almost nothing and only
    // the sunlit half takes the light.
    this.add.push({
      tex: tex.tex, x: m.x, y: m.y, w: m.d * 1.04, h: m.d * 1.04,
      color: 0xffd9a8, alpha: 0.55 * m.rim, hdr: m.hdr ? 1.6 : 1,
    });
    // A tight bloom just past the limb, not a halo across the sky.
    this.add.push({
      tex: this.glow, x: m.x, y: m.y, w: m.d * 1.5, h: m.d * 1.5,
      color: 0xffb066, alpha: 0.22 * m.rim, hdr: m.hdr ? 1.4 : 1,
    });
  }

  private threatTex(kind: string, retro = false) {
    const map = retro ? this.threatKeysRetro : this.threatKeys;
    const key = map.get(kind) ?? this.threatKeys.get(kind);
    return (key ? this.store.get(key) : null) ?? this.store.get('drone');
  }

  /** How far a threat is drawn below its own centre. The sprite is centred on
   *  (x, y), so a long missile reaches half its art past the point the game
   *  calls its position; the city line has to be tested against the nose, not
   *  the middle, or the art sinks into the ground before it counts as a leak. */
  threatHalfHeight(kind: string, scale: number, retro = false): number {
    const t = this.threatTex(kind, retro);
    if (!t) return 15 * Math.min(scale, 3.4);
    const s = Math.min(scale, 3.4) * 40 / Math.max(1, t.w, t.h);
    return (t.h * s) / 2;
  }

  private truckBox(view: FrameView) {
    if (!view.truck.visible) return null;
    const retro = view.wave <= 5;
    const plated = view.wave >= 14;
    const body = this.tex(retro ? 'truck-retro' : plated ? 'truck-armor' : 'truck');
    if (!body) return null;
    const tw = body.w * TRUCK_SCALE;
    const th = body.h * TRUCK_SCALE;
    return { tw, th, left: this.w / 2 + view.truck.x - tw / 2, top: this.h - TRUCK_BOTTOM_GAP - th };
  }

  private pushPuff(p: Puff) {
    if (this.puffs.length >= PUFF_LIMIT) this.puffs.shift();
    this.puffs.push(p);
  }

  private updatePuffs(view: FrameView) {
    const dtSec = Math.min(0.05, Math.max(0, view.dt) / 1000);
    if (dtSec <= 0) return;
    const blocks = 20;
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      p.life -= dtSec;
      if (p.life <= 0) { this.puffs.splice(i, 1); continue; }
      const drag = Math.pow(p.drag, dtSec * 60);
      p.vx *= drag;
      p.vy = p.vy * drag + p.lift * dtSec;
      p.x += p.vx * dtSec;
      p.y += p.vy * dtSec;
      p.rot += p.spin * dtSec;
      // The truck's own smoke is the health bar: when it reaches the strip it
      // stops being a puff and becomes gas in that square. Both rows land at
      // the top edge — the colour decides which row it joins. Previously the
      // yellow puffs had to fall 28 px further, died on the way, and the bottom
      // row never filled at all.
      if (p.tint !== undefined) {
        const row = p.tint === 0xfde047 ? 1 : 0;
        // The landing line is the top edge of the upper row of cells, taken
        // from the same geometry the bar draws with.
        const geo = hudGeo(this.w, this.h);
        if (p.y >= geo.row0 - HUD_CELL_H / 2) {
          const lit = Math.round(Math.max(0, Math.min(1, view.hud.health / 100)) * blocks);
          // The first square that can still take gas, walking from the left
          // edge like water finding its level. Nearest-to-the-puff filled the
          // middle first and read as scattered squares, not one pool filling.
          let target = -1;
          for (let a = 0; a < lit; a++) {
            if (this.barFill[row * blocks + a] < 0.97) { target = a; break; }
          }
          if (target >= 0) {
            const slot = row * blocks + target;
            this.barLand[slot] = view.now;
            // A landed puff fills its square outright. Partial heights made the
            // strip look half-broken while it was working; a cell that is lit is
            // a cell the pipe has reached.
            this.barFill[slot] = 1;
            this.barVel[slot] += 2.4;
            // The fill starts at the same instant the puff arrives, with a
            // visible front falling to it, or the box appears to fill itself.
            this.barSink[slot] = 1;
            this.barShow[slot] = Math.max(this.barShow[slot], 0.22);
          }
          this.puffs.splice(i, 1);
        }
      }
    }
    this.emitTruckExhaust(view, dtSec);
    this.emitJetPlumes(view, dtSec);
    this.updateBarGas(view, dtSec);
  }

  /**
   * Gas moves while it is in the bar: it spreads along a row toward emptier
   * squares and drains out of any square health no longer allows. That is what
   * fills the strip one square at a time from the pipe outward, instead of
   * lighting all of it at once.
   */
  private updateBarGas(view: FrameView, dtSec: number) {
    const blocks = 20;
    const lit = Math.round(Math.max(0, Math.min(1, view.hud.health / 100)) * blocks);
    for (let row = 0; row < 2; row++) {
      const base = row * blocks;
      for (let i = 0; i < blocks; i++) {
        const idx = base + i;
        // Health no longer allows this square: it empties fast. Allowed squares
        // keep their gas — the strip is not a fountain, it is filled by the pipe
        // once and then holds.
        if (i >= lit && this.barFill[idx] > 0) {
          this.barFill[idx] = Math.max(0, this.barFill[idx] - 2.6 * dtSec);
        }
      }
      for (let i = 0; i < blocks - 1; i++) {
        // Never push gas into a square health has taken away.
        if (i + 1 >= lit) break;
        const a = base + i;
        const b = a + 1;
        const d = (this.barFill[a] - this.barFill[b]) * Math.min(1, 3.2 * dtSec);
        if (d === 0) continue;
        this.barFill[a] -= d;
        this.barFill[b] += d;
      }
    }
  }

  /** Diesel at the pipe: soot, not flame — grey from the first frame. */
  private emitTruckExhaust(view: FrameView, dtSec: number) {
    const box = this.truckBox(view);
    if (!box) return;
    // A pipe that is off screen cannot drop gas into the bar: without this the
    // strip used to fill from the edge before the truck had even driven in.
    if (box.left + box.tw < 10 || box.left > this.w - 10) return;
    const speed = Math.abs(this.truckVx);
    // The pipe pours for as long as the bar still has an allowed empty cell:
    // one continuous stream, not a burst with a deadline. pourUntil is only the
    // "still pouring" flag the stream is drawn from, re-armed every frame here.
    const lit = Math.round(Math.max(0, Math.min(1, view.hud.health / 100)) * 20);
    let deficit = 0;
    for (let i = 0; i < lit; i++) {
      deficit += Math.max(0, 0.97 - this.barFill[i]) + Math.max(0, 0.97 - this.barFill[20 + i]);
    }
    // Done means done: the strip is filled by the pipe and then holds, so the
    // pipe stops the moment the last square health allows has gas.
    if (deficit < 0.6) { this.truckEmitAcc = 0; this.pourUntil = 0; return; }
    this.pourUntil = view.now + 120;
    // Slow enough that the strip fills over a couple of seconds. The old rate
    // leaned on most puffs dying in the air: only one in seven reached the bar,
    // so pouring had to be violent to fill anything. Now almost every puff
    // lands, and this is the whole event — a steady feed, not a burst.
    this.truckEmitAcc += dtSec * (0.18 + Math.min(0.12, deficit * 0.006));
    const facing = this.truckFacing;
    while (this.truckEmitAcc > 0.016) {
      this.truckEmitAcc -= 0.016;
      const r = Math.random();
      // Long enough to cross the 33 px between the pipe and the strip. At 0.55
      // to 0.9 s most puffs expired a few pixels short and the square never
      // filled, which is why the bar sometimes stayed empty.
      const life = 1.25 + r * 0.45;
      // Strictly alternating blue and yellow: a random mix clumps into an
      // orange streak.
      this.exhaustFlip = !this.exhaustFlip;
      // The plume is part of the ramp, not a fixed effect: wave 1 emits chunky
      // opaque pixels with no halo, and the soft diesel haze fades in over the
      // next eleven waves — the same window the truck itself takes to stop
      // looking retro. Same volume of gas either way: the strip still fills.
      const haze = Math.min(1, Math.max(0, (view.hud.wave - 1) / 11));
      this.pushPuff({
        // Just outside the rear bumper: inside the silhouette the trail fell
        // behind the body and never read as gas leaving the truck.
        x: box.left + (facing > 0 ? -4 : box.tw + 4),
        // Out of the pipe and up a little: the gas needs a real fall to read as
        // falling into the bar rather than appearing on it.
        y: box.top + box.th * 0.45 - this.truckBounce,
        vx: -facing * (30 + r * 50),
        vy: -20 + r * 30,
        life, max: life,
        size: 9 + r * 8,
        grow: 1.7,
        rot: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 2.4,
        drag: 0.94,
        // Slow enough to watch: at 640 the gap was crossed in two frames and
        // the trail only existed for a tenth of a second.
        lift: 200,
        soot: 0.2,
        heat: 0,
        tint: this.exhaustFlip ? 0xfde047 : 0x3b82f6,
        stretch: 1.0 + Math.min(0.25, speed / 900),
        haze,
      });
    }
  }

  /** A MiG's pass: a hot core, a soot body that survives it, and a contrail. */
  private emitJetPlumes(view: FrameView, dtSec: number) {
    for (const e of view.enemies) {
      if (e.kind !== 'aviation') continue;
      const dir = e.flip ? 1 : -1;
      // The plume is altitude physics, not decoration. At height a D-30F6 burns
      // clean and the exhaust freezes into a contrail; near the ground it is a
      // smoky turbojet. One number drives both, so a low pass smokes and a high
      // one draws a thin white line.
      const alt = Math.max(0, Math.min(1, 1 - e.y / Math.max(1, this.h)));
      const soot = 0.08 + (1 - alt) * 0.62;
      const heat = 0.3 + alt * 0.35;
      // Drawn length is capped near 40 * scale; the tail sits just inside it.
      const tail = e.x - dir * Math.min(e.scale, 3.4) * 15;
      const ty = e.y + 1;

      const count = Math.max(1, Math.round(dtSec * 70));
      for (let i = 0; i < count; i++) {
        const r = Math.random();
        // Short-lived core: the flame belongs at the nozzle, not smeared down
        // the trail. The grey line behind it is what the eye should follow.
        const life = 0.3 + r * 0.25;
        this.pushPuff({
          x: tail + (Math.random() - 0.5) * 4,
          y: ty + (Math.random() - 0.5) * 5,
          vx: -dir * (70 + r * 90),
          vy: (Math.random() - 0.5) * 24 + 6,
          life, max: life,
          size: 4 + r * 3.5,
          grow: 1.9,
          rot: dir > 0 ? 0 : Math.PI,
          spin: (Math.random() - 0.5) * 1.6,
          drag: 0.88,
          lift: 2,
          soot: Math.min(1, soot + r * 0.15),
          heat,
          stretch: 1.35,
        });
      }

      // Contrails: dense and long at altitude, sparse near the deck. One
      // near-still puff per ~60 ms; the pass leaves a line, not a cloud.
      const contrails = Math.max(1, Math.round(dtSec * (alt > 0.4 ? 17 : 6)));
      for (let i = 0; i < contrails; i++) {
        const life = (2.4 + Math.random() * 1.2) * (0.7 + alt * 0.6);
        this.pushPuff({
          x: tail, y: ty + (Math.random() - 0.5) * 4,
          vx: -dir * 12, vy: 1 + Math.random() * 4,
          life, max: life,
          size: 9 + Math.random() * 5,
          grow: 2.2,
          rot: Math.random() * Math.PI,
          spin: 0,
          drag: 0.995,
          lift: 0,
          soot: 0.08,
          heat: 0,
          stretch: 1.15,
        });
      }
    }
  }

  private pushPuffSmoke(ox: number, oy: number) {
    const hdr = this.post.isHdr;
    for (const p of this.puffs) {
      const age = 1 - Math.max(0, p.life) / p.max;
      const a = Math.max(0, p.life) / p.max;
      const size = p.size * (1 + age * (p.grow - 1));
      // The bar's gas is not smoke: it is lit colour falling. The smoke atlas
      // is a dark cloud, so tinting it just made a brown smudge, and a square
      // core of white read as a pixel. Two soft glows: a hot core, a haze.
      if (p.tint !== undefined) {
        const haze = p.haze ?? 1;
        const hard = 1 - haze;
        // A soft radial glow at any size is still a soft radial glow. The early
        // levels get a flat square instead, the same flat pixels as the retro
        // health bar, and the two cross over as the run goes on.
        if (hard > 0.02) {
          const px = size * 0.55 * (1 + 0.4 * hard);
          this.add.push({
            tex: this.white,
            x: p.x + ox, y: p.y + oy,
            w: px, h: px,
            color: p.tint,
            alpha: a * 0.95 * hard,
            hdr: 1,
          });
        }
        if (haze > 0.02) {
          this.add.push({
            tex: this.glow,
            x: p.x + ox, y: p.y + oy,
            w: size * 0.8, h: size * 0.8,
            color: p.tint,
            alpha: a * 0.9 * haze,
            hdr: hdr ? 1.8 : 1,
          });
          this.add.push({
            tex: this.glow,
            x: p.x + ox, y: p.y + oy,
            w: size * 2.1, h: size * 2.1,
            color: p.tint,
            alpha: a * 0.36 * haze,
            hdr: hdr ? 1.4 : 1,
          });
        }
        continue;
      }
      const frame = Math.min(3, Math.floor(age * 4));
      const col = frame % 4;
      const row = Math.floor(frame / 4);
      // Hot at birth, soot by the end: the plume leaves a grey line once the
      // white core has burnt out.
      const cold = lerpHex(0x9aa3ad, 0x2f343a, p.soot);
      const color = p.heat > 0.02 ? lerpHex(0xffd9a2, cold, Math.min(1, age * 3.2)) : cold;
      const alpha = a * (0.16 + 0.5 * p.soot) * (p.heat > 0.02 ? 1 : 0.7);
      if (alpha <= 0.004) continue;
      this.alpha.push({
        tex: this.smokeAtlas,
        x: p.x + ox, y: p.y + oy,
        w: size * p.stretch, h: size,
        rot: p.rot,
        u0: col / 4, v0: row / 4, u1: (col + 1) / 4, v1: (row + 1) / 4,
        color,
        alpha,
      });
    }
  }

  /**
   * The pour itself: a short jet from the pipe to the cell being filled, so the
   * gas is seen travelling instead of appearing. One stream, not a hundred
   * independent puffs — the puff cloud is the smoke around it.
   */
  private pushExhaustStream(view: FrameView, ox: number, oy: number) {
    if (view.now > this.pourUntil) return;
    const box = this.truckBox(view);
    if (!box) return;
    if (box.left + box.tw < 10 || box.left > this.w - 10) return;
    const lit = Math.round(Math.max(0, Math.min(1, view.hud.health / 100)) * 20);
    if (lit <= 0) return;
    // The front is the next cell either row still needs: the stream aims at the
    // gap being filled, and it walks left to right as the pool fills.
    let front = -1;
    for (let i = 0; i < lit; i++) {
      if (this.barFill[i] < 0.97 || this.barFill[20 + i] < 0.97) { front = i; break; }
    }
    if (front < 0) return;
    const geo = hudGeo(this.w, this.h);
    const facing = this.truckFacing;
    const sx = box.left + (facing > 0 ? -4 : box.tw + 4);
    const sy = box.top + box.th * 0.45 - this.truckBounce;
    const ex = hudCellX(geo, front);
    const ey = geo.row0 - HUD_CELL_H / 2;
    const dx = ex - sx;
    const dy = ey - sy;
    const dist = Math.hypot(dx, dy) || 1;
    // The hose sags: a straight line reads as a laser.
    const bulge = Math.min(26, dist * 0.22) * (facing > 0 ? 1 : -1);
    const steps = 12;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const x = sx + dx * t + Math.sin(t * Math.PI) * bulge * 0.35;
      const y = sy + dy * t - Math.sin(t * Math.PI) * bulge;
      const flow = 0.55 + 0.45 * Math.sin(view.now * 0.02 + i * 0.9);
      const size = 7.5 * (1 - t * 0.45);
      this.add.push({
        tex: this.glow,
        x: x + ox, y: y + oy,
        w: size, h: size,
        color: i % 2 ? 0xbfdbfe : 0xfff3b0,
        alpha: 0.20 * flow,
        hdr: this.post.isHdr ? 1.6 : 1,
      });
    }
    // Landing splash, so the cell itself is where the eye ends.
    this.add.push({
      tex: this.glow, x: ex + ox, y: ey + oy,
      w: 18, h: 14,
      color: 0xdbeafe, alpha: 0.24, hdr: this.post.isHdr ? 1.8 : 1,
    });
  }

  private pushPuffHeat(ox: number, oy: number) {
    const hdr = this.post.isHdr;
    for (const p of this.puffs) {
      if (p.heat <= 0.02) continue;
      const a = Math.pow(Math.max(0, p.life) / p.max, 2.2);
      const age = 1 - Math.max(0, p.life) / p.max;
      const size = p.size * (1.05 + age * 0.9);
      this.add.push({
        tex: this.glow,
        x: p.x + ox, y: p.y + oy,
        w: size * p.stretch, h: size,
        color: p.tint ?? 0xffb066,
        alpha: a * 0.34 * p.heat,
        hdr: hdr ? 2.2 : 1,
      });
    }
  }

  /**
   * A ground hit: one broad flash sitting on the skyline, a white core, and a
   * short column up the face of the block. Everything is anchored at the city
   * line, so the light stays on the buildings instead of washing the frame.
   */
  private drawGroundFlash(view: FrameView, ox: number, oy: number) {
    const hits = view.groundHits;
    if (!hits || !hits.length) return;
    const hdr = this.post.isHdr;
    const w = this.w, h = this.h;
    for (const g of hits) {
      const age = view.now - g.born;
      if (age < 0 || age > GROUND_FLASH_MS) continue;
      const t = age / GROUND_FLASH_MS;
      const fade = Math.pow(1 - t, 2.0);
      const grow = 0.6 + 0.4 * Math.min(1, age / 90);
      const span = Math.min(w * 0.9, 440) * grow;
      this.add.push({
        tex: this.glow,
        x: g.x + ox, y: h - 62 + oy,
        w: span * 1.5, h: span * 0.6,
        color: 0xffb35c,
        alpha: 0.62 * fade,
        hdr: hdr ? 2.0 : 1,
      });
      this.add.push({
        tex: this.glow,
        x: g.x + ox, y: h - HUD_KERB + oy,
        w: span * 0.6, h: span * 0.32,
        color: 0xfff1d2,
        alpha: 0.9 * Math.pow(1 - t, 2.8),
        hdr: hdr ? 2.8 : 1,
      });
      this.add.push({
        tex: this.glow,
        x: g.x + ox, y: h - 96 + oy,
        w: span * 0.42, h: span * 0.55,
        color: 0xffc074,
        alpha: 0.38 * fade,
        hdr: hdr ? 1.8 : 1,
      });
    }
  }

  private drawTruck(view: FrameView, ox: number, oy: number) {
    if (!view.truck.visible) return;
    const retro = view.wave <= 5;
    const plated = view.wave >= 14;
    const body = this.tex(retro ? 'truck-retro' : plated ? 'truck-armor' : 'truck');
    if (!body) return;
    const w = this.w, h = this.h;
    const tw = body.w * TRUCK_SCALE;
    const th = body.h * TRUCK_SCALE;
    const left = w / 2 + view.truck.x - tw / 2;
    const top = h - TRUCK_BOTTOM_GAP - th;
    const by = -this.truckBounce;
    const dtSec = Math.min(0.05, view.dt / 1000);
    // Mirrored rig: every local x is measured from the far edge and the
    // one-sided sprites (body, driver, wheels, turret) flip with it, so the
    // cab, the driver and the gun all stay where the art put them.
    const flip = this.truckFacing < 0;
    // A blackout is a city with the lights off: the rig goes to a fifth of its
    // brightness, so the toast is the only thing still lit.
    const dim = 1 - 0.79 * view.blackout;
    const rigX = (x: number) => left + (flip ? body.w - x : x) * TRUCK_SCALE;
    const mirrored = flip ? { u0: 1, u1: 0 } : {};

    const driver = this.tex(retro ? 'driver-retro' : 'driver');
    if (driver) {
      this.alpha.push({
        tex: driver.tex,
        x: rigX(DRIVER_AT.x) + ox,
        y: top + DRIVER_AT.y * TRUCK_SCALE + by + oy,
        w: DRIVER_SIZE.w * TRUCK_SCALE,
        h: DRIVER_SIZE.h * TRUCK_SCALE,
        alpha: dim,
        ...mirrored,
      });
    }

    this.alpha.push({
      tex: body.tex,
      x: left + tw / 2 + ox,
      y: top + th / 2 + by + oy,
      w: tw, h: th,
      rot: view.truck.pitch ?? 0,
      alpha: dim,
      ...mirrored,
    });

    const wheels = retro
      ? [this.tex('wheel-l-retro'), this.tex('wheel-r-retro')]
      : [this.tex('wheel-l'), this.tex('wheel-r')];
    wheels.forEach((wheel, i) => {
      if (!wheel) return;
      this.alpha.push({
        tex: wheel.tex,
        x: rigX(WHEEL_CENTERS[i].x) + ox,
        y: top + WHEEL_CENTERS[i].y * TRUCK_SCALE + by + oy,
        w: wheel.w * TRUCK_SCALE,
        h: wheel.h * TRUCK_SCALE,
        rot: flip ? -view.truck.spin : view.truck.spin,
        alpha: dim,
        ...mirrored,
      });
    });

    const gun = this.tex(retro ? 'gun-retro' : 'gun') ?? this.tex('gun');
    if (!gun) return;
    const pivotX = rigX(GUN_BED.x);
    const basePivotY = top + GUN_BED.y * TRUCK_SCALE;
    const pivotY = basePivotY + by;
    if (view.aim && !view.paused) {
      // Mirroring the rig also mirrors the turret's rest angle, so the barrel
      // keeps pointing at the crosshair on both sides.
      const base = flip ? Math.PI - GUN_BASE_ANGLE : GUN_BASE_ANGLE;
      const target = Math.atan2(view.aim.y - basePivotY, view.aim.x - pivotX) - base;
      const d = Math.atan2(Math.sin(target - this.gunRot), Math.cos(target - this.gunRot));
      this.gunRot += d * (1 - Math.pow(0.75, dtSec * 60));
    }
    const anchorX = ((flip ? gun.w - GUN_ANCHOR.x : GUN_ANCHOR.x) - gun.w / 2) * GUN_SCALE;
    const anchorY = (GUN_ANCHOR.y - gun.h / 2) * GUN_SCALE;
    const cs = Math.cos(this.gunRot), sn = Math.sin(this.gunRot);
    this.alpha.push({
      tex: gun.tex,
      x: pivotX - (anchorX * cs - anchorY * sn) + ox,
      y: pivotY - (anchorX * sn + anchorY * cs) + oy,
      w: gun.w * GUN_SCALE,
      h: gun.h * GUN_SCALE,
      rot: this.gunRot,
      alpha: dim,
      ...mirrored,
    });
  }

  private drawEnemies(view: FrameView, ox: number, oy: number) {
    const retro = view.wave <= 5;
    for (const e of view.enemies) {
      const t = this.threatTex(e.kind, retro);
      if (!t) continue;
      const scale = Math.min(e.scale, 3.4) * 40 / Math.max(1, t.w, t.h);
      this.alpha.push({
        tex: t.tex,
        x: e.x + ox,
        y: e.y + oy,
        w: t.w * scale,
        h: t.h * scale,
        rot: e.angle,
        u0: e.flip ? 1 : 0,
        u1: e.flip ? 0 : 1,
        color: e.tint,
        // A blackout dims the threats with the city: they are harder to read
        // in the dark, and the player should feel the power go out. At 0.85 they
        // are silhouettes, which is the point of the event.
        alpha: e.alpha * (1 - 0.85 * view.blackout),
      });
    }
  }

  private drawMissiles(view: FrameView, ox: number, oy: number) {
    const bullet = this.tex('bullet');
    const hdr = this.post.isHdr;
    for (const m of view.missiles) {
      if (m.state === 'flying') {
        if (!bullet) continue;
        this.alpha.push({
          tex: bullet.tex,
          x: m.x + ox,
          y: m.y + oy,
          w: bullet.w * 0.22,
          h: bullet.h * 0.22,
          rot: Math.atan2(m.vy, m.vx) + Math.PI / 2,
          alpha: m.alpha * (1 - 0.85 * view.blackout),
        });
      } else if (m.hits > 0) {
        this.add.push({
          tex: this.glow, x: m.x + ox, y: m.y + oy,
          w: m.radius * 1.6, h: m.radius * 1.6,
          color: 0xfde047, alpha: 0.22, hdr: hdr ? 1.55 : 1,
        });
        this.add.push({
          tex: this.glow, x: m.x + ox, y: m.y + oy,
          w: m.radius * 2, h: m.radius * 2,
          color: 0xef4444, alpha: 0.14, hdr: hdr ? 1.35 : 1,
        });
      }
    }
  }

  private drawWorldText(view: FrameView, ox: number, oy: number) {
    for (const ft of view.texts) {
      if (ft.life <= 0) continue;
      const size = ft.big ? 30 : 18;
      const color = ft.big ? 0xffd500 : 0xef4444;
      const alpha = Math.max(0, ft.life / ft.maxLife);
      const cached = this.text.get(ft.text, size, color);
      const above = ft.y - (ft.big ? 52 : 34);
      const py = above < 44 ? ft.y + (ft.big ? 48 : 34) : above;
      const px = Math.max(8 + cached.w / 2, Math.min(this.w - cached.w / 2 - 8, ft.x));
      this.alpha.push({ tex: cached.tex, x: px + ox, y: py + oy, w: cached.w, h: cached.h, alpha });
      if (ft.bullet) {
        this.alpha.push({ tex: this.white, x: px - cached.w / 2 - 6 + ox, y: py + oy, w: 5, h: 5, color: 0xef4444, alpha });
      }
    }
  }

  private label(text: string, x: number, y: number, size: number, color: number, alpha = 1, align: 'left' | 'center' | 'right' = 'center') {
    if (!text) return;
    const c = this.text.get(text, size, color);
    const px = align === 'left' ? x + c.w / 2 : align === 'right' ? x - c.w / 2 : x;
    this.alpha.push({ tex: c.tex, x: px, y, w: c.w, h: c.h, alpha });
  }

  private drawHud(view: FrameView, w: number, h: number) {
    const hud = view.hud;
    // A blackout takes the interface with it: no score, no wave, no ammo, no
    // health. The footer strip is the only thing left, and that is the point.
    if (view.blackout > 0.55) return;
    // With a live raid the flag's slot belongs to Oko; the app draws its mark
    // over this spot in the DOM.
    // The strip lives at the bottom; its dark band and kerb are drawn just
    // before the sprite batch, so only the content is here. Content starts
    // below the kerb: the truck stands on that line and covered the score when
    // the row was drawn above it.
    const g = hudGeo(w, h);
    const { midY, barL } = g;

    // Two numbers, one column, far left: the enemy flag over the score and the
    // round over the ammo. The gauge gets everything to the right of them.
    const markX = barL + 13;
    const numX = barL + 28;
    // The score is the record and the ammo is what you are watching, so they do
    // not wear the same weight: the score steps down and goes quiet, the ammo
    // stays yellow and stays bright until it is nearly gone.
    const scoreSize = hud.score >= 100000 ? 13 : hud.score >= 10000 ? 16 : 19;
    if (!view.alert) {
      const fw = 20, fh = 11, fy = g.row0;
      this.alpha.push({ tex: this.white, x: markX, y: fy - fh / 3, w: fw, h: fh / 3, color: 0xffffff, alpha: 0.3 });
      this.alpha.push({ tex: this.white, x: markX, y: fy, w: fw, h: fh / 3, color: 0x0039a6, alpha: 0.3 });
      this.alpha.push({ tex: this.white, x: markX, y: fy + fh / 3, w: fw, h: fh / 3, color: 0xd52b1e, alpha: 0.3 });
    }
    this.label(String(hud.score), numX, g.row0, scoreSize, 0xcbd5e1, 1, 'left');

    // The wave, labelled: a bare number at the end of a bar says nothing about
    // what it counts. The word is 7 px, the number is the figure.
    this.label(this.config.waveLabel, g.waveX, midY - 13, 7, 0x64748b, 1, 'right');
    this.label(String(hud.wave), g.waveX, midY + 4, 21, 0xe2e8f0, 1, 'right');

    // Ammo, under the score, on the round: the slot says everything. Out of
    // ammo turns the round and the zero red; there is no separate warning line
    // floating over the sky.
    const ammo = Math.floor(hud.ammo);
    const ammoColor = ammo <= 5 ? 0xef4444 : ammo <= 10 ? 0xfca5a5 : 0xffdd00;
    const bullet = this.tex('bullet');
    if (bullet) {
      const s = 22 / bullet.h;
      this.alpha.push({
        tex: bullet.tex,
        x: markX,
        y: g.row1,
        w: bullet.w * s,
        h: bullet.h * s,
        alpha: ammo === 0 ? 0.7 : 0.3,
        color: ammo === 0 ? 0xef4444 : ammo <= 10 ? 0xfca5a5 : 0xffffff,
      });
    }
    this.label(String(ammo), numX, g.row1, 18, ammoColor, 1, 'left');

    // The progress line is the kerb now, drawn with the strip before the fight.
    // The skyline's landmarks get their names, in tiny type above the roof:
    // without them the opera is just another silhouette and nobody finds it.
    for (const m of this.sky.landmarks) {
      const name = this.config.skylineLabels[m.kind];
      if (!name) continue;
      this.label(name, m.x + m.w / 2, m.top - 7, 6, 0x94a3b8, 0.6);
    }

    this.drawWaveCard(view, w, h);
    if (hud.hint) {
      const lines = hud.hint.split('\n');
      lines.forEach((line, i) => this.label(line, w / 2, h * 0.25 + i * 18, 15, 0xdbeafe, 0.85));
    }

    if (hud.adminTier > 0) {
      this.label(`TIER ${hud.adminTier} · ×${hud.tierSpeed.toFixed(2)}`, 16, 54, 12, 0x22d3ee, 1, 'left');
    }
    if (hud.migBanner) {
      const p = view.migFlash / 1100;
      this.label('MiG DOWN', w / 2, h * 0.7, 34, 0xffffff, Math.min(1, p * 2.2));
    }

    // The health bar belongs to the player, not to the feed: a Starlink outage
    // or the power-countdown strips the HUD's voice, never the health. Only the
    // blackout takes it, and that returns above. Hiding it here left the screen
    // with a flag and a score for the length of every event.
    const blocks = 20;
    const lit = Math.round(Math.max(0, Math.min(1, hud.health / 100)) * blocks);
    // Early waves wear the retro art, and the bar is part of that art: a flat
    // stepped fill, no wisps, no breathing, no glow. The gas is the reward for
    // getting past wave 5, not the first thing the player sees.
    const retroBar = view.wave <= 5;
    // No panel behind the run: the cells are their own frames, and the dark
    // gutter drew a second, softer bar under them that only added edges.
    // The bar is a row of empty boxes. Nothing in them is coloured until the
    // truck's exhaust falls in: the gas is the only colour the bar has, and
    // health decides how many boxes are allowed to hold any.
    const dtSec = Math.min(0.05, Math.max(0, view.dt) / 1000);
    for (let i = 0; i < blocks; i++) {
      const on = i < lit;
      const x = hudCellX(g, i);
      const bw = g.cw;
      for (let row = 0; row < 2; row++) {
        const idx = row * blocks + i;
        // The fill is gas that arrived, not a target being approached: only the
        // pipe puts anything in these boxes. barVel just wobbles the surface.
        const gas = Math.min(1, this.barFill[idx]);
        // The drawn level chases the real one. A landed puff used to set the
        // square from empty to full in a single frame, so the strip read as
        // solid blocks switching on rather than smoke settling. ~0.3 s to rise
        // is slow enough to watch and still finishes before the next landing.
        this.barShow[idx] += (gas - this.barShow[idx]) * Math.min(1, dtSec * 7);
        const show = this.barShow[idx];
        this.barVel[idx] *= Math.pow(0.03, dtSec);
        const sink = this.barSink[idx];
        if (sink > 0) this.barSink[idx] = Math.max(0, sink - dtSec * 6);
        const pulse = Math.max(0, 1 - (view.now - this.barLand[idx]) / 420);
        const breathe = 0.5 + 0.5 * Math.sin(view.now * 0.0023 + i * 0.7 + row * 1.9);
        const y = row === 0 ? g.row0 : g.row1;
        const frame = 0x94a3b8;
        const gasCol = row === 0 ? 0x4f8ff0 : 0xffd94a;
        const b = 1.1;
        // The gas front: the puff has just gone in, and this is the level
        // dropping from the lid to meet the gas. Without it the box simply
        // filled, which is what made a pour look like a gauge resetting.
        if (sink > 0.01) {
          const lid = y - HUD_CELL_H / 2 + 1.5;
          const surf = y + HUD_CELL_H / 2 - (HUD_CELL_H - 1.6) * show - 1;
          const front = lid + (surf - lid) * (1 - sink);
          this.alpha.push({
            tex: this.glow, x, y: front,
            w: bw * 0.9, h: 5,
            color: row === 0 ? 0xbfdcff : 0xfff2b0,
            alpha: 0.5 * sink,
            hdr: this.post.isHdr ? 1.4 : 1,
          });
        }
        // The box itself: a solid dark square, brighter while health allows it
        // to hold gas. The HUD has to read before any gas arrives.
        this.alpha.push({
          tex: this.white, x, y, w: bw - 1.2, h: HUD_CELL_H,
          color: on ? 0x16263f : 0x0a1120, alpha: 0.9,
        });
        // Empty: four grey hairlines, still readable as a box. Health shows in
        // the frame itself, so a wave that starts with a dry bar still reads as
        // full health instead of no HUD at all.
        const edge = on ? (gas > 0.02 ? 0.34 : 0.26) : 0.1;
        this.alpha.push({ tex: this.white, x, y: y - HUD_CELL_H / 2 - 0.4, w: bw, h: b, color: frame, alpha: edge });
        this.alpha.push({ tex: this.white, x, y: y + HUD_CELL_H / 2 + 0.4, w: bw, h: b, color: frame, alpha: edge });
        this.alpha.push({ tex: this.white, x: x - bw / 2 + b / 2, y, w: b, h: HUD_CELL_H + 2, color: frame, alpha: edge });
        this.alpha.push({ tex: this.white, x: x + bw / 2 - b / 2, y, w: b, h: HUD_CELL_H + 2, color: frame, alpha: edge });
        // The gas itself: a shallow body, two wisps climbing through it, and a
        // soft surface instead of a hard cut. At 24 px a flat rect with a bright
        // line on top is a filled gauge; the wisps and the soft edge are what
        // make the same shape read as smoke. Waves 1-5 get the flat version:
        // the bar is pixel art with the rest of the retro pack.
        if (show > 0.01 && retroBar) {
          // Four-pixel steps, no wobble, no pulse: the level clicks up like a
          // segmented meter rather than flowing.
          const hgt = Math.min(HUD_CELL_H - 0.8, Math.round((HUD_CELL_H - 0.8) * show / 4) * 4);
          if (hgt > 0) {
            const surf = y + HUD_CELL_H / 2 - 0.4 - hgt;
            this.alpha.push({
              tex: this.white, x, y: y + HUD_CELL_H / 2 - 0.4 - hgt / 2,
              w: bw - 2.4, h: hgt,
              color: gasCol, alpha: 0.62,
            });
            this.alpha.push({
              tex: this.white, x, y: surf,
              w: bw - 2.4, h: 2,
              color: row === 0 ? 0xcfe4ff : 0xfff3b8, alpha: 0.85,
            });
          }
        } else if (show > 0.01) {
          const wob = this.barVel[idx] * 0.6 + breathe * 0.3;
          const hgt = (HUD_CELL_H - 0.8) * show;
          const cy = y + HUD_CELL_H / 2 - 0.4 - hgt / 2 - wob * 0.3;
          const surf = y + HUD_CELL_H / 2 - 0.4 - hgt - wob * 0.5;
          const a0 = Math.min(1, show * 2.2);
          this.alpha.push({
            tex: this.white, x, y: cy,
            w: bw - 2.4, h: hgt,
            color: gasCol,
            alpha: (0.2 + 0.16 * show + 0.14 * pulse) * a0,
          });
          if (hgt > 7) {
            // Two billows per cell, rising and fading as they reach the
            // surface, on a phase that differs per cell so the row never
            // pulses in unison.
            const t = view.now * 0.0009 + i * 0.61 + row * 1.7;
            for (let k = 0; k < 2; k++) {
              const ph = t + k * 5.1;
              const rise = ph - Math.floor(ph);
              this.alpha.push({
                tex: this.glow,
                x: x + Math.sin(ph * 2.3) * bw * 0.2,
                y: y + HUD_CELL_H / 2 - 0.4 - hgt * (0.18 + rise * 0.82),
                w: bw * 0.85, h: Math.max(6, hgt * 0.55),
                color: gasCol,
                alpha: (0.17 - 0.09 * rise) * a0,
              });
            }
          }
          // The surface: a soft band that lifts and thickens with the level,
          // with a faint hairline for the eye to read the height by.
          this.alpha.push({
            tex: this.glow, x, y: surf + 1,
            w: (bw - 1.2) * (0.99 + 0.02 * breathe), h: 7,
            color: row === 0 ? 0xbcd8ff : 0xfff0a8,
            alpha: (0.2 + 0.22 * show + 0.18 * pulse) * a0,
          });
          this.alpha.push({
            tex: this.white, x, y: surf,
            w: bw - 2.4, h: 1.2,
            color: row === 0 ? 0xcfe4ff : 0xfff3b8,
            // Fades as the square fills: a full cell is gas to the lid, not a
            // gauge with a line drawn across it.
            alpha: (0.28 + 0.12 * show) * (1 - 0.55 * show) * a0,
          });
        }
      }
    }
  }

  private drawWaveCard(view: FrameView, w: number, h: number) {
    const hud = view.hud;
    if (hud.waveFlash <= 0.01) return;
    const a = Math.min(1, hud.waveFlash * 2.2);
    const isThreat = !!hud.threatKind;
    const isMig = hud.threatKind === 'aviation';
    const cw = Math.min(w - 24, isThreat ? 300 : 320);
    // A MiG is a wide side view turned on its end, so it needs the taller card
    // to exist at any size at all.
    const ch = isThreat ? (isMig ? 200 : 168) : 62;
    const cy = h * 0.4;
    this.alpha.push({ tex: this.white, x: w / 2, y: cy, w: cw, h: ch, color: 0x020617, alpha: (isThreat ? 0.8 : 0.62) * a });
    this.alpha.push({ tex: this.white, x: w / 2, y: cy - ch / 2, w: cw, h: 1.5, color: 0x67e8f9, alpha: 0.65 * a });
    this.alpha.push({ tex: this.white, x: w / 2, y: cy + ch / 2, w: cw, h: 1.5, color: 0x67e8f9, alpha: 0.65 * a });

    if (isThreat) {
      this.label(hud.waveTitle, w / 2, cy - ch / 2 + 22, 15, 0x67e8f9, a);
      const t = this.threatTex(hud.threatKind!, view.wave <= 5);
      if (t) {
        // Fit the art inside the card, never grow it to fill: the title row and
        // the caption row are reserved, and the rotated footprint is what has
        // to fit. The old max() heuristic let a tall missile art run straight
        // over the title and out of the card.
        const artW = isMig ? t.h : t.w;
        const artH = isMig ? t.w : t.h;
        const s = Math.min((cw - 46) / Math.max(1, artW), (ch - 74) / Math.max(1, artH));
        this.alpha.push({
          tex: t.tex, x: w / 2, y: cy, w: t.w * s, h: t.h * s,
          u0: isMig ? 1 : 0,
          u1: isMig ? 0 : 1,
          rot: isMig ? -Math.PI / 2 : 0,
          alpha: a,
        });
      }
      const nameSize = hud.waveSub.length > 26 ? 11 : 13;
      this.label(hud.waveSub, w / 2, cy + ch / 2 - 26, nameSize, 0xffffff, a);
      return;
    }

    this.label(hud.waveTitle, w / 2, cy - 11, 12, 0x67e8f9, a);
    this.label(hud.waveSub, w / 2, cy + 15, 14, 0xffffff, a);
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.sky.destroy();
    this.post.destroy();
    this.alpha.destroy();
    this.add.destroy();
    this.worldText.destroy();
    this.store.destroy();
    this.text.clear();
    this.gl.deleteTexture(this.white);
    this.gl.deleteTexture(this.explosionAtlas);
    this.gl.deleteTexture(this.explosionAtlasRetro);
    this.gl.deleteTexture(this.smokeAtlas);
    this.gl.deleteTexture(this.glow);
    this.gl.deleteTexture(this.ringTex);
    this.gl.deleteProgram(this.spriteProg);
    this.canvas.remove();
  }
}
