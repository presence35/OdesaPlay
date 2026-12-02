import { SpriteBatch } from './batch';
import { createProgram, createTexture, whiteTexture, SPRITE_FS, SPRITE_VS } from './gl';
import { loadImage, TextureStore } from './assets';
import { TextCache } from './text';
import { PostFX } from './post';
import { Sky } from './sky';
import { Fx, paletteFor } from './fx';
import { bakeExplosionAtlas, bakeGlow, retroizeAtlas } from './bake/explosions';
import { bakeRing, bakeSmokeAtlas } from './bake/smoke';
import { bakeDriver, bakePixel, bakeTruckArmor, bakeTruckRetro } from './bake/truck';
import { threatUrl } from '../threatArt';
import { detectTier, QualityGovernor, tierSettings, type QualitySettings } from './quality';
import type { EngineConfig, FrameView, QualityTier, SkyEventKind } from './types';

const TRUCK_SCALE = 0.21;
const TRUCK_BOTTOM_GAP = 60;
const TRUCK_IMG_H = 265;
const GUN_SCALE = 0.10;
// The pintle sits on the bed rail, not at the middle of the gun art.
const GUN_ANCHOR = { x: 88, y: 246 };
const GUN_BASE_ANGLE = Math.atan2(20 - GUN_ANCHOR.y, 238 - GUN_ANCHOR.x);
// Source-space mount point on the bed (truck-body is 534 x 265).
const GUN_BED = { x: 140, y: 96 };
const DRIVER_AT = { x: 293, y: 86 };
const DRIVER_SIZE = { w: 78, h: 90 };
const WHEEL_CENTERS = [{ x: 129, y: 217 }, { x: 450, y: 214 }];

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
  private truckBounce = 0;
  private truckBounceVel = 0;
  private exhaust: { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number }[] = [];
  private shock = { x: 0.5, y: 0.5, r: 0, s: 0 };
  private flash = 0;
  private lastMigBlast = -1;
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
    this.quality = tierSettings(tier);
    this.governor = new QualityGovernor(tier, () => performance.now());
    this.text = new TextCache(gl, Math.max(3, this.quality.dpr));
    this.post = new PostFX(gl, 1, 1);
    this.sky = new Sky(this.store, this.quality, () => {});
    const baseAtlas = bakeExplosionAtlas(this.quality.explosionCell);
    this.explosionAtlas = createTexture(gl, baseAtlas);
    this.explosionAtlasRetro = createTexture(gl, retroizeAtlas(baseAtlas));
    this.smokeAtlas = createTexture(gl, bakeSmokeAtlas(this.quality.explosionCell));
    this.glow = createTexture(gl, bakeGlow(128), true, true);
    this.ringTex = createTexture(gl, bakeRing(160), true, true);
    this.fx = new Fx(this.explosionAtlas, this.explosionAtlasRetro, this.smokeAtlas, this.glow, this.ringTex, this.white);
    this.threatFamily = config.threatArt;
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      window.dispatchEvent(new CustomEvent('odesa:gpu-crash'));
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
    this.store.set('driver-retro', bakePixel(driver, 3), 96, 112);
    try {
      const gun = await loadImage('/games/drones/gun.png');
      this.store.set('gun-retro', bakePixel(gun, 5), gun.naturalWidth, gun.naturalHeight);
    } catch {}
  }

  /**
   * Three truck fins along the campaign. All baked at boot from the same art,
   * so the draw path never branches beyond a texture key.
   */
  private async buildTruckSkins() {
    try {
      const [body, wl, wr] = await Promise.all([
        loadImage('/games/drones/truck-body.png'),
        loadImage('/games/drones/truck-wheel-l.png'),
        loadImage('/games/drones/truck-wheel-r.png'),
      ]);
      this.store.set('truck-retro', bakeTruckRetro(body), body.naturalWidth, body.naturalHeight);
      this.store.set('truck-armor', bakeTruckArmor(body), body.naturalWidth, body.naturalHeight);
      this.store.set('wheel-l-retro', bakeTruckRetro(wl), wl.naturalWidth, wl.naturalHeight);
      this.store.set('wheel-r-retro', bakeTruckRetro(wr), wr.naturalWidth, wr.naturalHeight);
    } catch {
      // Missing art keeps the clean body; the game still runs.
    }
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
        // The recon render is nose-up; turn it so it descends with the rest.
        let src: HTMLImageElement | HTMLCanvasElement = img;
        if (f === 'recon') {
          const w = img.naturalWidth, h = img.naturalHeight;
          const c = document.createElement('canvas');
          c.width = w; c.height = h;
          const cx = c.getContext('2d')!;
          cx.translate(w / 2, h / 2);
          cx.rotate(Math.PI);
          cx.drawImage(img, -w / 2, -h / 2);
          src = c;
        }
        this.store.set(key, src, img.naturalWidth, img.naturalHeight);
        this.store.set(retroKey, bakePixel(src, 4), img.naturalWidth, img.naturalHeight);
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
    const next = tierSettings(tier);
    if (next.tier === this.quality.tier) return;
    const oldAtlas = this.explosionAtlas;
    const oldRetro = this.explosionAtlasRetro;
    const oldSmoke = this.smokeAtlas;
    this.quality = next;
    this.governor.tier = tier;
    this.sky.setQuality(next);
    this.text.clear();
    this.text = new TextCache(this.gl, Math.max(3, this.quality.dpr));
    const baseAtlas = bakeExplosionAtlas(this.quality.explosionCell);
    this.explosionAtlas = createTexture(this.gl, baseAtlas);
    this.explosionAtlasRetro = createTexture(this.gl, retroizeAtlas(baseAtlas));
    this.smokeAtlas = createTexture(this.gl, bakeSmokeAtlas(this.quality.explosionCell));
    this.gl.deleteTexture(oldAtlas);
    this.gl.deleteTexture(oldRetro);
    this.gl.deleteTexture(oldSmoke);
    this.fx = new Fx(this.explosionAtlas, this.explosionAtlasRetro, this.smokeAtlas, this.glow, this.ringTex, this.white);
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
    this.post.resize(this.canvas.width, this.canvas.height);
  }

  prebakeSky(wave: number) {
    this.sky.ensureNormal(this.w, this.h, wave);
    this.sky.prebake('starlink');
    this.sky.prebake('blackout');
  }

  setEvent(kind: SkyEventKind | null) {
    this.sky.setEvent(kind);
  }

  /** Called when a new run starts: no sky event, flash or camera left over. */
  reset() {
    this.sky.reset();
    this.flash = 0;
    this.shock = { x: 0.5, y: 0.5, r: 0, s: 0 };
    this.camZoom = 1;
    this.camTarget = 1;
    this.lastMigBlast = -1;
    this.truckBounce = 0;
    this.truckBounceVel = 0;
    this.truckVx = 0;
    this.lastTruckX = 0;
    this.lastTruckVx = 0;
    this.exhaust.length = 0;
  }

  sync(view: FrameView) {
    if (this.destroyed) return;
    const gl = this.gl;
    if (this.container.clientWidth !== this.w || this.container.clientHeight !== this.h) this.resize();
    if (this.canvas.width !== Math.round(this.w * this.dpr)) this.resize();

    const next = this.governor.sample(view.dt);
    if (next) this.setQuality(next);

    const w = this.w, h = this.h;
    const shake = view.screenShake;
    const ox = shake > 0.2 ? (Math.random() - 0.5) * shake : 0;
    const oy = shake > 0.2 ? (Math.random() - 0.5) * shake : 0;

    // The first frame of a MiG blast is the cinematic trigger.
    const mig = view.blasts.find(b => b.style === 'mig' && view.now - b.born < 90);
    if (mig && mig.id !== this.lastMigBlast) {
      this.lastMigBlast = mig.id;
      this.camTarget = 1.05;
      this.shock = { x: mig.x / w, y: mig.y / h, r: 0.01, s: 0.32 };
      this.flash = 0.2;
    }
    this.camZoom += (this.camTarget - this.camZoom) * 0.14;
    this.camTarget += (1 - this.camTarget) * 0.06;
    this.shock.r += (1.15 - this.shock.r) * 0.09;
    this.shock.s *= 0.94;
    if (this.shock.s < 0.02) this.shock.s = 0;
    this.flash *= 0.82;
    if (this.flash < 0.01) this.flash = 0;

    this.sky.setEvent(view.event);
    this.sky.update(view.now, view.wave, w, h, view.dt);

    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    this.post.begin();

    this.alpha.begin();
    this.sky.draw(this.alpha, w, h, view.now);

    // Ground: the one yellow line the game never loses. Below it the surface is
    // dark — an amber slab there read as a giant yellow box under the footer
    // whenever the health flag was hidden for an event.
    this.alpha.push({ tex: this.white, x: w / 2, y: h - 30, w, h: 60, color: 0x070c16, alpha: 0.9 });
    this.alpha.push({ tex: this.white, x: w / 2, y: h - 60, w, h: 2, color: 0xeab308, alpha: 0.9 - 0.35 * view.blackout });
    this.alpha.push({ tex: this.white, x: w / 2, y: h - 58, w, h: 14, color: 0xeab308, alpha: 0.1 - 0.05 * view.blackout });

    const dtSec = Math.min(0.05, view.dt / 1000);
    this.truckVx = (view.truck.x - this.lastTruckX) / Math.max(0.001, dtSec);
    if (Math.abs(this.lastTruckVx) > 70 && Math.abs(this.truckVx) < 25) {
      this.truckBounceVel = -Math.min(26, Math.abs(this.lastTruckVx) * 0.055);
    }
    this.truckBounceVel += (-110 * this.truckBounce - 13 * this.truckBounceVel) * dtSec;
    this.truckBounce = Math.min(18, this.truckBounce + this.truckBounceVel * dtSec);
    if (this.truckBounce < 0) { this.truckBounce = 0; this.truckBounceVel *= -0.35; }
    this.lastTruckX = view.truck.x;
    this.lastTruckVx = this.truckVx;

    this.drawTruck(view, ox, oy);
    this.drawEnemies(view, ox, oy);
    this.fx.drawSmoke(this.alpha, view.blasts, view.now);

    this.add.begin();
    this.drawMissiles(view, ox, oy);
    this.fx.drawParticles(this.add, view.particles, this.quality.maxParticles);
    this.fx.drawFire(this.alpha, this.add, view.blasts, view.now, this.quality.explosionCell, 90, view.wave <= 5);

    // World text and the colour overlays sit above fire, still under post.
    this.worldText.begin();
    this.fx.drawSmokeTop(this.worldText, view.blasts, view.now);
    this.drawWorldText(view, ox, oy);

    if (view.flashRed > 0.01) {
      // Damage reads in Ukrainian colours: a blue wash over the sky, yellow
      // along the ground. A full red screen looked like a failure state.
      this.worldText.push({ tex: this.white, x: w / 2, y: h * 0.25, w, h: h * 0.5, color: 0x0057b7, alpha: view.flashRed * 0.3 });
      this.worldText.push({ tex: this.white, x: w / 2, y: h * 0.75, w, h: h * 0.5, color: 0xffdd00, alpha: view.flashRed * 0.18 });
    }
    if (view.migFlash > 0.01) {
      this.worldText.push({ tex: this.white, x: w / 2, y: h / 2, w, h, color: 0xffffff, alpha: Math.min(0.22, view.migFlash / 900 * 0.22) });
    }

    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.alpha.flush(this.spriteProg, this.uRes, this.uTex, this.uCam, this.uOrigin, w, h, this.camZoom);
    gl.blendFunc(gl.ONE, gl.ONE);
    this.add.flush(this.spriteProg, this.uRes, this.uTex, this.uCam, this.uOrigin, w, h, this.camZoom);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.worldText.flush(this.spriteProg, this.uRes, this.uTex, this.uCam, this.uOrigin, w, h, this.camZoom);

    const chroma = view.migFlash > 0 ? Math.min(1.4, view.migFlash / 700) : 0;
    this.post.present(this.quality.bloom, view.now, chroma, this.quality.tier === 'low' ? 0 : 0.045, {
      shock: this.shock,
      flash: this.flash,
      zoom: this.camZoom,
    });

    // HUD is drawn after post: always sharp, never bloomed.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.alpha.begin();
    this.drawHud(view, w, h);
    if (view.aim?.active) this.fx.drawReticle(this.alpha, view.aim.x, view.aim.y, true);
    if (view.helper) this.fx.drawHelper(this.alpha, view.helper.x, view.helper.y, view.now);
    this.alpha.flush(this.spriteProg, this.uRes, this.uTex, this.uCam, this.uOrigin, w, h, 1);
  }

  private tex(key: string) {
    return this.store.get(key);
  }

  private threatTex(kind: string, retro = false) {
    const map = retro ? this.threatKeysRetro : this.threatKeys;
    const key = map.get(kind) ?? this.threatKeys.get(kind);
    return (key ? this.store.get(key) : null) ?? this.store.get('drone');
  }

  private drawTruck(view: FrameView, ox: number, oy: number) {
    if (!view.truck.visible) return;
    // The truck matures with the campaign: dusty retro, clean, then plated.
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

    // Diesel exhaust: only while the truck is actually rolling.
    for (let i = this.exhaust.length - 1; i >= 0; i--) {
      const p = this.exhaust[i];
      p.life -= dtSec;
      if (p.life <= 0) { this.exhaust.splice(i, 1); continue; }
      p.x += p.vx * dtSec;
      p.y += p.vy * dtSec;
      p.vy -= 6 * dtSec;
    }
    if (Math.abs(this.truckVx) > 55 && Math.random() < 0.55) {
      const dir = Math.sign(this.truckVx) || 1;
      this.exhaust.push({
        x: left + (dir > 0 ? 2 : tw - 2),
        y: top + th * 0.72 + by,
        vx: -dir * (28 + Math.random() * 34),
        vy: -8 - Math.random() * 16,
        life: 0.55 + Math.random() * 0.35,
        max: 0.9,
        size: 7 + Math.random() * 7,
      });
      if (this.exhaust.length > 40) this.exhaust.shift();
    }
    for (const p of this.exhaust) {
      const a = Math.max(0, p.life / p.max);
      const frame = Math.min(3, Math.floor((1 - a) * 4));
      const col = frame % 4;
      const row = Math.floor(frame / 4);
      this.alpha.push({
        tex: this.smokeAtlas,
        x: p.x + ox,
        y: p.y + oy,
        w: p.size * (1.8 - a * 0.6),
        h: p.size * (1.8 - a * 0.6),
        u0: col / 4, v0: row / 4, u1: (col + 1) / 4, v1: (row + 1) / 4,
        color: 0x6b7280,
        alpha: a * 0.42,
      });
    }

    // Driver first: the cab window is a transparent hole in the body art, so a
    // head and shoulders show through from behind.
    const driver = this.tex(retro ? 'driver-retro' : 'driver');
    if (driver) {
      this.alpha.push({
        tex: driver.tex,
        x: left + DRIVER_AT.x * TRUCK_SCALE + ox,
        y: top + DRIVER_AT.y * TRUCK_SCALE + by + oy,
        w: DRIVER_SIZE.w * TRUCK_SCALE,
        h: DRIVER_SIZE.h * TRUCK_SCALE,
      });
    }

    // The body rocks on its suspension: a stop is a deceleration, and a
    // deceleration is weight moving forward.
    this.alpha.push({
      tex: body.tex,
      x: left + tw / 2 + ox,
      y: top + th / 2 + by + oy,
      w: tw, h: th,
      rot: view.truck.pitch ?? 0,
    });

    const wheels = retro
      ? [this.tex('wheel-l-retro'), this.tex('wheel-r-retro')]
      : [this.tex('wheel-l'), this.tex('wheel-r')];
    wheels.forEach((wheel, i) => {
      if (!wheel) return;
      this.alpha.push({
        tex: wheel.tex,
        x: left + WHEEL_CENTERS[i].x * TRUCK_SCALE + ox,
        y: top + WHEEL_CENTERS[i].y * TRUCK_SCALE + by + oy,
        w: wheel.w * TRUCK_SCALE,
        h: wheel.h * TRUCK_SCALE,
        rot: view.truck.spin,
      });
    });

    const gun = this.tex(retro ? 'gun-retro' : 'gun') ?? this.tex('gun');
    if (!gun) return;
    // Pintle mount on the bed rail. The sprite rotates around the anchor, not
    // its own centre, so the tripod stays planted however the barrel swings.
    const pivotX = left + GUN_BED.x * TRUCK_SCALE;
    const basePivotY = top + GUN_BED.y * TRUCK_SCALE;
    const pivotY = basePivotY + by;
    if (view.aim) {
      const target = Math.atan2(view.aim.y - basePivotY, view.aim.x - pivotX) - GUN_BASE_ANGLE;
      const d = Math.atan2(Math.sin(target - this.gunRot), Math.cos(target - this.gunRot));
      this.gunRot += d * 0.25;
    }
    const anchorX = (GUN_ANCHOR.x - gun.w / 2) * GUN_SCALE;
    const anchorY = (GUN_ANCHOR.y - gun.h / 2) * GUN_SCALE;
    const cs = Math.cos(this.gunRot), sn = Math.sin(this.gunRot);
    this.alpha.push({
      tex: gun.tex,
      x: pivotX - (anchorX * cs - anchorY * sn) + ox,
      y: pivotY - (anchorX * sn + anchorY * cs) + oy,
      w: gun.w * GUN_SCALE,
      h: gun.h * GUN_SCALE,
      rot: this.gunRot,
    });
  }

  private drawEnemies(view: FrameView, ox: number, oy: number) {
    const retro = view.wave <= 5;
    for (const e of view.enemies) {
      const t = this.threatTex(e.kind, retro);
      if (!t) continue;
      // The cap keeps a stray scale from filling the screen. A side-view jet is
      // wide but short, so its longest side needs more room than a drone's.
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
        alpha: e.alpha * (1 - 0.72 * view.blackout),
      });
    }
  }

  private drawMissiles(view: FrameView, ox: number, oy: number) {
    const bullet = this.tex('bullet');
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
          alpha: m.alpha * (1 - 0.72 * view.blackout),
        });
      } else if (m.hits > 0) {
        this.add.push({ tex: this.glow, x: m.x + ox, y: m.y + oy, w: m.radius * 1.6, h: m.radius * 1.6, color: 0xfde047, alpha: 0.22 });
        this.add.push({ tex: this.glow, x: m.x + ox, y: m.y + oy, w: m.radius * 2, h: m.radius * 2, color: 0xef4444, alpha: 0.14 });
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
    // RU flag + score.
    this.alpha.push({ tex: this.white, x: 29.5, y: 22, w: 27, h: 6, color: 0xffffff });
    this.alpha.push({ tex: this.white, x: 29.5, y: 28, w: 27, h: 6, color: 0x0039a6 });
    this.alpha.push({ tex: this.white, x: 29.5, y: 34, w: 27, h: 6, color: 0xd52b1e });
    this.alpha.push({ tex: this.white, x: 29.5, y: 22, w: 27, h: 18, color: 0x334155, alpha: 0.15 });
    this.label(String(hud.score), 50, 26, 24, 0xffffff, 1, 'left');

    // Campaign rail. It used to be 21 tick marks plus a second line, which on
    // a phone reads as a barcode. One wave, one bar, and the total as a number.
    const railW = Math.min(210, Math.max(130, w * 0.46));
    const railX = (w - railW) / 2;
    const hard = hud.mode === 'hard';
    const onColor = hard ? 0xfb7185 : 0x86efac;
    const prog = Math.max(0, Math.min(1, hud.waveKills / Math.max(1, hud.waveTargets)));
    // Two sizes: the number is what you read mid-wave, the total is context.
    const waveText = `${this.config.waveLabel} ${hud.wave}`;
    const waveCol = hard ? 0xf87171 : 0x86efac;
    const a = this.text.get(waveText, 12, waveCol);
    const b = this.text.get('/ 21', 9, 0x94a3b8);
    const total = a.w + 3 + b.w;
    this.alpha.push({ tex: a.tex, x: w / 2 - total / 2 + a.w / 2, y: 12, w: a.w, h: a.h, alpha: 1 });
    this.alpha.push({ tex: b.tex, x: w / 2 - total / 2 + a.w + 3 + b.w / 2, y: 13, w: b.w, h: b.h, alpha: 1 });
    const trackY = 27, trackH = 3;
    this.alpha.push({ tex: this.white, x: railX + railW / 2, y: trackY, w: railW, h: trackH, color: 0x1e293b, alpha: 0.9 });
    this.alpha.push({
      tex: this.white,
      x: railX + (railW * prog) / 2,
      y: trackY,
      w: Math.max(2, railW * prog),
      h: trackH,
      color: prog >= 1 ? 0x4ade80 : onColor,
      alpha: 1,
    });

    // Ammo.
    const ammo = Math.floor(hud.ammo);
    const ammoColor = ammo <= 5 ? 0xef4444 : 0xffdd00;
    this.label(String(ammo), w - 16, 26, 24, ammoColor, 1, 'right');
    const bullet = this.tex('bullet');
    if (bullet) {
      // Keep the art's aspect; drawing a 24x116 bullet into a square is what
      // made the HUD icon look like a stretched smear.
      const s = 28 / bullet.h;
      this.alpha.push({
        tex: bullet.tex,
        x: w - 16 - (String(ammo).length * 14) - 16,
        y: 26,
        w: bullet.w * s,
        h: bullet.h * s,
      });
    }
    if (hud.outOfAmmo) this.label(this.config.outOfAmmoLabel, w - 16, 48, 14, 0xef4444, 1, 'right');
    else if (hud.lowAmmo) this.label(this.config.lowAmmoLabel, w - 16, 48, 11, 0xfca5a5, 1, 'right');

    this.drawWaveCard(view, w, h);
    if (hud.hint) {
      const lines = hud.hint.split('\n');
      // Above the action, never over the spot the player is aiming at.
      lines.forEach((line, i) => this.label(line, w / 2, h * 0.25 + i * 18, 15, 0xdbeafe, 0.85));
    }

    if (hud.adminTier > 0) {
      this.label(`TIER ${hud.adminTier} · ×${hud.tierSpeed.toFixed(2)}`, 16, 54, 12, 0x22d3ee, 1, 'left');
    }
    if (hud.migBanner) {
      const p = view.migFlash / 1100;
      this.label('MiG DOWN', w / 2, h * 0.7, 34, 0xffffff, Math.min(1, p * 2.2));
    }

    // Health strip. Gone entirely while a footer message owns the bottom: a
    // dimmed Ukrainian bar still reads as a bright yellow slab.
    if (view.event || view.banner) return;
    const blocks = 20, gap = 2;
    const bw = (w - gap * (blocks - 1)) / blocks;
    const lit = Math.round(Math.max(0, Math.min(1, hud.health / 100)) * blocks);
    const barY = h - 60;
    const footerDim = 1;
    this.alpha.push({ tex: this.white, x: w / 2, y: barY + 30, w, h: 60, color: 0x0f172a, alpha: 0.45 * footerDim });
    for (let i = 0; i < blocks; i++) {
      const on = i < lit;
      const x = i * (bw + gap) + bw / 2;
      this.alpha.push({ tex: this.white, x, y: barY + 16, w: bw, h: 26, color: 0x0057b7, alpha: (on ? 0.92 : 0.16) * footerDim });
      this.alpha.push({ tex: this.white, x, y: barY + 44, w: bw, h: 26, color: 0xffdd00, alpha: (on ? 0.92 : 0.16) * footerDim });
    }
    this.alpha.push({ tex: this.white, x: w / 2, y: barY, w, h: 2, color: 0xffffff, alpha: 0.22 * footerDim });
  }

  private drawWaveCard(view: FrameView, w: number, h: number) {
    const hud = view.hud;
    if (hud.waveFlash <= 0.01) return;
    const a = Math.min(1, hud.waveFlash * 2.2);
    const isThreat = !!hud.threatKind;
    // The new-threat debut is a proper intro card; ordinary waves stay a slim
    // banner so they never cover the play area.
    const cw = Math.min(w - 24, isThreat ? 300 : 320);
    const ch = isThreat ? 168 : 62;
    // Wave intros land in the middle of the sky: the screen is clear at that
    // moment, and a centred line reads as a beat, not a HUD strip.
    const cy = h * 0.4;
    this.alpha.push({ tex: this.white, x: w / 2, y: cy, w: cw, h: ch, color: 0x020617, alpha: (isThreat ? 0.8 : 0.62) * a });
    this.alpha.push({ tex: this.white, x: w / 2, y: cy - ch / 2, w: cw, h: 1.5, color: 0x67e8f9, alpha: 0.65 * a });
    this.alpha.push({ tex: this.white, x: w / 2, y: cy + ch / 2, w: cw, h: 1.5, color: 0x67e8f9, alpha: 0.65 * a });

    if (isThreat) {
      this.label(hud.waveTitle, w / 2, cy - ch / 2 + 20, 11, 0x67e8f9, a);
      const t = this.threatTex(hud.threatKind!, view.wave <= 5);
      if (t) {
        // Fit the longest side, but never let a wide sprite (the MiG) come out
        // as a sliver: its short side gets a floor too.
        const s = Math.min(
          Math.max(96 / Math.max(t.w, t.h), 38 / Math.min(t.w, t.h)),
          260 / t.w,
        );
        this.alpha.push({ tex: t.tex, x: w / 2, y: cy - 6, w: t.w * s, h: t.h * s, alpha: a });
      }
      const nameSize = hud.waveSub.length > 22 ? 12 : 15;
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
    this.gl.deleteTexture(this.smokeAtlas);
    this.gl.deleteTexture(this.glow);
    this.gl.deleteTexture(this.ringTex);
    this.gl.deleteProgram(this.spriteProg);
    this.canvas.remove();
  }
}
