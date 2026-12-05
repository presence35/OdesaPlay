export type QualityTier = 'ultra' | 'top' | 'mid' | 'low';
export type SkyEventKind = 'starlink' | 'blackout';

export interface EnemyView {
  id: number;
  kind: string;
  x: number;
  y: number;
  angle: number;
  /** Mirror horizontally instead of rotating so side-on jets stay upright. */
  flip?: boolean;
  scale: number;
  alpha: number;
  tint: number;
}

export interface MissileView {
  x: number;
  y: number;
  vx: number;
  vy: number;
  state: 'flying' | 'exploding';
  radius: number;
  hits: number;
  alpha: number;
}

export interface ParticleView {
  x: number;
  y: number;
  life: number;
  color: number;
}

export interface BlastView {
  id: number;
  x: number;
  y: number;
  born: number;
  style: string;
  radius: number;
  seed: number;
  kind: string;
  tint: number;
  retro?: boolean;
}

export interface SpawnPulseView {
  x: number;
  y: number;
  born: number;
}

export interface TextView {
  text: string;
  x: number;
  y: number;
  life: number;
  maxLife: number;
  big?: boolean;
  bullet?: boolean;
}

export interface HudView {
  wave: number;
  score: number;
  ammo: number;
  health: number;
  mode: 'easy' | 'normal' | 'hard';
  waveKills: number;
  waveTargets: number;
  waveFlash: number;
  waveTitle: string;
  waveSub: string;
  hint: string;
  threatKind: string | null;
  lowAmmo: boolean;
  outOfAmmo: boolean;
  adminTier: number;
  tierSpeed: number;
  migBanner: boolean;
  migFlash: number;
}

export interface FrameView {
  now: number;
  dt: number;
  wave: number;
  hud: HudView;
  // `face` is the direction the rig is pointed: +1 right, -1 left. The game
  // sets it when the truck is told where to go, so the body never spins on the
  // spot while a stop settles.
  truck: { x: number; spin: number; visible: boolean; pitch?: number; face?: 1 | -1 };
  enemies: EnemyView[];
  missiles: MissileView[];
  particles: ParticleView[];
  blasts: BlastView[];
  texts: TextView[];
  aim: { x: number; y: number; active: boolean } | null;
  /** Desktop pointer: the native cursor is hidden over the canvas, so the
   *  engine draws the reticle. Touch never needs one — the finger is there. */
  mouse?: boolean;
  helper: { x: number; y: number } | null;
  /** The long-press sky card: fire, bullets and smoke are left out so the
   *  spotlight shows the object and nothing else. */
  quiet?: boolean;
  screenShake: number;
  flashRed: number;
  blackout: number;
  migFlash: number;
  /** A live air-raid alert: the flag is replaced by the Oko mark. */
  alert?: boolean;
  event: SkyEventKind | null;
  portalPos?: { x: number; y: number } | null;
  spawnPulses?: SpawnPulseView[];
  /** Ground impacts on the city line: they shake the skyline and light it. */
  groundHits?: GroundHitView[];
  banner?: boolean;
  paused?: boolean;
  /**
   * The sky's own clock, in ms. Advances with the wall clock, faster while the
   * player is looking at the sky: the galaxy turns slowly during play and
   * visibly on the pause peek, without ever jumping when the rate changes.
   */
  skyTurn?: number;
}

export interface GroundHitView {
  x: number;
  born: number;
}

export interface EngineConfig {
  iconPack: string;
  threatArt: Record<string, string>;
  lowAmmoLabel: string;
  outOfAmmoLabel: string;
  waveLabel: string;
  /** Last wave of the campaign, so the HUD can say "12 / 21". */
  maxWave: number;
  /** Names over the skyline's six landmark shapes, in the player's language. */
  skylineLabels: string[];
}
