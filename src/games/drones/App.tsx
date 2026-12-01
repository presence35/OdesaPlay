import React, { useEffect, useRef, useState } from 'react';
import { Play, Volume2, VolumeX, Music, Zap } from 'lucide-react';
import GameEndScreen from '../GameEndScreen';
import { TRANSLATIONS, Lang } from './translations';
import { motion, AnimatePresence } from 'motion/react';
import * as PIXI from 'pixi.js';
import { getAudioContext, resumeAudioContext, registerSoundPauser, unregisterSoundPauser } from '../../utils/audioContext';
import { ObjectPool } from '../../utils/objectPool';

// Shown unobtrusively on the intro so a shared build is identifiable.
const APP_VERSION = 'v1.0.3';

// Same-origin host keeps a short console trail; the iframe writes into it.
const logHost = (message: string) => {
  try { (window.parent as any).__odesaConsole?.push(message); } catch {}
};

// The real truck art (truck-bare.png is truck.png with its painted gun removed)
// plus the separate gun.png, which pivots toward the last shot. Numbers are in
// source-image pixels; GUN_BASE_ANGLE is where the artwork's barrel points.
const TRUCK_SCALE = 0.21;
const TRUCK_BOTTOM_GAP = 4;
const TRUCK_IMG_H = 265;
const WHEEL_RADIUS = 44;
const DRIVE_IN_X = -600;
const GUN_SCALE = 0.16;
const GUN_PIVOT = { x: 55, y: 265 };
const GUN_BASE_ANGLE = Math.atan2(20 - GUN_PIVOT.y, 238 - GUN_PIVOT.x);
const MUZZLE_DIST = 48;
const gunPivotAt = (w: number, h: number, offsetX = 0) => ({
  x: w / 2 - 24 + offsetX,
  y: h - TRUCK_BOTTOM_GAP - TRUCK_IMG_H * TRUCK_SCALE + 100 * TRUCK_SCALE,
});
const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

// A fine pointer means a real keyboard is likely. Touch devices get tap-only
// instructions; desktop gets space with a note that tapping works too.
const FINE_POINTER = typeof window !== 'undefined'
  && !!(window.matchMedia && window.matchMedia('(pointer: fine)').matches);
import LoadingTrident from '../../components/LoadingTrident';
import { BlastRenderer, paletteFor, styleForKind, blastMs, type Blast } from './explosions';

type GameState = 'menu' | 'playing' | 'gameover' | 'win';
interface ArcadeScore { i: string; s: number; w?: number }
type DroneKind = 'basic' | 'swooper' | 'armored' | 'weaver' | 'swarm' | 'tank' | 'cruise' | 'fpv' | 'ballistic' | 'kab' | 'aviation';

type KindStat = { shots: number; hits: number; kills: number; seen: number };
const emptyKindStats = (): Record<DroneKind, KindStat> => {
  const out = {} as Record<DroneKind, KindStat>;
  (Object.keys(DRONES) as DroneKind[]).forEach(k => {
    out[k] = { shots: 0, hits: 0, kills: 0, seen: 0 };
  });
  return out;
};

// oko's own comic-pack threat art, copied from its app. The game-invented
// families reuse the closest real type and keep their own tint and scale —
// one honest picture per silhouette, not eleven copies of the drone sprite.
type IconPack = 'russian' | 'army' | 'comic' | 'photo';
const ICON_PACKS: IconPack[] = ['russian', 'army', 'comic', 'photo'];

const THREAT_ART: Record<DroneKind, string> = {
  basic: 'shahed', swooper: 'shahed', armored: 'recon', weaver: 'fpv',
  // A recon plane is a light scout, not the three-hit heavy: give the heavy
  // slot ordnance art instead of painting a 3-hit label on a recon silhouette.
  swarm: 'shahed', tank: 'ballistic', cruise: 'cruise', fpv: 'fpv',
  ballistic: 'ballistic', kab: 'kab', aviation: 'aviation',
};
const threatArtUrl = (kind: DroneKind, pack: IconPack) =>
  `/games/drones/threats/${pack}/threat_${THREAT_ART[kind]}.webp`;

// Load the selected oko pack once; the game-invented families reuse the
// closest real type. Failures fall back to the generated drone sprite.
const loadThreatTextures = async (pack: IconPack): Promise<Partial<Record<DroneKind, PIXI.Texture>>> => {
  const families = ['shahed', 'recon', 'fpv', 'cruise', 'ballistic', 'kab', 'aviation'] as const;
  const out: Partial<Record<DroneKind, PIXI.Texture>> = {};
  await Promise.all(families.map(async family => {
    try {
      const tex = await PIXI.Assets.load<PIXI.Texture>(
        `/games/drones/threats/${pack}/threat_${family}.webp`);
      (Object.keys(THREAT_ART) as DroneKind[])
        .filter(k => THREAT_ART[k] === family)
        .forEach(k => { out[k] = tex; });
    } catch {}
  }));
  return out;
};

interface DroneSpec {
  kind: DroneKind;
  hp: number; speed: number; scale: number; tint: number; score: number; minWave: number; heavy: boolean;
}

// Speed/rate/size are per-kind. `heavy` kinds are withheld when the player is
// struggling — a drowning player must not also get handed armored/tank targets.
const DRONES: Record<DroneKind, DroneSpec> = {
  basic:   { kind: 'basic',   hp: 1, speed: 1.0,  scale: 1.0,  tint: 0xffffff, score: 1, minWave: 1, heavy: false },
  swooper: { kind: 'swooper', hp: 1, speed: 2.1,  scale: 0.75, tint: 0xfca5a5, score: 2, minWave: 1, heavy: false },
  armored: { kind: 'armored', hp: 2, speed: 0.6,  scale: 1.35, tint: 0x93c5fd, score: 2, minWave: 2, heavy: true },
  weaver:  { kind: 'weaver',  hp: 1, speed: 1.0,  scale: 1.05, tint: 0xfde68a, score: 2, minWave: 3, heavy: false },
  swarm:   { kind: 'swarm',   hp: 1, speed: 1.2,  scale: 0.85, tint: 0x86efac, score: 2, minWave: 4, heavy: true },
  tank:    { kind: 'tank',    hp: 3, speed: 0.45, scale: 1.7,  tint: 0xc4b5fd, score: 4, minWave: 6, heavy: true },
  // oko's threat families. Palettes and blast personalities follow oko; the
  // shapes stay as they are until we draw the retro art pass.
  cruise:   { kind: 'cruise',   hp: 2, speed: 2.2, scale: 1.4,  tint: 0xffba63, score: 3, minWave: 3, heavy: false },
  fpv:      { kind: 'fpv',      hp: 1, speed: 2.5, scale: 0.7,  tint: 0xffe08a, score: 3, minWave: 4, heavy: false },
  ballistic:{ kind: 'ballistic',hp: 1, speed: 3.2, scale: 1.25, tint: 0xffffff, score: 4, minWave: 5, heavy: false },
  kab:      { kind: 'kab',      hp: 2, speed: 2.0, scale: 1.25, tint: 0xfdba74, score: 4, minWave: 7, heavy: true },
  aviation: { kind: 'aviation', hp: 4, speed: 0.5, scale: 1.9,  tint: 0xbfdbfe, score: 6, minWave: 8, heavy: true },
};

// Easy gives more ammo and a slower opening tempo; hard does the opposite.
// Positive pressure means overwhelmed (slower), negative means elite (faster).
const DIFFICULTY = {
  easy: { pressure: 0.35, ammo: 1.3 },
  // Hard already speeds the wave up; 0.75 ammo on top made the late waves a
  // guaranteed loss instead of a challenge.
  hard: { pressure: -0.35, ammo: 0.85 },
} as const;

type EnergyMap = { step: number; runs: number[][] };
// 0 chill, 1 groove, 2 chorus, 3 intense. Offline analysis lives in
// public/music/energy.json, built once from the actual audio files.
const zoneAt = (data: EnergyMap, pos: number): number => {
  const frame = Math.floor(pos / data.step);
  for (const [zone, start, len] of data.runs) {
    if (frame >= start && frame < start + len) return zone;
  }
  return 1;
};

const clamp = (v: number, lo: number, hi: number) => v < lo ? lo : v > hi ? hi : v;


// pressure: -1 = elite, +1 = overwhelmed. Single knob for the whole game.
// Skill is rewarded with MORE pressure, not less. The previous sign made good
// play literally slow the game down, so the better you got the duller it felt.
const speedScale = (p: number) => 1 - p * 0.2;
const delayScale = (p: number) => 1 + p * 0.3;

// The adaptive curve above tops out at 1.35x speed for a flawless player. An
// admin tier is a manual override for people who find that ceiling dull; it
// stacks on top of the curve instead of replacing it, so tier 0 is unchanged.
const ADMIN_CODE = 'admin';
const MAX_TIER = 10;
const tierOf = (t: number) => clamp(Math.round(t), 0, MAX_TIER);
const tierSpeed = (t: number) => 1 + t * 0.25;
const tierDelay = (t: number) => 1 + t * 0.18;

// Slow heavy drones used to drift down from the top for ~30s, giving the player
// a free look. They now warp in close to the city with a short flash instead.
const WARP_MS = 300;
const WARP_KINDS = new Set<DroneKind>(['armored', 'tank']);
// Ordnance flies true: no banking wobble and no hard-mode weave.
const STRAIGHT_KINDS = new Set<DroneKind>(['cruise', 'ballistic', 'kab']);
// Recon scouts report rather than attack: a leak costs no health or ammo.
const SPOTTER_KINDS = new Set<DroneKind>(['basic', 'armored']);

// Skill is sampled over a rolling time window rather than once per wave, so an
// elite player is recognised within the first seconds instead of ~9 waves.
const SKILL_WINDOW_MS = 6000;
const SKILL_MIN_SAMPLES = 4;
const SKILL_SMOOTH_MS = 1200; // time constant; hides the adjustment from the player

interface PerfEvent { t: number; kind: 'shot' | 'kill' | 'leak'; }

const skillPressure = (events: PerfEvent[], now: number): number | null => {
  let shots = 0, kills = 0, leaks = 0;
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (now - e.t > SKILL_WINDOW_MS) break;
    if (e.kind === 'shot') shots++;
    else if (e.kind === 'kill') kills++;
    else leaks++;
  }
  // Two taps are not evidence of anything; hold the seed until the window is real.
  if (shots < SKILL_MIN_SAMPLES) return null;

  const accuracy = Math.min(1, kills / shots);
  const leakRate = Math.min(1, leaks / Math.max(4, shots * 0.6));

  // 0 = flawless, 1 = drowning. Accuracy dominates because it is the sharper
  // signal; leaks only ever push it up.
  const strain = clamp(leakRate * 0.8 + (1 - accuracy) * 0.5, 0, 1);
  return clamp(strain * 2 - 1, -1, 1);
};

// Builds the explicit ordered list of drones for a wave. Wave composition is the
// primary difficulty lever, so it must be inspectable rather than a bare counter.
const buildManifest = (wave: number, pressure: number, tier = 0): DroneSpec[] => {
  // A high-tier player is an expert by definition; never withhold heavy types.
  const struggling = pressure > 0.5 && tier < 4;
  const pool = (Object.keys(DRONES) as DroneKind[]).filter(k => {
    const d = DRONES[k];
    if (d.minWave > wave) return false;
    if (struggling && d.heavy) return false;
    return true;
  });
  if (pool.length === 0) return [DRONES.basic];

  // Weighted so newer/heavier kinds ramp in gradually, not all at once. A swarm
  // pick consumes four slots, so its weight is divided down to stop clusters
  // from crowding out every other kind (the wave would be all-swarm otherwise).
  const weight = (k: DroneKind) => {
    const d = DRONES[k];
    const wavesSince = wave - d.minWave;
    if (k === 'swarm') return Math.min(2, 0.35 + wavesSince * 0.06);
    // Cap the heavy share: past wave ~12 an uncapped slope made every pick
    // heavy and level 14 became a wall instead of a ramp.
    if (d.heavy) return Math.min(3, 1 + wavesSince * 0.32);
    return 1.2;
  };
  const totalW = pool.reduce((s, k) => s + weight(k), 0);

  // Wave 1 is a fixed ten-target lesson, independent of tier.
  const size = wave === 1 ? 10 : 10 + Math.floor(wave * 3) + tier * 3;
  const specs: DroneSpec[] = [];

  const addCluster = (kind: DroneKind) => {
    if (kind === 'swarm') {
      // A lone swarm drone does not read as a swarm; the cluster is the point.
      const n = Math.min(4, size - specs.length);
      for (let i = 0; i < n; i++) specs.push(DRONES.swarm);
    } else {
      specs.push(DRONES[kind]);
    }
  };

  // Guarantee the wave's newest unlocked type actually appears, in enough
  // numbers to be recognisable on its debut wave.
  const newest = pool.reduce((best, k) => (DRONES[k].minWave > DRONES[best].minWave ? k : best), pool[0]);
  addCluster(newest);

  while (specs.length < size) {
    let r = Math.random() * totalW;
    let pick = pool[0];
    for (const k of pool) { r -= weight(k); if (r <= 0) { pick = k; break; } }
    addCluster(pick);
  }
  return specs;
};

// Ammo is derived from the wave's actual HP, not a flat drone count. Shots
// miss — especially against fast or weaving threats — so one bullet per HP is
// not a fair budget. The buffer still tightens with depth, but never below
// ~2 shots per HP: level 18 must be hard, not mathematically unwinnable.
// Tier deliberately does NOT cut ammo: it already adds drones and speed.
const ammoForManifest = (specs: DroneSpec[], _tier = 0, wave = 1) => {
  const totalHp = specs.reduce((s, d) => s + d.hp, 0);
  const buffer = Math.max(2.1, 3.4 - ((Math.min(wave, 21) - 1) / 20) * 1.3);
  return Math.max(1, Math.round(totalHp * buffer));
};

// Ammo follows the wave's real HP budget. Wave 1 gives ten targets, not ten
// bullets — a missed shot must not end the lesson early.
const ammoForWave = (specs: DroneSpec[], tier: number, wave: number, ammoMult: number, anthem: boolean) =>
  Math.round(ammoForManifest(specs, tier, wave) * ammoMult * (anthem ? 1.21 : 1));

// A leak costs more ammo the deeper into the campaign you are.
const leakPenalty = (wave: number) => 8 + Math.round(Math.min(wave, 21) * 0.8);

const waveNewTypes = (wave: number, pressure: number, tier = 0) =>
  (Object.keys(DRONES) as DroneKind[])
    .filter(k => DRONES[k].minWave === wave && !(pressure > 0.5 && tier < 4 && DRONES[k].heavy));

interface Enemy { id: number; x: number; y: number; vx: number; vy: number; width: number; height: number; sprite: PIXI.Sprite; kind: DroneKind; hp: number; maxHp: number; phase: number; warp: number; bombed?: boolean; }
interface Missile {
  id: number; startX: number; startY: number; targetX: number; targetY: number;
  x: number; y: number; vx: number; vy: number; speed: number;
  state: 'flying' | 'exploding'; radius: number; maxRadius: number; explodeSpeed: number; hits?: number; credited?: boolean; precision?: boolean;
  damage: number;
  gfx: PIXI.Graphics;
  sprite: PIXI.Sprite;
  prevX: number; prevY: number;
  // Enemy ids this blast has already damaged. A missile's explosion lives for
  // ~0.3s (radius grows 5 -> 50), during which the collision test runs every
  // frame. Without this the same blast re-damaged the same drone each frame,
  // so a 3hp tank died to one shot and the hits counter faked a combo bonus.
  hitIds: Set<number>;
}
interface Particle { id: string; x: number; y: number; vx: number; vy: number; life: number; decay: number; color: string; }
interface FloatingText { id: string; text: string; x: number; y: number; life: number; big?: boolean; bullet?: boolean; textObj: PIXI.Text; }

let _soundEnabled = true;
let audioCtx: AudioContext | null = null;
const playSound = (type: 'shoot' | 'explosion' | 'hit', muted?: boolean, volMult = 1) => {
  if (muted || !_soundEnabled) return;
  try {
    if (!audioCtx) audioCtx = getAudioContext();
    resumeAudioContext();
    
    const osc = audioCtx.createOscillator();
    const gainNode = audioCtx.createGain();
    osc.connect(gainNode);
    gainNode.connect(audioCtx.destination);
    
    const now = audioCtx.currentTime;
    const vol = 0.15 * volMult;
    
    if (type === 'shoot') {
      osc.type = 'square';
      osc.frequency.setValueAtTime(1200, now);
      osc.frequency.exponentialRampToValueAtTime(300, now + 0.08);
      gainNode.gain.setValueAtTime(vol * 1.2, now);
      gainNode.gain.exponentialRampToValueAtTime(0.005, now + 0.08);
      osc.start(now);
      osc.stop(now + 0.08);
    } else if (type === 'explosion') {
       const oscLow = audioCtx.createOscillator();
       const gainLow = audioCtx.createGain();
       oscLow.type = 'sine';
       oscLow.frequency.setValueAtTime(30, now);
       gainLow.gain.setValueAtTime(vol * 3.6, now);
       gainLow.gain.exponentialRampToValueAtTime(0.0003, now + 1.5);
       oscLow.connect(gainLow);
       gainLow.connect(audioCtx.destination);
       oscLow.start(now);
       oscLow.stop(now + 1.5);

       osc.type = 'sawtooth';
       osc.frequency.setValueAtTime(250, now);
       osc.frequency.exponentialRampToValueAtTime(20, now + 0.5);
       gainNode.gain.setValueAtTime(vol * 3.0, now);
       gainNode.gain.exponentialRampToValueAtTime(0.002, now + 0.5);
       osc.start(now);
       osc.stop(now + 0.5);
    } else if (type === 'hit') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(400, now);
      osc.frequency.exponentialRampToValueAtTime(100, now + 0.15);
      gainNode.gain.setValueAtTime(vol * 0.8, now);
      gainNode.gain.linearRampToValueAtTime(0.01, now + 0.15);
      osc.start(now);
      osc.stop(now + 0.15);
    }
  } catch {}
};

// The truck's arrival uses the shooter's car engine sample, kept separate from
// the oscillator SFX so the host can pause it with the other <audio> sounds.
const playTruckEngine = (audio: HTMLAudioElement | null, muted?: boolean) => {
  if (!audio || muted || !_soundEnabled) return;
  try {
    audio.pause();
    audio.currentTime = 0;
    audio.volume = 0.45;
    audio.play().catch(() => {});
  } catch {}
};

// Web haptics: only Chromium Android has Vibration API hardware + support —
// Firefox dropped it in v129, WebKit never shipped it, desktops have no motor.
// Chromium needs sticky user activation, which starting a run provides.
// Patterns are long enough to actually be felt, not just technically "on".
const triggerHaptic = (type: 'shot' | 'kill' | 'combo' | 'hit' | 'leak') => {
  if (!navigator.vibrate) {
    (window as any).__lastHaptic = { type, supported: false };
    return;
  }
  const patterns: Record<typeof type, number | number[]> = {
    shot: 20, kill: [35, 25, 55], combo: [60, 40, 90], hit: 75, leak: [110, 70, 150],
  };
  try {
    const ok = navigator.vibrate(patterns[type]);
    (window as any).__lastHaptic = { type, supported: true, ok, at: Date.now() };
  } catch (e) {
    (window as any).__lastHaptic = { type, supported: true, ok: false, error: String(e) };
  }
};

export default function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [gameState, setGameState] = useState<GameState>('menu');
  const gameStateRef = useRef(gameState);
  const [finalScore, setFinalScore] = useState(0);
  const [endStats, setEndStats] = useState<{
    wave: number; kills: number; shots: number; hits: number; leaks: number;
    combo: number; accuracy: number; damage: number; seconds: number; best: number;
    byKind: Record<DroneKind, KindStat>;
  } | null>(null);
  const [initials, setInitials] = useState(() => {
    try { return (localStorage.getItem('drones_initials') || 'AAA').toUpperCase().slice(0, 3); }
    catch { return 'AAA'; }
  });
  const initialDragRef = useRef<{ index: number; lastY: number; moved: boolean } | null>(null);
  const initialTapMovedRef = useRef(false);
  const initialRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [activeInitial, setActiveInitial] = useState<number | null>(null);
  const initialsTouchedRef = useRef(false);
  const signTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cycleInitial = (index: number, dir: number) => {
    initialsTouchedRef.current = true;
    setInitials(prev => {
      const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
      const letters = prev.padEnd(3, 'A').slice(0, 3).split('');
      const at = chars.indexOf(letters[index]);
      letters[index] = chars[(at + dir + chars.length) % chars.length];
      return letters.join('');
    });
  };
  // Typing fills the boxes left to right and follows focus. Backspace clears
  // the current letter, then steps back; the wheels and swipes still work.
  const typeInitial = (index: number, key: string) => {
    const chars = initials.padEnd(3, 'A').slice(0, 3).split('');
    if (/^[a-z0-9]$/i.test(key)) {
      chars[index] = key.toUpperCase();
      setInitials(chars.join(''));
      initialsTouchedRef.current = true;
      const next = Math.min(2, index + 1);
      setActiveInitial(next);
      initialRefs.current[next]?.focus();
      return true;
    }
    if (key === 'Backspace' || key === 'Delete') {
      if (key === 'Delete' || chars[index] !== 'A') chars[index] = 'A';
      else if (index > 0) {
        chars[index - 1] = 'A';
        setActiveInitial(index - 1);
        initialRefs.current[index - 1]?.focus();
      }
      setInitials(chars.join(''));
      initialsTouchedRef.current = true;
      return true;
    }
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      const next = clamp(index + (key === 'ArrowLeft' ? -1 : 1), 0, 2);
      setActiveInitial(next);
      initialRefs.current[next]?.focus();
      return true;
    }
    return false;
  };
  const [highscores, setHighscores] = useState<ArcadeScore[]>(() => {
    try { return JSON.parse(localStorage.getItem('drones_highscores') || '[]') as ArcadeScore[]; }
    catch { return []; }
  });
  const [bestByLevel, setBestByLevel] = useState<Record<number, number>>(() => {
    try { return JSON.parse(localStorage.getItem('drones_best_by_level') || '{}') as Record<number, number>; }
    catch { return {}; }
  });

  const captureEndStats = () => {
    const g = game.current;
    // Record the wave best here, not in signScore — most players never sign.
    let stored: Record<number, number> = {};
    try { stored = JSON.parse(localStorage.getItem('drones_best_by_level') || '{}') || {}; } catch {}
    const previous = stored[g.wave] || 0;
    const best = Math.max(previous, g.score);
    if (g.score > previous) {
      stored[g.wave] = g.score;
      try { localStorage.setItem('drones_best_by_level', JSON.stringify(stored)); } catch {}
      setBestByLevel(stored);
    }
    setEndStats({
      wave: g.wave, kills: g.kills, shots: g.shots, hits: g.hits, leaks: g.leaks,
      combo: g.maxCombo, accuracy: g.shots ? g.hits / g.shots : 0,
      damage: g.damageTaken, seconds: Math.round((gameNow() - g.startedAt) / 1000),
      best, byKind: { ...g.byKind },
    });
  };

  const signScore = () => {
    const name = (initials || 'AAA').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3).padEnd(3, 'A');
    const wave = game.current.wave;
    try {
      localStorage.setItem('drones_initials', name);
      const next = [...highscores, { i: name, s: finalScore, w: wave } as ArcadeScore].sort((a, b) => b.s - a.s).slice(0, 5);
      setHighscores(next);
      localStorage.setItem('drones_highscores', JSON.stringify(next));
    } catch {}
    try {
      window.parent.postMessage({ type: 'ODESAPLAY_INITIALS', initials: name, score: finalScore, wave }, window.location.origin);
    } catch {}
  };

  // No OK button and no locked state: the score just saves itself once the
  // letters settle, and the stepper stays editable.
  useEffect(() => {
    if (!initialsTouchedRef.current || (gameState !== 'gameover' && gameState !== 'win')) return;
    if (signTimerRef.current) clearTimeout(signTimerRef.current);
    signTimerRef.current = setTimeout(signScore, 400);
    return () => { if (signTimerRef.current) clearTimeout(signTimerRef.current); };
  }, [initials, gameState]);

  const [isMuted, setIsMuted] = useState(false);
  const [sfxOn, setSfxOn] = useState(true);
  const [musicOn, setMusicOn] = useState(true);
  const [iconsFlying, setIconsFlying] = useState(false);
  // Timestamp of the last music-synced combo. The wave rail glows briefly —
  // a debug sign that the anthem is genuinely driving the sky, no HUD chip.
  const syncFlashAtRef = useRef(0);
  const [splashItems, setSplashItems] = useState<any[]>([]);
  useEffect(() => { gameStateRef.current = gameState; }, [gameState]);

  const [lang, setLang] = useState<Lang>('uk');
  const [isReady, setIsReady] = useState(false);
  const [difficulty, setDifficulty] = useState<'easy'|'hard'>('easy');
  const [iconPack, setIconPack] = useState<IconPack>(() => {
    try {
      const saved = localStorage.getItem('drones_icon_pack') as IconPack | null;
      return saved && ICON_PACKS.includes(saved) ? saved : 'russian';
    } catch { return 'russian'; }
  });
  const [disruption, setDisruption] = useState<'starlink' | 'blackout' | null>(null);
  const disruptionRef = useRef<'starlink' | 'blackout' | null>(null);
  const [disruptSeconds, setDisruptSeconds] = useState(0);
  const disruptSecondsRef = useRef(0);
  const setDisruptionKind = (kind: 'starlink' | 'blackout' | null) => {
    if (disruptionRef.current === kind) return;
    disruptionRef.current = kind;
    setDisruption(kind);
    const secs = kind ? 10 : 0;
    disruptSecondsRef.current = secs;
    setDisruptSeconds(secs);
  };
  const [paused, setPaused] = useState(false);
  const [pauseFading, setPauseFading] = useState(false);
  const [fullscreenToast, setFullscreenToast] = useState(false);
  const fullscreenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pausedRef = useRef(false);
  const resumeAtRef = useRef(0);
  const resumeFallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The truck reuses the shooter's car engine sample when it drives in.
  const truckEngineRef = useRef<HTMLAudioElement | null>(null);

  // Game time advances only while the game is actually running. Every in-game
  // deadline (spawns, disruptions, wave cards, assists, blasts) uses this clock,
  // so a pause freezes the countdown instead of letting it expire off-screen.
  const gameClockRef = useRef(0);
  const clockAnchorRef = useRef(0);
  const gameNow = () => gameClockRef.current;
  // The player-controlled gun tracks the last aim point.
  const gunSpriteRef = useRef<PIXI.Sprite | null>(null);
  const aimPointRef = useRef<{ x: number; y: number } | null>(null);

  // Music lives in the host page, so pause/resume travel as messages.
  const notifyMusicPaused = (paused: boolean) => {
    try {
      window.parent.postMessage({
        type: paused ? 'ODESAPLAY_PAUSE_MUSIC' : 'ODESAPLAY_RESUME_MUSIC',
      }, window.location.origin);
    } catch {}
  };

  const pauseGame = () => {
    if (gameStateRef.current !== 'playing') return;
    if (resumeFallbackRef.current) clearTimeout(resumeFallbackRef.current);
    resumeFallbackRef.current = null;
    resumeAtRef.current = 0;
    setPauseFading(false);
    pausedRef.current = true;
    setPaused(true);
    notifyMusicPaused(true);
  };

  // Resuming always takes a deliberate tap, space press or host resume call.
  const beginResume = () => {
    resumeAtRef.current = performance.now() + 420;
    // The ticker normally clears this, but a frozen GPU loop must not trap the
    // player in a paused state where the pause button never comes back.
    if (resumeFallbackRef.current) clearTimeout(resumeFallbackRef.current);
    resumeFallbackRef.current = setTimeout(() => {
      if (!pausedRef.current) return;
      pausedRef.current = false;
      resumeAtRef.current = 0;
      setPaused(false);
      setPauseFading(false);
      logHost('resume fallback: ticker did not clear pause');
    }, 650);
    setPauseFading(true);
    notifyMusicPaused(false);
    // Resuming can happen after the browser dropped fullscreen (tab switch,
    // address bar, orientation change). Recheck now instead of trusting the
    // state from when the game was paused.
    showFullscreenToast();
  };
  const resumeGame = () => {
    if (!pausedRef.current) return;
    beginResume();
  };
  // Touch devices have no Space key, so the overlay is always tappable.
  const resumeByTap = () => resumeGame();

  // Quitting shows the end card so the run can be reviewed. This puts the same
  // run back where it was — no reset, no new game, no lost score.
  const returnToGame = () => {
    const g = game.current;
    if (g.health <= 0) return;
    g.gameOverReported = false;
    pausedRef.current = false;
    resumeAtRef.current = 0;
    setPaused(false);
    setPauseFading(false);
    gameStateRef.current = 'playing';
    setGameState('playing');
    notifyMusicPaused(false);
    if (window.parent) window.parent.postMessage({ type: 'ODESAPLAY_GAME_STARTED' }, window.location.origin);
  };

  const [recovering, setRecovering] = useState(false);
  const recoveringRef = useRef(false);
  const [pixiVersion, setPixiVersion] = useState(0);
  // A GPU/texture crash is recoverable: rebuild the whole Pixi app and its
  // textures instead of leaving a blank canvas behind.
  useEffect(() => {
    const onCrash = () => {
      if (gameStateRef.current !== 'playing' || recoveringRef.current) return;
      logHost('GPU crash — rebuilding renderer');
      recoveringRef.current = true;
      // Drop any in-progress screen shake so the rebuilt scene does not wobble
      // behind the overlay (a MiG blast can leave shake at 40).
      game.current.screenShake = 0;
      setRecovering(true);
      setPixiVersion(v => v + 1);
    };
    window.addEventListener('odesa:gpu-crash', onCrash);
    return () => window.removeEventListener('odesa:gpu-crash', onCrash);
  }, []);
  // Watchdog: recovery must never leave the "Restoring…" overlay stuck. If a
  // rebuild stalls (e.g. the browser refuses a new WebGL context), clear it
  // after a few seconds so the player is never trapped on a dead canvas.
  useEffect(() => {
    if (!recovering) return;
    const id = setTimeout(() => {
      recoveringRef.current = false;
      setRecovering(false);
      logHost('recovery watchdog — clearing overlay');
    }, 5000);
    return () => clearTimeout(id);
  }, [recovering]);
  const [challenge, setChallenge] = useState<{ score: number; wave: number; by: string } | null>(null);
  const [adminUnlocked, setAdminUnlocked] = useState(false);
  const adminUnlockedRef = useRef(false);
  const [tier, setTier] = useState(0);
  const tierRef = useRef(0);
  const [maxLevel, setMaxLevel] = useState(1);
  const [anthem, setAnthem] = useState(false);
  const anthemRef = useRef(false);
  const energyRef = useRef<Record<string, EnergyMap> | null>(null);
  const [selectedLevel, setSelectedLevel] = useState(1);
  const railRef = useRef<HTMLDivElement>(null);
  const railDragRef = useRef(false);
  const packRowRef = useRef<HTMLDivElement>(null);
  const difficultyRowRef = useRef<HTMLDivElement>(null);
  // Advanced-mouse state. All of it is additive: with no tilt, no side buttons
  // and a normal polling rate, controls are exactly the old left-click-only.
  const pointerRef = useRef({ x: 0, y: 0, active: false });
  const aimOffsetRef = useRef({ x: 0, y: 0 });
  const pollRef = useRef({ last: 0, ms: 0 });

  useEffect(() => { adminUnlockedRef.current = adminUnlocked; }, [adminUnlocked]);
  useEffect(() => { anthemRef.current = anthem; }, [anthem]);

  // One-time energy map produced offline from the actual music files.
  useEffect(() => {
    fetch('/music/energy.json').then(r => r.ok ? r.json() : null)
      .then(d => { if (d && typeof d === 'object') energyRef.current = d; })
      .catch(() => {});
  }, []);

  // The game lives in an iframe. Firefox/Chrome put the fullscreen element on
  // the parent document, so checking only our own document offers a pointless
  // "tap for fullscreen" while the player is already fullscreen.
  const isFullscreen = () => {
    try {
      const check = (d: Document | null | undefined) => {
        const doc = d as (Document & {
          fullscreenElement?: Element; webkitFullscreenElement?: Element; mozFullScreenElement?: Element;
        }) | null | undefined;
        return !!(doc?.fullscreenElement || doc?.webkitFullscreenElement || doc?.mozFullScreenElement);
      };
      const api = check(document) || (window.parent !== window && check(window.parent.document));
      // F11 / kiosk / standalone PWA fullscreen sets no fullscreenElement, so
      // a viewport that already fills the display means "already fullscreen".
      const vw = window.innerWidth, vh = window.innerHeight;
      const sw = window.screen.width, sh = window.screen.height;
      const fills = Math.abs(vw - sw) <= 4 && Math.abs(vh - sh) <= 4;
      (window as any).__fullscreenCheck = { api, fills, vw, vh, sw, sh };
      return api || fills;
    } catch { return false; }
  };

  // Shared by tab returns and unpause: one check, one toast, one timer.
  const showFullscreenToast = () => {
    if (isFullscreen()) return;
    setFullscreenToast(true);
    if (fullscreenTimerRef.current) clearTimeout(fullscreenTimerRef.current);
    fullscreenTimerRef.current = setTimeout(() => setFullscreenToast(false), 2200);
  };

  // Mobile browsers shrink the viewport when the address bar reappears. Offer
  // a one-tap way back to fullscreen when the player returns.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      showFullscreenToast();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      if (fullscreenTimerRef.current) clearTimeout(fullscreenTimerRef.current);
    };
  }, []);

  useEffect(() => {
    try {
      if (localStorage.getItem('drones_admin') === '1') {
        setAdminUnlocked(true);
        adminUnlockedRef.current = true;
      }
      const saved = tierOf(parseInt(localStorage.getItem('drones_tier') || '0', 10) || 0);
      tierRef.current = saved;
      setTier(saved);
      const reached = clamp(parseInt(localStorage.getItem('drones_max_wave') || '1', 10) || 1, 1, 21);
      setMaxLevel(reached);
      // Start two levels back from the best run — a nudge to replay, not restart.
      setSelectedLevel(clamp(reached - 2, 1, 21));
      // A shared challenge link carries the sender's score, wave and initials.
      const q = new URLSearchParams(window.location.search);
      const by = (q.get('r') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3);
      if (by) localStorage.setItem('drones_referrer', by);
      const w = clamp(parseInt(q.get('w') || '', 10) || 0, 1, 21);
      const beat = parseInt(q.get('beat') || '', 10) || 0;
      if (w) { setMaxLevel(21); setSelectedLevel(w); }
      if (beat > 0) setChallenge({ score: beat, wave: w || 21, by: by || 'AAA' });
    } catch {}
  }, []);

  // Shared by the keyboard shortcut and the on-screen buttons. Kept ref-based
  // so the game loop always reads the latest tier without re-subscribing.
  const bumpTier = (delta: number) => {
    setTier(prev => {
      const next = tierOf(prev + delta);
      tierRef.current = next;
      try { localStorage.setItem('drones_tier', String(next)); } catch {}
      return next;
    });
  };

  // Type `admin` anywhere to unlock the dial; + / - (or arrows) then steer it.
  useEffect(() => {
    let buffer = '';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return; // held Space must not flicker pause/unpause
      if (e.key === 'Escape') {
        // Inside the iframe the parent cannot see this key. Let the host route
        // it: close a modal, undo fullscreen, then offer the quit screen.
        e.preventDefault();
        window.parent.postMessage({ type: 'ODESAPLAY_BACK' }, window.location.origin);
        return;
      }
      if (e.code === 'Space' || e.key === ' ') {
        if (gameStateRef.current === 'playing') {
          e.preventDefault();
          if (pausedRef.current) resumeGame(); else pauseGame();
        }
        return;
      }
      if (e.key.length === 1 && /[a-z]/i.test(e.key)) {
        buffer = (buffer + e.key.toLowerCase()).slice(-ADMIN_CODE.length);
        if (buffer === ADMIN_CODE) {
          buffer = '';
          setAdminUnlocked(true);
          adminUnlockedRef.current = true;
          try { localStorage.setItem('drones_admin', '1'); } catch {}
          return;
        }
      }
      if (!adminUnlockedRef.current) return;
      if (e.key === '+' || e.key === '=' || e.key === 'ArrowUp') {
        e.preventDefault();
        bumpTier(1);
      } else if (e.key === '-' || e.key === '_' || e.key === 'ArrowDown') {
        e.preventDefault();
        bumpTier(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const audio = new Audio('/games/shooter/car_engine.mp3');
    audio.preload = 'auto';
    audio.volume = 0.45;
    truckEngineRef.current = audio;
    const pauser = {
      pause: () => audio.pause(),
      resume: () => { if (!audio.paused && audio.currentTime > 0) audio.play().catch(() => {}); },
    };
    registerSoundPauser(pauser);
    return () => {
      unregisterSoundPauser(pauser);
      audio.pause();
      audio.src = '';
      truckEngineRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (window.Odesa?.getConfig) {
      const config = window.Odesa.getConfig();
      if (config) {
        setLang(config.lang === 'uk' ? 'uk' : 'en');
        setIsMuted(!(config.sound !== false && config.sfxEnabled !== false));
        setSfxOn(config.sfxEnabled !== false);
        setMusicOn(config.musicEnabled !== false);
        setAnthem(config.anthem === true);
        if (config.splashItems) setSplashItems(config.splashItems);
      }
    }
    setIsReady(true);
  }, []);

  useEffect(() => {
    if (window.Odesa) {
      if (window.Odesa.onConfig) {
        window.Odesa.onConfig((config: any) => {
          setLang(config.lang === 'uk' ? 'uk' : 'en');
          setIsMuted(!(config.sound !== false && config.sfxEnabled !== false));
          if (typeof config.sfxEnabled === 'boolean') _soundEnabled = config.sfxEnabled;
          setSfxOn(config.sfxEnabled !== false);
          setMusicOn(config.musicEnabled !== false);
          setAnthem(config.anthem === true);
          if (config.splashItems) setSplashItems(config.splashItems);
        });
      }
      const stopHandler = () => {
        const finalScore = game.current.score;
        notifyMusicPaused(false);
        setFinalScore(finalScore);
        captureEndStats();
        setGameState('gameover');
        if (window.Odesa?.gameOver) window.Odesa.gameOver(finalScore, game.current.wave);
        else if (window.Odesa?.saveScore) window.Odesa.saveScore(finalScore);
      };
      if (window.Odesa.onStop) {
        window.Odesa.onStop(stopHandler);
      }
      if (window.Odesa.ready) window.Odesa.ready();
      if (window.Odesa.onPause) window.Odesa.onPause(pauseGame);
      if (window.Odesa.onResume) window.Odesa.onResume(resumeGame);
      return () => {
        if ((window.Odesa as any)?._removeStopListener) {
          (window.Odesa as any)._removeStopListener(stopHandler);
        }
      };
    }
  }, []);

      const game = useRef({
    score: 0, health: 100, ammo: 40, wave: 1, manifest: [] as DroneSpec[], manifestIndex: 0,
    enemies: [] as Enemy[], missiles: [] as Missile[], particles: [] as Particle[],
    lastTime: 0, nextSpawn: 0, anthemFxAt: 0, missileCount: 0, enemyCount: 0,
    shots: 0, hits: 0, kills: 0, leaks: 0, maxCombo: 0, damageTaken: 0, startedAt: 0,
    pressure: 0, perf: [] as PerfEvent[], pressureSeed: 0,
    surgeEase: 0, boostEase: 1, zoneEase: 1,
    helperCircle: null as { x: number; y: number } | null,
    tutorialStreak: 0, assistTargetId: null as number | null,
    assistMissileId: null as number | null, assistPoint: null as { x: number; y: number } | null,
    assistUntil: 0,
    byKind: emptyKindStats(),
    screenShake: 0, muted: false, currentLang: 'uk' as Lang, mode: 'easy' as 'easy' | 'hard',
    flashRed: 0, waveFlashTimer: 2000, waveFlashStart: 0, threatKind: null as DroneKind | null, lowAmmoTimer: 0,
    disruptKind: null as 'starlink' | 'blackout' | null, disruptUntil: 0,
    nextDisruptAt: 0, disruptCount: 0, blackoutEase: 0,
    disruptWave: 0, lastScheduledWave: 0,
    seenDisrupt: { blackout: false, starlink: false },
    pendingDisruptKind: null as 'starlink' | 'blackout' | null, pendingDisruptAt: 0,
    floatingTexts: [] as FloatingText[], blasts: [] as Blast[],
    stars: Array.from({ length: 60 }, () => ({
      x: Math.random(), y: Math.random(), size: Math.random() * 1.5 + 0.5, alpha: Math.random() * 0.8 + 0.2
    })),
    truckX: 0, truckSpin: 0, waveKills: 0, waveTargets: 1,
    slowMoRemaining: 0, migFlash: 0, bombDropDone: false,
    gameOverReported: false
  });

  const t = TRANSLATIONS[lang];

  useEffect(() => {
    game.current.muted = isMuted;
    game.current.currentLang = lang;
  }, [isMuted, lang]);

  // Wave rail behaves like a slider: tap, drag or arrow-key it. The handle and
  // the "drag to choose" cue make the affordance explicit instead of implied.
  const levelFromX = (clientX: number) => {
    const el = railRef.current;
    if (!el) return selectedLevel;
    const r = el.getBoundingClientRect();
    const t = clamp((clientX - r.left) / Math.max(1, r.width), 0, 1);
    return clamp(Math.floor(t * 21) + 1, 1, maxLevel);
  };
  const onRailDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    railDragRef.current = true;
    setSelectedLevel(levelFromX(e.clientX));
  };
  const onRailMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (railDragRef.current) setSelectedLevel(levelFromX(e.clientX));
  };
  const onRailUp = (e: React.PointerEvent<HTMLDivElement>) => {
    railDragRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const onRailKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    let next = selectedLevel;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = selectedLevel - 1;
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = selectedLevel + 1;
    else if (e.key === 'Home') next = 1;
    else if (e.key === 'End') next = maxLevel;
    else return;
    e.preventDefault();
    setSelectedLevel(clamp(next, 1, maxLevel));
  };

  // Mouse wheel on the intro works like the old arcade dials: over the wave
  // rail it steps waves, over the art pack it cycles packs, over EASY/HARD it
  // toggles. Native listener so preventDefault actually stops page scroll.
  useEffect(() => {
    const bind = (el: HTMLDivElement | null, onChange: (dir: number) => void) => {
      if (!el) return () => {};
      const onWheel = (e: WheelEvent) => {
        if (gameStateRef.current !== 'menu') return;
        e.preventDefault();
        onChange(e.deltaY > 0 ? -1 : 1);
      };
      el.addEventListener('wheel', onWheel, { passive: false });
      return () => el.removeEventListener('wheel', onWheel);
    };
    const unbind = [
      bind(railRef.current, dir => setSelectedLevel(prev => clamp(prev + dir, 1, maxLevel))),
      bind(packRowRef.current, dir => setIconPack(prev => {
        const next = ICON_PACKS[(ICON_PACKS.indexOf(prev) + dir + ICON_PACKS.length) % ICON_PACKS.length];
        try { localStorage.setItem('drones_icon_pack', next); } catch {}
        return next;
      })),
      bind(difficultyRowRef.current, () => setDifficulty(prev => prev === 'easy' ? 'hard' : 'easy')),
    ];
    return () => unbind.forEach(fn => fn());
  }, [maxLevel]);

  // The start screen shows the same oko art that flies in play, not stand-in
  // glyphs — every row's picture now matches its threat type.
  const threatPic = (kind: DroneKind, unlocked: boolean) => (
    <img src={threatArtUrl(kind, iconPack)} alt="" className="h-4 w-4 shrink-0 object-contain"
      style={{ opacity: unlocked ? 0.9 : 0.25 }} />
  );

  const startGame = () => {
    if (resumeFallbackRef.current) clearTimeout(resumeFallbackRef.current);
    resumeFallbackRef.current = null;
    initialsTouchedRef.current = false;
    setActiveInitial(null);
    if (signTimerRef.current) clearTimeout(signTimerRef.current);
    signTimerRef.current = null;
    // A replay often happens after the browser dropped fullscreen. Ask the host
    // to re-enter it (user activation still belongs to this tap), and try here
    // as a fallback for standalone/iframe-first launches.
    if (!isFullscreen()) {
      try {
        window.parent.postMessage({ type: 'ODESAPLAY_REQUEST_FULLSCREEN' }, window.location.origin);
        const enter = document.documentElement.requestFullscreen?.();
        Promise.resolve(enter)
          .then(() => logHost('iframe fullscreen granted'))
          .catch(err => logHost(`iframe fullscreen denied: ${String(err)}`));
      } catch {}
    }
    notifyMusicPaused(false); // never inherit a paused track from a previous run
    // Briefly show the sound icons in place at the top right, then fade them.
    setIconsFlying(true);
    setTimeout(() => setIconsFlying(false), 1700);
    gameClockRef.current = 0;
    aimPointRef.current = null;
    const now = gameNow();
    const startWave = clamp(selectedLevel, 1, 21);
    const startScore = 0;

    const preset = DIFFICULTY[difficulty];
    const initialPressure = startWave === 1 ? preset.pressure : 0;
    const manifest = buildManifest(startWave, initialPressure, tierRef.current);

    game.current = {
      ...game.current, mode: difficulty, score: startScore, health: 100,
      ammo: ammoForWave(manifest, tierRef.current, startWave, preset.ammo, anthemRef.current), wave: startWave,
      manifest, manifestIndex: 0, enemies: [], missiles: [], particles: [],
      lastTime: now, nextSpawn: now + 2200, anthemFxAt: now,
      shots: 0, hits: 0, kills: 0, leaks: 0, maxCombo: 0, damageTaken: 0, startedAt: now,
      missileCount: 0, enemyCount: 0, screenShake: 0, flashRed: 0, waveFlashTimer: 2000, waveFlashStart: now, threatKind: null, lowAmmoTimer: 0, floatingTexts: [], blasts: [],
      pressure: initialPressure, perf: [], pressureSeed: initialPressure,
      surgeEase: 0, boostEase: 1, zoneEase: 1,
      helperCircle: null, tutorialStreak: 0, assistTargetId: null,
      assistMissileId: null, assistPoint: null, assistUntil: 0,
      byKind: emptyKindStats(),
      disruptKind: null, disruptUntil: 0, nextDisruptAt: now + 24000,
      disruptCount: 0, blackoutEase: 0,
      disruptWave: 0, lastScheduledWave: 0,
      seenDisrupt: { blackout: false, starlink: false },
      pendingDisruptKind: null, pendingDisruptAt: 0,
      truckX: DRIVE_IN_X, truckSpin: 0,
      waveKills: 0, waveTargets: manifest.length,
      slowMoRemaining: 0, migFlash: 0, bombDropDone: false,
      gameOverReported: false,
    };
    playTruckEngine(truckEngineRef.current, game.current.muted);
    setDisruptionKind(null);
    setGameState('playing');
    if (window.parent) window.parent.postMessage({ type: 'ODESAPLAY_GAME_STARTED' }, window.location.origin);
  };

  // Pixi state
  const pixiAppRef = useRef<PIXI.Application | null>(null);
  
  // Drone texture cache plus one silhouette per other threat family.
  const droneTextureRef = useRef<PIXI.Texture | null>(null);
  const threatTexturesRef = useRef<Partial<Record<DroneKind, PIXI.Texture>>>({});
  const truckTextureRef = useRef<PIXI.Texture | null>(null);
  const gunTextureRef = useRef<PIXI.Texture | null>(null);

  // Switching packs swaps the picture on every new threat; existing drones
  // finish their flight with the art they spawned with.
  useEffect(() => {
    let cancelled = false;
    loadThreatTextures(iconPack).then(tex => {
      if (!cancelled) threatTexturesRef.current = tex;
    });
    return () => { cancelled = true; };
  }, [iconPack]);

  const textureForKind = (kind: DroneKind) =>
    threatTexturesRef.current[kind] || droneTextureRef.current || PIXI.Texture.EMPTY;

  // oko's art is ~400 px; the old generated sprite was ~48 px. Normalise by
  // the longest side so a jet is not eight times the size of a shahed.
  const artScale = (kind: DroneKind, scale: number) => {
    const tex = textureForKind(kind);
    // Cap the big families and shrink the base box: detailed art reads larger
    // than the flat 48 px sprite it replaced.
    return Math.min(scale, 1.5) * 40 / Math.max(1, tex.width, tex.height);
  };

  // Object pools
  const enemyPoolRef = useRef<ObjectPool<PIXI.Sprite> | null>(null);
  const missilePoolRef = useRef<ObjectPool<PIXI.Graphics> | null>(null);
  const missileSpritePoolRef = useRef<ObjectPool<PIXI.Sprite> | null>(null);
  const textPoolRef = useRef<ObjectPool<PIXI.Text> | null>(null);

  useEffect(() => {
    if (gameState !== 'playing') return;
    const parent = containerRef.current;
    if (!parent) return;

    let app = new PIXI.Application();
    let isDestroyed = false;
    let blastRenderer: BlastRenderer | null = null;
    let crashReported = false;
    let removeContextLost: (() => void) | null = null;
    let removeContextMenu: (() => void) | null = null;
    let removeMouseExtras: (() => void) | null = null;

    (async () => {
      let initErr: any;
      try {
        await app.init({
          resizeTo: parent,
          autoDensity: true,
          resolution: Math.min(window.devicePixelRatio || 1, 2),
          antialias: false,
          backgroundAlpha: 1,
          backgroundColor: 0x0f172a,
          preference: 'webgl',
        });
      } catch (e) {
        initErr = e;
      }
      if (!initErr) {
        if (isDestroyed) { app.destroy(true, { children: true }); return; }
      } else {
        app = new PIXI.Application();
        await app.init({
          resizeTo: parent,
          preference: 'canvas',
          backgroundAlpha: 1,
          backgroundColor: 0x0f172a,
        });
        if (isDestroyed) { app.destroy(true, { children: true }); return; }
      }
      parent.appendChild(app.canvas);
      pixiAppRef.current = app;

      const layers = {
        bg: new PIXI.Container(),
        stars: new PIXI.Container(),
        entity: new PIXI.Container(),
        particles: new PIXI.Container(),
        overlay: new PIXI.Container(),
        ui: new PIXI.Container()
      };
      app.stage.addChild(layers.bg, layers.stars, layers.entity, layers.particles, layers.overlay, layers.ui);

      // Pre-generate Drone texture
      const droneGfx = new PIXI.Graphics();
      const hw = 30 * 0.8;
      const hh = 30 * 0.8;
      droneGfx.rect(-hw * 0.15, -hh - 4, hw * 0.3, 4).fill({ color: 0x4b5563 });
      droneGfx.ellipse(0, -hh - 3, hw * 0.6, 1.5).fill({ color: 0x9ca3af }).stroke({ color: 0x374151, width: 0.5 });
      // Wings
      // White left wing, blue body, red right wing: white-blue-red, not the
      // red-white-blue tricolor that reads as France.
      droneGfx.moveTo(0, hh).lineTo(-hw, -hh + 5).lineTo(0, -hh).closePath().fill({ color: 0xffffff }).stroke({ color: 0x111827, width: 1 });
      droneGfx.moveTo(0, hh).lineTo(hw, -hh + 5).lineTo(0, -hh).closePath().fill({ color: 0xd52b1e }).stroke({ color: 0x111827, width: 1 });
      // Body
      droneGfx.ellipse(0, -hh * 0.1, hw * 0.25, hh * 0.9).fill({ color: 0x0039a6 }).stroke({ color: 0x111827, width: 1 });
      // Front
      droneGfx.ellipse(0, hh - 4, hw * 0.15, hh * 0.3).fill({ color: 0x002a7a });
      
      droneTextureRef.current = app.renderer.generateTexture(droneGfx);
      if (!droneTextureRef.current) droneTextureRef.current = PIXI.Texture.EMPTY;

      const w = app.screen.width;
      const h = app.screen.height;

      // Pre-render static background (stars + ground) to texture — eliminates 62 redraw calls/frame
      const bgGfx = new PIXI.Graphics();
      for (const star of game.current.stars) {
        bgGfx.circle(star.x * w, star.y * h, star.size).fill({ color: 0xffffff, alpha: star.alpha });
      }
      const bgContainer = new PIXI.Container();
      bgContainer.addChild(bgGfx);
      const bgTexture = PIXI.RenderTexture.create({ width: w, height: h });
      app.renderer.render({ container: bgContainer, target: bgTexture });
      layers.bg.addChild(new PIXI.Sprite(bgTexture));

      // The city ground must follow the *current* viewport height. Baking it
      // into the star texture stranded a yellow band mid-screen when the
      // browser entered fullscreen and the canvas grew taller.
      const groundGfx = new PIXI.Graphics();
      let groundW = 0, groundH = 0;
      // Below the star sprite and the health strip; the strip must stay on top.
      layers.bg.addChildAt(groundGfx, 0);

      // Real truck art. truck-bare.png is the provided truck.png with its
      // painted gun removed, so the separate gun.png can aim without leaving
      // a duplicate barrel behind when it swings.
      const wheelTextures: PIXI.Texture[] = [];
      try {
        truckTextureRef.current = await PIXI.Assets.load<PIXI.Texture>('/games/drones/truck-body.png');
        wheelTextures[0] = await PIXI.Assets.load<PIXI.Texture>('/games/drones/truck-wheel-l.png');
        wheelTextures[1] = await PIXI.Assets.load<PIXI.Texture>('/games/drones/truck-wheel-r.png');
        gunTextureRef.current = await PIXI.Assets.load<PIXI.Texture>('/games/drones/gun.png');
      } catch {}
      const truckSprite = new PIXI.Sprite(truckTextureRef.current || PIXI.Texture.EMPTY);
      truckSprite.scale.set(TRUCK_SCALE);
      truckSprite.visible = false; // no frame at (0,0) before first layout
      layers.bg.addChild(truckSprite);
      // Each wheel is cut from its own spot in the source art, so it lands
      // exactly back in its own wheel well before any rotation is applied.
      const wheelCenters = [{ x: 129, y: 217 }, { x: 450, y: 214 }];
      const wheelSprites = wheelCenters.map((_, i) => {
        const s = new PIXI.Sprite(wheelTextures[i] || PIXI.Texture.EMPTY);
        s.anchor.set(0.5); s.scale.set(TRUCK_SCALE);
        s.visible = false;
        layers.bg.addChild(s);
        return s;
      });
      const gunSprite = new PIXI.Sprite(gunTextureRef.current || PIXI.Texture.EMPTY);
      gunSprite.anchor.set(GUN_PIVOT.x / 254, GUN_PIVOT.y / 287);
      gunSprite.scale.set(GUN_SCALE);
      gunSprite.visible = false;
      gunSpriteRef.current = gunSprite;
      layers.bg.addChild(gunSprite);

      // Overlays
      // Fixed CRT scanlines — the one retro touch, drawn once, zero per-frame cost.
      const scanGfx = new PIXI.Graphics();
      for (let y = 0; y < h; y += 3) scanGfx.rect(0, y, w, 1).fill({ color: 0x000000, alpha: 0.09 });
      layers.overlay.addChildAt(scanGfx, 0);

      const flashRedGfx = new PIXI.Graphics();
      layers.overlay.addChild(flashRedGfx);
      // Blackout sits above the scene but below the HUD: a small lit window
      // around the gun, everything else goes dark for the duration.
      const blackoutGfx = new PIXI.Graphics();
      layers.overlay.addChild(blackoutGfx);
      const migFlashGfx = new PIXI.Graphics();
      layers.overlay.addChild(migFlashGfx);
      // Particles get one Graphics; the blast renderer owns its own Graphics
      // plus a small sprite pool for the baked glow and smoke puffs.
      const particleGfx = new PIXI.Graphics();
      layers.particles.addChild(particleGfx);
      blastRenderer = new BlastRenderer(
        layers.particles,
        droneTextureRef.current || PIXI.Texture.EMPTY,
        textureForKind,
      );
      if (isDestroyed) { blastRenderer.destroy(); blastRenderer = null; return; }

      // UI
      const uiScore = new PIXI.Text({ text: '', style: { fill: 0xffffff, fontFamily: 'monospace', fontSize: 24, fontWeight: '700', letterSpacing: 1 }});
      const levelBar = new PIXI.Graphics();
      const ruFlag = new PIXI.Graphics();
      const uiAmmo = new PIXI.Text({ text: '', style: { fill: 0xffdd00, fontFamily: 'monospace', fontSize: 24, fontWeight: '700', letterSpacing: 1 }});
      // oko's real bullet sprite replaces the 🚀 glyph in the ammo counter.
      let bulletTex: PIXI.Texture | null = null;
      try { bulletTex = await PIXI.Assets.load<PIXI.Texture>('/games/drones/bullet.png'); } catch {}
      const bulletIcon = new PIXI.Sprite(bulletTex || PIXI.Texture.EMPTY);
      bulletIcon.anchor.set(0, 0.5);
      if (bulletTex) {
        bulletIcon.height = 30;
        bulletIcon.width = 30 * (bulletTex.width / Math.max(1, bulletTex.height));
      }
      // Damage callouts carry the same bullet sprite instead of an emoji.
      const damageBullet = new PIXI.Sprite(bulletTex || PIXI.Texture.EMPTY);
      damageBullet.anchor.set(0.5);
      if (bulletTex) {
        damageBullet.height = 14;
        damageBullet.width = 14 * (bulletTex.width / Math.max(1, bulletTex.height));
      }
      damageBullet.visible = false;
      layers.ui.addChild(damageBullet);
      const uiHealthBar = new PIXI.Graphics();
      // Health sits behind the truck in the background layer, so the gun and
      // wheels stay crisp instead of being washed out by the tinted strip.
      layers.bg.addChildAt(uiHealthBar, 2);
      
      // Retro wave banner: each glyph fills bottom-up like a row of bullets
      // loading, staggered, with a bright edge riding the fill line.
      const waveGlyphs = ['W', 'A', 'V', 'E', ''].map(() => {
        const t = new PIXI.Text({ text: '', style: {
          fill: 0xfff3c4, fontFamily: 'monospace', fontSize: 34, fontWeight: '900',
          stroke: { color: 0x0f172a, width: 5 },
        }});
        const m = new PIXI.Graphics();
        t.mask = m;
        return { t, m };
      });
      const waveEdge = new PIXI.Graphics();
      const waveSub = new PIXI.Text({ text: '', style: {
        fill: 0xffffff, fontSize: 22, fontWeight: '800', align: 'center',
        stroke: { color: 0x0f172a, width: 5 },
        dropShadow: { color: 0x000000, blur: 4, distance: 2, alpha: 0.7 },
        wordWrap: true, breakWords: true, wordWrapWidth: Math.max(120, app.screen.width - 40),
      }});
      
      const outOfAmmoText = new PIXI.Text({ text: '', style: { fill: 0xef4444, fontSize: 24, fontWeight: '900', align: 'center', dropShadow: { blur: 4 } }});
      const migBanner = new PIXI.Text({ text: 'MiG DOWN', style: {
        fill: 0xffe08a, fontFamily: 'monospace', fontSize: 44, fontWeight: '900',
        stroke: { color: 0x0f172a, width: 8 },
        dropShadow: { color: 0x000000, blur: 8, distance: 3, alpha: 0.9 },
      }});
      migBanner.anchor.set(0.5);
      migBanner.visible = false;
      // Admin tier stays visible during play so an expert can see the dial move
      // when they press +/- without leaving the game.
      const adminTierText = new PIXI.Text({ text: '', style: { fill: 0x22d3ee, fontSize: 14, fontWeight: '800', dropShadow: { blur: 3 } }});
      const levelLabel = new PIXI.Text({ text: '', style: {
        fill: 0x22d3ee, fontFamily: 'monospace', fontSize: 11, fontWeight: '900',
        stroke: { color: 0x0f172a, width: 3 },
      }});

      // Threat card uses the very sprite that flies in play — no invented icon.
      const threatHalo = new PIXI.Graphics();
      const threatSprite = new PIXI.Sprite(droneTextureRef.current || PIXI.Texture.EMPTY);
      threatSprite.anchor.set(0.5);
      threatSprite.visible = false;
      for (const g of waveGlyphs) layers.ui.addChild(g.m, g.t);
      layers.ui.addChild(waveEdge, ruFlag, uiScore, levelBar, levelLabel, bulletIcon, uiAmmo, threatHalo, threatSprite, waveSub, outOfAmmoText, adminTierText, migBanner);
      const reticle = new PIXI.Graphics();
      const helperRing = new PIXI.Graphics();
      layers.ui.addChild(reticle, helperRing);

      // Low ammo pill shape
      const lowAmmoPill = new PIXI.Graphics();
      const lowAmmoText = new PIXI.Text({ text: '', style: { fill: 0xffffff, fontSize: 20, fontWeight: '900', align: 'center' }});
      layers.ui.addChild(lowAmmoPill, lowAmmoText);

      // Object pools (eliminate GC churn from create/destroy cycles)
      enemyPoolRef.current = new ObjectPool<PIXI.Sprite>(
        () => { const s = new PIXI.Sprite(droneTextureRef.current || PIXI.Texture.EMPTY); s.anchor.set(0.5); layers.entity.addChild(s); s.visible = false; return s; },
        () => {},
        30
      );
      missilePoolRef.current = new ObjectPool<PIXI.Graphics>(
        () => { const g = new PIXI.Graphics(); layers.entity.addChild(g); g.visible = false; return g; },
        (g) => g.clear(),
        20
      );
      // Shots are the real bullet.png, aimed along their velocity. The trail
      // stays a Graphics so firing remains cheap.
      missileSpritePoolRef.current = new ObjectPool<PIXI.Sprite>(
        () => {
          const s = new PIXI.Sprite(bulletTex || PIXI.Texture.EMPTY);
          s.anchor.set(0.5); s.scale.set(0.22); s.visible = false;
          layers.entity.addChild(s); return s;
        },
        (s) => { s.visible = false; s.alpha = 1; s.scale.set(0.22); },
        20
      );
      textPoolRef.current = new ObjectPool<PIXI.Text>(
        () => {
          const t = new PIXI.Text({ text: '', style: { fill: 0xef4444, fontFamily: 'monospace', fontSize: 20, fontWeight: '700', dropShadow: { blur: 4 } }});
          layers.overlay.addChild(t); t.visible = false; return t;
        },
        () => {},
        10
      );

      const spawnExplosion = (x: number, y: number, color: string, count: number) => {
        for (let i = 0; i < count; i++) {
          game.current.particles.push({
            id: Math.random().toString(), x, y,
            vx: (Math.random() - 0.5) * 8, vy: (Math.random() - 0.5) * 8,
            life: 1.0, decay: Math.random() * 0.03 + 0.01, color,
          });
        }
      };

      const fireMissile = (tx: number, ty: number, precision = false) => {
        const g = game.current;
        const w = app.screen.width;
        const h = app.screen.height;
        // Tapping the helper ring snaps the shot to it and widens the blast —
        // the threat is gently steered there so the lesson lands. The guide is
        // available on every wave until three assisted kills in a row.
        const helper = g.helperCircle;
        const assisted = !!helper && g.wave === 1 && g.tutorialStreak < 3
          && Math.hypot(tx - helper.x, ty - helper.y) <= 46;
        if (assisted && helper) { tx = helper.x; ty = helper.y; }
        // The shot leaves the gun's muzzle, not a fixed point above the truck.
        const pivot = gunPivotAt(w, h, g.truckX);
        const angle = Math.atan2(ty - pivot.y, tx - pivot.x);
        const startX = pivot.x + Math.cos(angle) * MUZZLE_DIST;
        const startY = pivot.y + Math.sin(angle) * MUZZLE_DIST;
        aimPointRef.current = { x: tx, y: ty };
        const gun = gunSpriteRef.current;
        if (gun) gun.rotation = angle - GUN_BASE_ANGLE;
        const dx = tx - startX, dy = ty - startY;
        const dist = Math.hypot(dx, dy);
        if (dist === 0 || g.health <= 0) return;
        if (g.ammo <= 0) return;
        g.ammo--;
        if (g.ammo <= 5) g.lowAmmoTimer = 1000;
        g.perf.push({ t: gameNow(), kind: 'shot' });
        g.shots++;
        // Attribute the shot to the threat the player was aiming at, so the
        // end card can show accuracy for each type instead of one blend.
        let aimed: DroneKind | null = null;
        let bestDist = 90;
        for (const e of g.enemies) {
          const d = Math.hypot(e.x - tx, e.y - ty);
          if (d < bestDist) { bestDist = d; aimed = e.kind; }
        }
        if (aimed) g.byKind[aimed].shots++;
        playSound('shoot', g.muted);
        triggerHaptic('shot');

        // High-polling mice get a tiny, honest aim tolerance bump — never a
        // different game, just less rounding at the edge of a blast.
        const pollMs = pollRef.current.ms;
        const fastAim = pollMs > 0 && pollMs < 8;
        const radius = assisted ? 60 : (precision ? 18 : 28) * (fastAim ? 1.08 : 1);
        (window as any).__mouseTuning = { pollMs, fastAim, tilt: aimOffsetRef.current.x };
        const speed = 900;
        const missileId = g.missileCount++;
        g.missiles.push({
          id: missileId,
          startX, startY, targetX: tx, targetY: ty,
          x: startX, y: startY,
          vx: (dx / dist) * speed, vy: (dy / dist) * speed,
          speed, state: 'flying', radius: 5,
          maxRadius: radius,
          explodeSpeed: 150, hits: 0, damage: 1, credited: false, precision,
          prevX: startX, prevY: startY,
          hitIds: new Set<number>(),
          gfx: missilePoolRef.current!.acquire(),
          sprite: missileSpritePoolRef.current!.acquire(),
        });
        const shotSprite = g.missiles[g.missiles.length - 1].sprite;
        shotSprite.visible = true;
        shotSprite.alpha = 1;
        shotSprite.rotation = angle + Math.PI / 2;
        if (assisted && helper) {
          g.assistMissileId = missileId;
          g.assistPoint = { x: helper.x, y: helper.y };
          g.assistUntil = gameNow() + (dist / speed) * 1000;
          g.assistTargetId = g.enemies
            .filter(e => e.y > 30 && e.y < h - 90)
            .sort((a, b) => b.y - a.y)[0]?.id ?? null;
        }
      };

      // Where the reticle actually is: pointer position plus tilt offset.
      const reticlePos = () => ({
        x: clamp(pointerRef.current.x + aimOffsetRef.current.x, 0, app.screen.width),
        y: clamp(pointerRef.current.y + aimOffsetRef.current.y, 0, app.screen.height),
      });

      const handlePointerDown = (e: PIXI.FederatedPointerEvent) => {
        const g = game.current;
        // Only the primary left button fires for a mouse. Every touch is its
        // own pointer, so two thumbs 1 ms apart must both fire — only the
        // first touch is isPrimary, and rejecting the second loses the shot.
        if (e.pointerType !== 'touch' && (e.button !== 0 || !e.isPrimary)) return;
        if (gameStateRef.current !== 'playing' || pausedRef.current) return;
        if (g.health <= 0) return;
        // The whole screen is fair game — aim below the line too when the
        // later waves turn into absolute insanity.
        pointerRef.current.x = e.global.x;
        pointerRef.current.y = e.global.y;
        const aim = pointerRef.current.active ? reticlePos() : { x: e.global.x, y: e.global.y };
        // Tap once to skip the threat card without spending a bullet.
        if (g.waveFlashTimer > 69) { g.waveFlashTimer = 69; return; }
        fireMissile(aim.x, aim.y);
      };

      app.stage.eventMode = 'static';
      app.stage.hitArea = new PIXI.Rectangle(0, 0, 10000, 10000);
      app.stage.on('pointerdown', handlePointerDown);

      const onContextMenu = (e: Event) => e.preventDefault();
      (app.canvas as HTMLCanvasElement).addEventListener('contextmenu', onContextMenu);
      removeContextMenu = () => (app.canvas as HTMLCanvasElement).removeEventListener('contextmenu', onContextMenu);

      // Advanced mice, all optional. Tilt wheel nudges the reticle; side
      // buttons are precision fire / skip-card; high polling sharpens aim.
      const gameCanvas = app.canvas as HTMLCanvasElement;
      const onPointerMove = (e: PointerEvent) => {
        const rect = gameCanvas.getBoundingClientRect();
        if (rect.width && rect.height) {
          pointerRef.current.x = ((e.clientX - rect.left) / rect.width) * app.screen.width;
          pointerRef.current.y = ((e.clientY - rect.top) / rect.height) * app.screen.height;
          pointerRef.current.active = true;
        }
        aimPointRef.current = reticlePos();
        const now = performance.now();
        if (pollRef.current.last) {
          const dt = now - pollRef.current.last;
          pollRef.current.ms = pollRef.current.ms ? pollRef.current.ms * 0.9 + dt * 0.1 : dt;
        }
        pollRef.current.last = now;
      };
      const onTilt = (e: WheelEvent) => {
        if (!e.deltaX) return; // vertical wheel stays inert — no scroll-shooting
        if (gameStateRef.current !== 'playing' || pausedRef.current) return;
        e.preventDefault();
        const off = aimOffsetRef.current;
        off.x = clamp(off.x + e.deltaX * 0.35, -120, 120);
        (window as any).__mouseTuning = { ...(window as any).__mouseTuning, tilt: off.x };
      };
      const onSideButton = (e: MouseEvent) => {
        if (e.button !== 3 && e.button !== 4) return;
        e.preventDefault(); // also stops browser back/forward navigation
        if (gameStateRef.current !== 'playing' || pausedRef.current) return;
        const g = game.current;
        if (e.button === 3) { g.waveFlashTimer = Math.min(g.waveFlashTimer, 69); return; }
        if (g.waveFlashTimer > 69) { g.waveFlashTimer = 69; return; }
        const aim = pointerRef.current.active ? reticlePos() : { x: app.screen.width / 2, y: app.screen.height / 2 };
        fireMissile(aim.x, aim.y, true);
      };
      gameCanvas.addEventListener('pointermove', onPointerMove, { passive: true });
      gameCanvas.addEventListener('wheel', onTilt, { passive: false });
      gameCanvas.addEventListener('mousedown', onSideButton, { passive: false });
      removeMouseExtras = () => {
        gameCanvas.removeEventListener('pointermove', onPointerMove);
        gameCanvas.removeEventListener('wheel', onTilt);
        gameCanvas.removeEventListener('mousedown', onSideButton);
      };

      const handleContextLost = (e: Event) => {
        e.preventDefault();
        // Destroying an app on restart fires contextlost on its old canvas —
        // that is not a crash and must not re-trigger the restoring overlay.
        if (isDestroyed || recoveringRef.current) return;
        logHost(`WebGL context lost (wave ${game.current.wave})`);
        recoveringRef.current = true;
        game.current.screenShake = 0;
        if (app?.ticker) app.ticker.stop();
        setRecovering(true);
        setPixiVersion(v => v + 1);
      };
      const canvas = app.canvas as HTMLCanvasElement;
      canvas.addEventListener('webglcontextlost', handleContextLost);
      removeContextLost = () => canvas.removeEventListener('webglcontextlost', handleContextLost);

      const updatePhysics = (timeMs: number) => {
        // Quitting to the end screen must freeze the run, not let drones keep
        // leaking behind the card. The death path has its own later guard.
        if (gameStateRef.current !== 'playing') return;
        const g = game.current;
        if (g.gameOverReported) return;
        const tier = tierRef.current;
        const w = app.screen.width;
        const h = app.screen.height;

        const music = (window as any).__odesaMusic;
        const track = music?.track as string | undefined;
        const data = track ? energyRef.current?.[track] as EnergyMap | undefined : undefined;
        const zone = data ? zoneAt(data, music?.getPosition?.() ?? 0) : 1;
        const boost = zone === 3 ? 1.5 : zone === 2 ? 1.2 : zone === 1 ? 1 : 0.9;
        // Only when the anthem is genuinely playing — not a stale config flag.
        const spectacle = anthemRef.current && music?.track === 'anthem' && music?.isPlaying?.() === true;

        // Both modes get disruptions. Hard keeps the old timer from wave 3.
        // Easy teaches them on wave beats: blackout at 2, Starlink at 3,
        // wave 4 quiet, then every third wave from 5. Easy effects are softer.
        const hard = g.mode === 'hard';
        const duration = hard ? 10000 : 6000;
        // No disruption may land at the instant a wave begins. Both modes get
        // a clear play-in window before Starlink or blackout can fire.
        const gateMs = hard ? 18000 : 15000;
        const waveAge = timeMs - g.waveFlashStart;
        if (hard && g.wave >= 3) {
          if (g.disruptKind && timeMs >= g.disruptUntil) {
            g.disruptKind = null;
            setDisruptionKind(null);
          }
          if (!g.disruptKind && waveAge >= gateMs && timeMs >= g.nextDisruptAt) {
            g.disruptKind = g.disruptCount++ % 2 === 0 ? 'starlink' : 'blackout';
            g.disruptUntil = timeMs + duration;
            g.nextDisruptAt = g.disruptUntil + 22000 + Math.random() * 10000;
            setDisruptionKind(g.disruptKind);
            triggerHaptic('hit');
          }
        } else if (!hard) {
          if (g.wave !== g.disruptWave) {
            g.disruptWave = g.wave;
            let kind: 'starlink' | 'blackout' | null = null;
            if (g.wave === 2 && !g.seenDisrupt.blackout) kind = 'blackout';
            else if (g.wave === 3 && !g.seenDisrupt.starlink) kind = 'starlink';
            else if (g.wave >= 5 && g.wave - g.lastScheduledWave >= 3) {
              kind = g.disruptCount % 2 === 0 ? 'blackout' : 'starlink';
            }
            if (kind) {
              // Let the player actually play into the wave before the event.
              g.pendingDisruptKind = kind;
              g.pendingDisruptAt = timeMs + Math.max(12000, gateMs);
              g.lastScheduledWave = g.wave;
              g.seenDisrupt[kind] = true;
              g.disruptCount++;
            }
          }
          if (g.disruptKind && timeMs >= g.disruptUntil) {
            g.disruptKind = null;
            setDisruptionKind(null);
          }
          if (!g.disruptKind && g.pendingDisruptKind && waveAge >= gateMs && timeMs >= g.pendingDisruptAt) {
            g.disruptKind = g.pendingDisruptKind;
            g.pendingDisruptKind = null;
            g.disruptUntil = timeMs + duration;
            setDisruptionKind(g.disruptKind);
            triggerHaptic('hit');
          }
        } else if (g.disruptKind) {
          g.disruptKind = null;
          setDisruptionKind(null);
        }
        if (g.disruptKind) {
          const secs = Math.max(0, Math.ceil((g.disruptUntil - timeMs) / 1000));
          if (secs !== disruptSecondsRef.current) {
            disruptSecondsRef.current = secs;
            setDisruptSeconds(secs);
          }
        }
        if (g.health <= 0) {
          if (g.gameOverReported) return;
          g.gameOverReported = true;
          notifyMusicPaused(false);
          setFinalScore(g.score);
          captureEndStats();
            setGameState('gameover');
          playSound('explosion', g.muted);
          triggerHaptic('leak');
          if (window.Odesa) (window.Odesa as any).gameOver(g.score, g.wave);
          return;
        }

        if (g.screenShake > 0) g.screenShake *= 0.9;
        if (g.screenShake < 0.5) g.screenShake = 0;

        // All speeds are px/second and integrated with dt — a 60Hz and a 120Hz device
        // now see identical world speed. The dt cap stops a frame hitch from
        // teleporting a drone past a blast it should have been caught by.
        const dt = timeMs - g.lastTime;
        g.lastTime = timeMs;
        if (g.migFlash > 0) g.migFlash = Math.max(0, g.migFlash - dt);
        const s = Math.min(dt, 50) / 1000;

        // Each wave the truck drives in; the cut-out wheels spin by the
        // distance covered, so the roll matches the slide exactly.
        if (g.truckX < 0) {
          const step = Math.min(-g.truckX, 520 * s);
          g.truckX += step;
          g.truckSpin += step / (WHEEL_RADIUS * TRUCK_SCALE);
        }

        const wantBlackout = g.disruptKind === 'blackout' ? 1 : 0;
        g.blackoutEase += (wantBlackout - g.blackoutEase) * (1 - Math.exp(-dt / 350));

        // Re-sample skill continuously and ease toward the result. The easing is
        // what keeps this invisible: pressure never jumps, it drifts.
        const target = skillPressure(g.perf, timeMs);
        if (target !== null) {
          const k = 1 - Math.exp(-dt / SKILL_SMOOTH_MS);
          g.pressure += (target - g.pressure) * k;
        }
        // Music speed drifts instead of snapping when a track toggles or the
        // energy zone changes — same easing idea as pressure, ~900 ms.
        const mk = 1 - Math.exp(-dt / 900);
        g.surgeEase += ((spectacle ? 1 : 0) - g.surgeEase) * mk;
        g.boostEase += (boost - g.boostEase) * mk;
        g.zoneEase += (zone - g.zoneEase) * mk;

        // Wave-1 tutorial helper: show where to tap by solving a rough lead —
        // where the nearest visible threat will be when the shot arrives.
        // It is gone for good after three assisted kills in a row.
        if (g.wave === 1 && g.tutorialStreak < 3 && !g.threatKind) {
          const target = g.enemies
            .filter(e => e.y > 30 && e.y < h - 90)
            .sort((a, b) => b.y - a.y)[0];
          if (target) {
            const pivot = gunPivotAt(w, h, g.truckX);
            const gx = pivot.x;
            const gy = pivot.y - MUZZLE_DIST;
            let lead = 0;
            for (let i = 0; i < 3; i++) {
              const px = clamp(target.x + target.vx * lead, 16, w - 16);
              const py = clamp(target.y + target.vy * lead, 16, h - 90);
              lead = Math.hypot(px - gx, py - gy) / 900;
            }
            g.helperCircle = {
              x: clamp(target.x + target.vx * lead, 24, w - 24),
              y: clamp(target.y + target.vy * lead, 40, h - 100),
            };
          } else {
            g.helperCircle = null;
          }
        } else {
          g.helperCircle = null;
        }

        // Drop events that have aged out so the array cannot grow unbounded.
        while (g.perf.length && timeMs - g.perf[0].t > SKILL_WINDOW_MS) g.perf.shift();

        if (timeMs > g.nextSpawn) {
          if (g.manifestIndex < g.manifest.length) {
            // Anthem euphoria folds the stream into tight groups: lots of
            // drones, one clean shot, combo after combo. Outside the zone the
            // game goes back to its normal single-drone rhythm.
            const surge = g.surgeEase > 0.5 && g.zoneEase >= 1.5;
            const groupSize = surge && g.wave > 1 ? (zone === 3 ? 4 : 3) : 1;
            const waveRamp = 1 + (g.wave - 1) * 0.06;
            const anchorX = Math.random() * (w - 120) + 60;

            for (let k = 0; k < groupSize && g.manifestIndex < g.manifest.length; k++) {
              const spec = g.manifest[g.manifestIndex++];
              const width = 30 * spec.scale; const height = 30 * spec.scale;
              // Pressure and music used to stack into a near-stall on some
              // ordnance. Keep a floor so nothing crawls down the screen.
              const minVy = spec.speed >= 2 ? 140 : 70;
              let vy = Math.max(minVy,
                (Math.random() * 0.5 + 1.0) * spec.speed * waveRamp
                * speedScale(g.pressure) * tierSpeed(tier) * 60
                * (1 - 0.21 * g.surgeEase) / (1 + Math.max(0, g.zoneEase - 2) * 0.1));

              // Straight flyers go straight down. The old random ±30 px/s made
              // every drone look like it was drifting off its aim.
              let vx = 0;
              let x = Math.random() * (w - width) + width / 2;
              let phase = 0;

              if (surge) {
                // Perfect formation: even spacing, no sideways drift, one phase.
                x = clamp(anchorX + (k - (groupSize - 1) / 2) * (width + 4), width / 2, w - width / 2);
                vx = 0;
              } else if (spec.kind === 'weaver' || spec.kind === 'fpv') {
                x = width + Math.random() * Math.max(1, w - width * 2);
                vx = 0; phase = Math.random() * Math.PI * 2;
              } else if (spec.kind === 'swarm') {
                vx = (Math.random() - 0.5) * 220;
              } else if (spec.kind === 'aviation') {
                // A MiG is a warning pass, not a diving threat: it enters from
                // a random side and crosses the upper sky.
                const dir = Math.random() < 0.5 ? 1 : -1;
                vx = dir * (140 + Math.random() * 60) * waveRamp / tierDelay(tier);
                vy = Math.random() * 8;
                x = dir > 0 ? -width * 2 : w + width * 2;
              }

              const starlink = g.disruptKind === 'starlink';
              // A Starlink outage pulls the spawn point far down the screen:
              // less warning before a threat reaches the city line.
              const warping = (WARP_KINDS.has(spec.kind) || starlink) && spec.kind !== 'aviation';
              let spawnY: number;
              if (spec.kind === 'aviation') {
                spawnY = h * (0.12 + Math.random() * 0.2);
              } else if (warping) {
                spawnY = h * (starlink ? (g.mode === 'easy' ? 0.4 : 0.55) : 0.45);
              } else if (g.wave > 1) {
                // Later waves and Hard send more threats in partway down the
                // sky, and lower. Wave 1 stays a clean top-of-screen lesson;
                // warp and Starlink keep their own depths above.
                const ramp = clamp((g.wave - 1) / 20, 0, 1);
                const diff = hard ? 1 : 0.6;
                spawnY = Math.random() < ramp * diff * 0.7
                  ? h * (0.02 + Math.random() * 0.18 * ramp * diff)
                  : -height;
              } else {
                spawnY = -height;
              }
              const sprite = enemyPoolRef.current!.acquire();
              sprite.texture = textureForKind(spec.kind);
              sprite.tint = warping ? 0xffffff : spec.tint;
              sprite.scale.set(artScale(spec.kind, warping ? spec.scale * 0.1 : spec.scale));
              sprite.alpha = warping ? 0 : 1;
              g.enemies.push({
                id: g.enemyCount++, kind: spec.kind, hp: spec.hp, maxHp: spec.hp, phase,
                x, y: spawnY, vx, vy, width, height,
                warp: warping ? WARP_MS : 0, sprite,
              });
              g.byKind[spec.kind].seen++;
              if (warping) spawnExplosion(x, spawnY, '#22d3ee', 16);
            }

            let baseDelay = 2000 * delayScale(g.pressure) / tierDelay(tier)
              * (1 + 0.21 * g.surgeEase) / g.boostEase;
            if (surge) baseDelay *= 1.35;
            baseDelay = Math.max(400, baseDelay - (g.wave * 90));
            g.nextSpawn = timeMs + Math.max(250, baseDelay);
          } else if (g.enemies.length === 0) {
            if (g.wave === 1 && g.waveKills < 10) {
              // The first wave ends on ten kills, not ten spawned targets. If
              // scouts escape, refill the lesson and keep going.
              const remaining = 10 - g.waveKills;
              g.manifest = buildManifest(1, g.pressure, tier).slice(0, remaining);
              g.manifestIndex = 0;
              g.waveTargets = 10;
              g.ammo += Math.ceil(remaining * 1.5);
              g.nextSpawn = timeMs + 900;
            } else if (g.wave >= 21 && g.waveKills > 0) {
              // Wave 21 cleared: the campaign is won. Freeze the run and show
              // a victory card instead of sailing into endless waves.
              if (!g.gameOverReported) {
                g.gameOverReported = true;
                notifyMusicPaused(false);
                setFinalScore(g.score);
                captureEndStats();
                setGameState('win');
                if (window.Odesa) (window.Odesa as any).gameOver(g.score, g.wave);
              }
              return;
            } else if (g.wave >= 21) {
              // Seeded at wave 21 but nothing was ever shot down — a fast
              // restart must not insta-win. Re-seed the wave and play it.
              g.manifest = buildManifest(g.wave, g.pressure, tier);
              g.manifestIndex = 0;
              g.waveTargets = g.manifest.length;
              g.ammo = ammoForWave(g.manifest, tier, g.wave, DIFFICULTY[g.mode].ammo, anthemRef.current);
              g.nextSpawn = timeMs + 1200;
            } else {
              g.wave++;
              try {
                const seen = parseInt(localStorage.getItem('drones_max_wave') || '1', 10) || 1;
                if (g.wave > seen) localStorage.setItem('drones_max_wave', String(Math.min(21, g.wave)));
              } catch (e) {}
              g.manifest = buildManifest(g.wave, g.pressure, tier);
              g.manifestIndex = 0;
              g.waveKills = 0;
              g.waveTargets = g.manifest.length;
              g.ammo = ammoForWave(g.manifest, tier, g.wave, DIFFICULTY[g.mode].ammo, anthemRef.current);
              g.health = Math.min(100, g.health + 10);
              g.nextDisruptAt = Math.max(g.nextDisruptAt, timeMs + 18000);
              g.bombDropDone = false;
              g.truckX = DRIVE_IN_X;
              playTruckEngine(truckEngineRef.current, g.muted);
              g.nextSpawn = timeMs + 2200;
              // New types get a longer, graphic announcement — a name alone
              // vanishes before an expert has read it.
              const fresh = waveNewTypes(g.wave, g.pressure, tier)
                .filter(k => g.manifest.some(d => d.kind === k));
              g.threatKind = fresh.length ? fresh[0] : null;
              g.waveFlashStart = timeMs;
              g.waveFlashTimer = fresh.length ? 3200 : 1600;
            }
          }
        }

        for (let i = g.missiles.length - 1; i >= 0; i--) {
          const m = g.missiles[i];
          if (m.state === 'flying') {
            m.prevX = m.x; m.prevY = m.y;
            m.x += m.vx * s; m.y += m.vy * s;
            // Detonate when the cartridge *passes through* a threat, not only
            // when it reaches the tapped point. A moving MiG can cross the
            // path while the shot is still in flight.
            const sx = m.x - m.prevX, sy = m.y - m.prevY;
            const segLen2 = sx * sx + sy * sy;
            let pathHit: { x: number; y: number } | null = null;
            if (segLen2 > 0) {
              for (const e of g.enemies) {
                const t = clamp(((e.x - m.prevX) * sx + (e.y - m.prevY) * sy) / segLen2, 0, 1);
                const cx = m.prevX + sx * t, cy = m.prevY + sy * t;
                if (Math.hypot(e.x - cx, e.y - cy) <= e.width / 2 + 10) {
                  pathHit = { x: cx, y: cy };
                  break;
                }
              }
            }
            const distTravelled = Math.hypot(m.x - m.startX, m.y - m.startY);
            const distTotal = Math.hypot(m.targetX - m.startX, m.targetY - m.startY);
            if (pathHit) {
              m.x = pathHit.x; m.y = pathHit.y; m.state = 'exploding';
            } else if (distTravelled >= distTotal || m.y < 0) {
              m.state = 'exploding';
            }
          } else if (m.state === 'exploding') {
            m.radius += m.explodeSpeed * s;
            if (m.radius > m.maxRadius) m.explodeSpeed = -120;
            if (m.radius <= 0) {
              // An assisted shot that connected keeps the streak; one that
              // whiffed restarts the lesson at zero.
              if (m.id === g.assistMissileId) {
                g.tutorialStreak = 0;
                g.assistMissileId = null;
                g.assistTargetId = null;
              }
              missilePoolRef.current!.release(m.gfx);
              missileSpritePoolRef.current!.release(m.sprite);
              g.missiles.splice(i, 1);
            }
          }
        }

        for (let i = g.enemies.length - 1; i >= 0; i--) {
          const e = g.enemies[i];
          e.x += e.vx * s; e.y += e.vy * s;
          // Hard only: a gentle horizontal weave on every threat. Per-id
          // phase keeps a formation from wobbling as one rigid block.
          if (hard && !STRAIGHT_KINDS.has(e.kind)) e.x += Math.sin(timeMs / 280 + e.id * 1.3) * 11 * s;

          // Guided first kills: ease the chosen drone onto the helper circle
          // so a well-tapped shot actually teaches the lead instead of missing.
          // Ordnance must fly true even when a spotter marks it — the guide may
          // point at it, but must never steer it.
          if (e.id === g.assistTargetId && timeMs < g.assistUntil && g.assistPoint
            && !STRAIGHT_KINDS.has(e.kind) && e.kind !== 'aviation') {
            const remaining = Math.max(0.1, (g.assistUntil - timeMs) / 1000);
            const pull = 1 - Math.exp(-dt / 180);
            e.x += (g.assistPoint.x - e.x) * pull * 0.6;
            const wantVy = clamp((g.assistPoint.y - e.y) / remaining, e.vy * 0.4, e.vy * 2.2);
            e.vy += (wantVy - e.vy) * pull * 0.5;
          }

          if (e.warp > 0) {
            e.warp = Math.max(0, e.warp - Math.min(dt, 50));
            if (e.warp === 0) {
              const spec = DRONES[e.kind];
              // Must use the same normalised scale as spawn. The raw spec
              // scale is for the old 48 px sprite; oko art is ~400 px, so a
              // warped-in aviation/KAB came back enormous.
              e.sprite.scale.set(artScale(e.kind, spec.scale));
              e.sprite.tint = spec.tint;
              e.sprite.alpha = 0.5 + 0.5 * (e.hp / e.maxHp);
            }
          }

          if (e.kind === 'weaver' || e.kind === 'fpv') {
            // Fixed-amplitude sweep rather than wall bouncing: predictable
            // spacing means a player can learn where the gaps will be. FPVs
            // weave harder and faster — the oko FPV personality.
            e.phase += s * (e.kind === 'fpv' ? 2.4 : 1.4);
            e.x += Math.sin(e.phase) * 90 * s;
            // Bounce the *phase*, not just the position. The old values were
            // swapped, so a weaver hitting the right wall kept steering right
            // and sat there drifting down with no visible sideways motion.
            if (e.x < e.width / 2) { e.x = e.width / 2; e.phase = 0; }
            else if (e.x > w - e.width / 2) { e.x = w - e.width / 2; e.phase = Math.PI; }
          } else if (e.kind === 'aviation') {
            // A MiG pass is a warning of bombs to come. When the formation
            // reaches mid-sky it releases the whole salvo at once — two KABs
            // per MiG, so three MiGs really do mean six bombs.
            if (!g.bombDropDone && ((e.vx > 0 && e.x > w * 0.4) || (e.vx < 0 && e.x < w * 0.6))) {
              g.bombDropDone = true;
              const migs = g.enemies.filter(o => o.kind === 'aviation').length;
              g.enemies.forEach(o => { if (o.kind === 'aviation') o.bombed = true; });
              const count = Math.min(8, Math.max(2, migs * 2));
              const ramp = 1 + (g.wave - 1) * 0.06;
              for (let b = 0; b < count; b++) {
                const spec = DRONES.kab;
                const bw = 30 * spec.scale;
                const sprite = enemyPoolRef.current!.acquire();
                sprite.texture = textureForKind(spec.kind);
                sprite.tint = spec.tint;
                sprite.scale.set(artScale(spec.kind, spec.scale));
                sprite.alpha = 1;
                const bx = clamp(((b + 0.5) / count) * w, bw / 2, w - bw / 2);
                const by = h * 0.16 + (b % 3) * 34;
                g.enemies.push({
                  id: g.enemyCount++, kind: 'kab', hp: spec.hp, maxHp: spec.hp,
                  phase: 0, x: bx, y: by, vx: 0,
                  vy: Math.max(140, (Math.random() * 0.4 + 1) * spec.speed * ramp
                    * speedScale(g.pressure) * tierSpeed(tier) * 60),
                  width: bw, height: bw, warp: 0, sprite,
                });
                g.byKind.kab.seen++;
                spawnExplosion(bx, by, '#fdba74', 8);
              }
            }
            // The warning pass leaves the far edge without hitting the city.
            if ((e.vx > 0 && e.x > w + e.width) || (e.vx < 0 && e.x < -e.width)) {
              enemyPoolRef.current!.release(e.sprite);
              g.enemies.splice(i, 1);
              continue;
            }
          } else if (e.x < 0 || e.x > w) {
            e.vx *= -1;
          }

          if (e.y > h - 40) {
            g.perf.push({ t: timeMs, kind: 'leak' });
            g.leaks++;
            if (g.wave === 1 && g.tutorialStreak > 0) {
              g.tutorialStreak = 0;
              g.assistTargetId = null;
            }
            if (SPOTTER_KINDS.has(e.kind)) {
              // A scout that gets through pings and marks the next threat
              // instead of hurting the city. No damage, no ammo loss.
              const next = g.enemies
                .filter(o => o.id !== e.id && o.y > 20 && o.y < h - 90)
                .sort((a, b) => b.y - a.y)[0];
              if (next) {
                g.assistTargetId = next.id;
                g.assistPoint = { x: next.x, y: next.y };
                g.assistUntil = gameNow() + 1400;
              }
              g.floatingTexts.push({ id: Math.random().toString(), text: 'SPOTTED',
                x: e.x, y: e.y - 22, life: 900, textObj: textPoolRef.current!.acquire() });
              spawnExplosion(e.x, e.y, '#22d3ee', 10);
              playSound('shoot', g.muted, 0.4);
              enemyPoolRef.current!.release(e.sprite);
              g.enemies.splice(i, 1);
              continue;
            }
            const hitTruck = Math.abs(e.x - (w / 2)) < 50;
            const cost = leakPenalty(g.wave);
            if (hitTruck) {
              g.ammo = Math.max(0, g.ammo - cost);
              g.health -= 20; g.damageTaken += 20; g.flashRed = 1.0; g.screenShake = 30;
              playSound('hit', g.muted); triggerHaptic('hit');
              spawnExplosion(e.x, e.y, '#ef4444', 30);
              g.floatingTexts.push({ id: Math.random().toString(), text: `-${cost}`, x: e.x, y: e.y, life: 1500, bullet: true, textObj: textPoolRef.current!.acquire() });
            } else {
              g.health -= 10; g.damageTaken += 10; g.screenShake = 15;
              playSound('hit', g.muted); triggerHaptic('hit');
              spawnExplosion(e.x, e.y, '#ef4444', 15);
            }
            enemyPoolRef.current!.release(e.sprite);
            g.enemies.splice(i, 1);
            continue;
          }

          // Swept test: distance from the drone to the missile's travel segment this
          // frame, not just its end point. Without this a fast drone crosses a
          // blast between frames on a low-refresh device and survives.
          let struck: Missile | null = null;
          let accuracyDist = 0; let maxExplodeRadius = 0;
          for (const m of g.missiles) {
            if (m.state !== 'exploding') continue;
            // Already damaged by this blast. It may still be overlapping, but
            // one missile must mean one hit per drone.
            if (m.hitIds.has(e.id)) continue;
            const sx = m.x - m.prevX, sy = m.y - m.prevY;
            const segLen2 = sx * sx + sy * sy;
            let t = 0;
            if (segLen2 > 0) {
              t = ((e.x - m.prevX) * sx + (e.y - m.prevY) * sy) / segLen2;
              t = clamp(t, 0, 1);
            }
            const cx = m.prevX + sx * t, cy = m.prevY + sy * t;
            const dist = Math.hypot(e.x - cx, e.y - cy);
            if (dist < m.radius + e.width / 2) {
              struck = m; accuracyDist = dist; maxExplodeRadius = m.maxRadius;
              break;
            }
          }

          if (struck) {
            struck.hitIds.add(e.id);
            struck.hits = (struck.hits || 0) + 1;
            // One shot is "on target" once, however many drones it catches.
            if (!struck.credited) { struck.credited = true; g.hits++; }
            g.byKind[e.kind].hits++;
            g.maxCombo = Math.max(g.maxCombo, struck.hits);
            // The HUD note flashes on a real player combo during the anthem,
            // not on fake explosions we fire ourselves.
            if (spectacle && struck.hits >= 2) syncFlashAtRef.current = timeMs;
            // Once it connects, get out of the way of the real blast.
            struck.maxRadius = Math.min(struck.maxRadius, 12);
            e.hp -= struck.damage;

            if (struck.hits >= 3) {
              g.score += 1;
              triggerHaptic('combo');
              g.floatingTexts.push({ id: Math.random().toString(), text: `🔥 ${TRANSLATIONS[g.currentLang].combo || "Combo"} X${struck.hits}!`, x: e.x, y: e.y, life: 1600, big: true, textObj: textPoolRef.current!.acquire() });
            }

            if (e.hp <= 0) {
              const spec = DRONES[e.kind];
              g.byKind[e.kind].kills++;
              g.score += spec.score + (struck.precision ? 1 : 0);
              g.perf.push({ t: timeMs, kind: 'kill' });
              g.kills++;
              g.waveKills++;
              if (e.kind === 'aviation') {
                // Prize kill: slow motion, a cinematic blast and a shockwave
                // that takes out everything else in the sky.
                const bx = clamp(e.x, 96, Math.max(96, w - 96));
                const by = clamp(e.y, 72, h * 0.52);
                g.score += 30;
                g.slowMoRemaining = 900;
                g.migFlash = 1100;
                g.screenShake = 40;
                playSound('explosion', g.muted, 1.9);
                triggerHaptic('kill');
                g.blasts.push({
                  id: Math.random(), x: bx, y: by, born: timeMs,
                  style: 'mig', kind: e.kind, mid: paletteFor(e.kind), tint: spec.tint,
                  droneScale: spec.scale, spriteScale: artScale(e.kind, spec.scale),
                  radius: 190, seed: Math.random() * Math.PI * 2,
                });
                for (let j = g.enemies.length - 1; j >= 0; j--) {
                  const o = g.enemies[j];
                  if (o.id === e.id) continue;
                  const os = DRONES[o.kind];
                  g.score += Math.max(1, Math.round(os.score / 2));
                  g.kills++; g.waveKills++;
                  g.byKind[o.kind].kills++;
                  g.blasts.push({
                    id: Math.random(), x: o.x, y: o.y, born: timeMs,
                    style: styleForKind(o.kind, g.wave), kind: o.kind,
                    mid: paletteFor(o.kind), tint: os.tint,
                    droneScale: os.scale, spriteScale: artScale(o.kind, os.scale),
                    radius: clamp(55 * os.scale, 40, 110), seed: Math.random() * Math.PI * 2,
                  });
                  enemyPoolRef.current!.release(o.sprite);
                  g.enemies.splice(j, 1);
                }
                g.assistTargetId = null;
                g.assistMissileId = null;
                g.floatingTexts.push({ id: Math.random().toString(), text: '+30',
                  x: bx, y: by - 80, life: 1600, big: true, textObj: textPoolRef.current!.acquire() });
              }
              if (struck.id === g.assistMissileId) {
                g.tutorialStreak++;
                g.assistMissileId = null;
                g.assistTargetId = null;
                if (g.tutorialStreak >= 3) g.helperCircle = null;
              }
              const accuracy = Math.max(0, 1 - (accuracyDist / (maxExplodeRadius || 40)));
              playSound('explosion', g.muted, 0.45 + (accuracy * 1.7));
              triggerHaptic('kill');
              g.blasts.push({
                id: Math.random(), x: e.x, y: e.y, born: timeMs,
                style: styleForKind(e.kind, g.wave), kind: e.kind, mid: paletteFor(e.kind), tint: spec.tint,
                droneScale: spec.scale, spriteScale: artScale(e.kind, spec.scale),
                radius: clamp(42 * spec.scale * boost, 30, 96),
                seed: Math.random() * Math.PI * 2,
              });
              g.screenShake = Math.max(g.screenShake, 7);
              if (spec.score > 1) {
                g.floatingTexts.push({ id: Math.random().toString(), text: `+${spec.score}`, x: e.x, y: e.y - 30, life: 900, textObj: textPoolRef.current!.acquire() });
              }
              enemyPoolRef.current!.release(e.sprite);
              g.enemies.splice(i, 1);
            } else {
              // Survived but damaged. Alpha tracks remaining HP rather than
              // per-frame contact, so it holds steady while the drone waits for
              // the next shot instead of flickering.
              e.sprite.alpha = 0.5 + 0.5 * (e.hp / e.maxHp);
              playSound('hit', g.muted, 0.5);
              spawnExplosion(e.x, e.y, '#fcd34d', 8);
            }
          }
        }

        for (let i = g.particles.length - 1; i >= 0; i--) {
          const p = g.particles[i];
          p.x += p.vx; p.y += p.vy; p.life -= p.decay;
          if (p.life <= 0) g.particles.splice(i, 1);
        }

        for (let i = g.blasts.length - 1; i >= 0; i--) {
          if (timeMs - g.blasts[i].born > blastMs(g.blasts[i].style)) g.blasts.splice(i, 1);
        }

        for (let i = g.floatingTexts.length - 1; i >= 0; i--) {
          const ft = g.floatingTexts[i];
          // Position is chosen in syncVisuals; keep the anchor steady so a
          // callout never jumps from above the blast to below it mid-fade.
          ft.life -= dt;
          if (ft.life <= 0) { textPoolRef.current!.release(ft.textObj); g.floatingTexts.splice(i, 1); }
        }

        if (g.flashRed > 0) g.flashRed = Math.max(0, g.flashRed - dt / 500);
        if (g.waveFlashTimer > 0) g.waveFlashTimer -= dt;
        if (g.lowAmmoTimer > 0) g.lowAmmoTimer -= dt;

        // Live motion probe: ordnance should show vx ~0 and rotation 0.
        const motion = ((window as any).__threatMotion ||= {});
        for (const kind of STRAIGHT_KINDS) {
          const e = g.enemies.filter(o => o.kind === kind).slice(-1)[0];
          motion[kind] = e
            ? { vx: +e.vx.toFixed(2), vy: +e.vy.toFixed(2),
                x: +e.x.toFixed(1), rotation: +e.sprite.rotation.toFixed(3) }
            : null;
        }
      };

      const syncVisuals = () => {
        const g = game.current;
        const w = app.screen.width;
        const h = app.screen.height;

        // Screen shake
        if (g.screenShake > 0) {
          app.stage.x = (Math.random() - 0.5) * g.screenShake;
          app.stage.y = (Math.random() - 0.5) * g.screenShake;
        } else {
          app.stage.x = 0; app.stage.y = 0;
        }

        // Ground follows the live viewport; redraw only when the size changes.
        if (groundW !== w || groundH !== h) {
          groundW = w; groundH = h;
          groundGfx.clear();
          groundGfx.rect(0, h - 60, w, 60).fill({ color: 0xeab308 });
        }

        // Red flash overlay
        flashRedGfx.clear();
        if (g.flashRed > 0) {
          flashRedGfx.rect(0, 0, w, h).fill({ color: 0xef4444, alpha: g.flashRed * 0.5 });
        }

        // Blackout: dim the whole sky down to the truck/footer. The HUD sits
        // above this layer, so header and footer stay readable; no lit box.
        blackoutGfx.clear();
        if (g.blackoutEase > 0.01) {
          const easy = g.mode === 'easy';
          const a = (easy ? 0.82 : 0.96) * g.blackoutEase;
          const footerTop = h - (easy ? 72 : 64);
          blackoutGfx.rect(0, 0, w, Math.max(0, footerTop))
            .fill({ color: 0x020617, alpha: a });
        }

        // MiG kill: a brief white-out and a big banner over the slow blast.
        migFlashGfx.clear();
        if (g.migFlash > 0) {
          const p = g.migFlash / 1100;
          migFlashGfx.rect(0, 0, w, h).fill({ color: 0xffffff, alpha: 0.5 * p });
        }
        migBanner.visible = g.migFlash > 250;
        if (migBanner.visible) {
          const p = g.migFlash / 1100;
          migBanner.x = w / 2;
          migBanner.y = h * 0.7;
          migBanner.scale.set(0.8 + 0.35 * (1 - p));
          migBanner.alpha = Math.min(1, p * 2.2);
        }

        // Truck and its player-aimed gun, both real sprites.
        truckSprite.visible = true;
        truckSprite.x = w / 2 + g.truckX - truckSprite.width / 2;
        truckSprite.y = h - TRUCK_BOTTOM_GAP - truckSprite.height;
        wheelSprites.forEach((s, i) => {
          s.visible = true;
          s.x = truckSprite.x + wheelCenters[i].x * TRUCK_SCALE;
          s.y = truckSprite.y + wheelCenters[i].y * TRUCK_SCALE;
          s.rotation = g.truckSpin;
        });
        const pivot = gunPivotAt(w, h, g.truckX);
        const gun = gunSpriteRef.current;
        if (gun) {
          gun.visible = true;
          gun.x = pivot.x; gun.y = pivot.y;
          const aim = aimPointRef.current;
          if (aim) {
            const want = Math.atan2(aim.y - pivot.y, aim.x - pivot.x) - GUN_BASE_ANGLE;
            gun.rotation += angleDelta(want, gun.rotation) * 0.25;
          }
        }

        // Enemies (pooled sprites — direct ref, no Map lookup)
        g.enemies.forEach(e => {
          e.sprite.x = e.x; e.sprite.y = e.y;
          // Bank a little into the direction of travel. Straight flyers keep a
          // barely-there wobble; weavers tilt into their sweep. The texture's
          // nose points down, so +y is forward and the tilt uses -vx.
          const lateral = (e.kind === 'weaver' || e.kind === 'fpv')
            ? Math.cos(e.phase) * 90 * (e.kind === 'fpv' ? 2.4 : 1.4)
            : e.vx;
          const bank = clamp(Math.atan2(-lateral, Math.max(1, e.vy)) * 0.35, -0.35, 0.35);
          // The MiG crosses the sky sideways: turn the nose art into the
          // direction of travel instead of banking it as a diving drone.
          e.sprite.rotation = STRAIGHT_KINDS.has(e.kind)
            ? 0
            : e.kind === 'aviation'
              ? (e.vx > 0 ? -Math.PI / 2 : Math.PI / 2) + Math.sin(gameNow() * 0.002 + e.id) * 0.03
              : e.warp > 0
                ? 0
                : bank + Math.sin(gameNow() * 0.004 + e.id * 1.7) * 0.025;
          if (e.warp > 0) {
            const p = 1 - e.warp / WARP_MS; // 0 -> 1 over the warp window
            const grow = p < 0.7 ? 0.1 + (p / 0.7) * 1.08 : 1.18 - ((p - 0.7) / 0.3) * 0.18;
            const spec = DRONES[e.kind];
            // Use the same normalised art scale as spawn and warp completion.
            // The raw spec.scale was for the old 48 px sprite; oko art is much
            // larger, so the warp briefly blew up to giant size then shrank.
            e.sprite.scale.set(artScale(e.kind, spec.scale * Math.max(0.08, grow)));
            e.sprite.alpha = Math.min(1, 0.15 + p * 2.2);
            e.sprite.tint = p < 0.25 ? 0xffffff : spec.tint;
          }
        });

        // Shots are the real bullet.png; the trail is a cheap fixed Graphics.
        g.missiles.forEach(m => {
          m.gfx.clear();
          const s = m.sprite;
          if (m.state === 'flying') {
            s.visible = true; s.alpha = 1;
            s.x = m.x; s.y = m.y;
            s.rotation = Math.atan2(m.vy, m.vx) + Math.PI / 2;
            // Fixed-length streak behind the cartridge, never tied to speed.
            const sp = Math.hypot(m.vx, m.vy);
            if (sp > 0) {
              m.gfx.moveTo(m.x - (m.vx / sp) * 12, m.y - (m.vy / sp) * 12)
                .lineTo(m.x - (m.vx / sp) * 30, m.y - (m.vy / sp) * 30)
                .stroke({ color: 0xf97316, width: 3 });
            }
          } else if (m.state === 'exploding') {
            if (m.hits > 0) {
              // Only a connecting shot earns a blast.
              s.visible = false;
              m.gfx.circle(m.x, m.y, m.radius * 0.8).fill({ color: 0xfde047, alpha: 0.22 });
              m.gfx.circle(m.x, m.y, m.radius).fill({ color: 0xef4444, alpha: 0.14 });
            } else {
              // A miss vanishes on arrival: no cartridge flash, no ring,
              // nothing that reads as an explosion.
              s.visible = false;
            }
          }
        });

        // Particles (batched single Graphics)
        particleGfx.clear();
        g.particles.forEach(p => {
          particleGfx.rect(p.x - 2, p.y - 2, 4, 4).fill({ color: p.color as any, alpha: Math.max(0, p.life) });
        });

        // oko-style kill blasts; CHEAP pass once several overlap.
        blastRenderer?.draw(g.blasts, gameNow(), g.blasts.length > 5, w, h);

        // Callouts sit just above the kill, flipping below it near the top so
        // they stay out of the score but never hide behind the blast.
        let showBullet = false;
        g.floatingTexts.forEach(ft => {
          ft.textObj.text = ft.text;
          ft.textObj.style.fontSize = ft.big ? 30 : 18;
          ft.textObj.style.fill = ft.big ? 0xffd500 : 0xef4444;
          const above = ft.y - (ft.big ? 52 : 34);
          const py = above < 44 ? ft.y + (ft.big ? 48 : 34) : above;
          ft.textObj.x = clamp(ft.x - ft.textObj.width / 2, 8, Math.max(8, w - ft.textObj.width - 8));
          ft.textObj.y = clamp(py, 4, h - 96);
          ft.textObj.alpha = Math.max(0, ft.life / (ft.big ? 1600 : 1500));
          if (ft.bullet && !showBullet) {
            showBullet = true;
            damageBullet.visible = true;
            damageBullet.x = ft.textObj.x - damageBullet.width / 2 - 4;
            damageBullet.y = ft.textObj.y + ft.textObj.height / 2;
            damageBullet.alpha = ft.textObj.alpha;
          }
        });
        if (!showBullet) damageBullet.visible = false;

        ruFlag.clear();
        const flagY = 22;
        ruFlag.rect(16, flagY, 27, 6).fill({ color: 0xffffff });
        ruFlag.rect(16, flagY + 6, 27, 6).fill({ color: 0x0039a6 });
        ruFlag.rect(16, flagY + 12, 27, 6).fill({ color: 0xd52b1e });
        ruFlag.rect(16, flagY, 27, 18).stroke({ color: 0x334155, width: 1 });

        uiScore.text = g.score.toString();
        uiScore.x = 16 + 27 + 10;
        uiScore.y = 15;

        // 1–21 progress rail at top centre: reached steps lit, current step tall.
        // On a music-synced combo the current step and L# glow amber — the sync
        // debug sign, without a permanent chip anywhere on screen.
        const syncAge = gameNow() - syncFlashAtRef.current;
        const syncFlash = syncFlashAtRef.current > 0 && syncAge < 420 ? 1 - syncAge / 420 : 0;
        levelBar.clear();
        const stepW = 3, stepGap = 1;
        const railW = 21 * stepW + 20 * stepGap;
        const railX = (w - railW) / 2;
        const hardMode = g.mode === 'hard';
        const modeColor = hardMode ? 0xf87171 : 0x4ade80;
        const reachedColor = hardMode ? 0xfb7185 : 0x86efac;
        for (let i = 0; i < 21; i++) {
          const n = i + 1;
          const on = n <= g.wave;
          const current = n === g.wave;
          levelBar.rect(railX + i * (stepW + stepGap), current ? 18 : 21,
            stepW, current ? 10 : 4)
            .fill({ color: current ? (syncFlash > 0 ? 0xfbbf24 : modeColor) : on ? reachedColor : 0x475569, alpha: on ? 1 : 0.45 });
        }
        // The 21 steps show the campaign; this thin bar shows how far through
        // the current wave you are (kills out of that wave's targets).
        const waveProgress = clamp(g.waveKills / Math.max(1, g.waveTargets), 0, 1);
        levelBar.rect(railX, 32, railW, 2).fill({ color: 0x334155, alpha: 0.7 });
        levelBar.rect(railX, 32, Math.max(1, railW * waveProgress), 2)
          .fill({ color: waveProgress >= 1 ? 0x4ade80 : 0xffdd00 });
        // Small L# readout just left of the rail.
        const label = `${TRANSLATIONS[g.currentLang].wave} ${g.wave}`;
        if (levelLabel.text !== label) levelLabel.text = label;
        levelLabel.x = railX - levelLabel.width - 6;
        levelLabel.y = 17;
        levelLabel.scale.set(1 + syncFlash * 0.25);
        const labelFill = syncFlash > 0.05 ? 0xfbbf24 : modeColor;
        if (levelLabel.style.fill !== labelFill) levelLabel.style.fill = labelFill;

        const shownTier = tierRef.current;
        adminTierText.visible = adminUnlockedRef.current && shownTier > 0;
        if (adminTierText.visible) {
          adminTierText.text = `⚙ TIER ${shownTier} · ×${tierSpeed(shownTier).toFixed(2)}`;
          adminTierText.x = 16;
          adminTierText.y = 46;
        }

        if (Math.floor(g.ammo) <= 5 && Math.floor(g.ammo) > 0) uiAmmo.style.fill = 0xef4444;
        else uiAmmo.style.fill = 0xffdd00;
        uiAmmo.text = Math.floor(g.ammo).toString();
        uiAmmo.x = w - uiAmmo.width - 16;
        uiAmmo.y = 22;
        bulletIcon.x = uiAmmo.x - bulletIcon.width - 8;
        bulletIcon.y = 22 + uiAmmo.height / 2;

        if (Math.floor(g.ammo) === 0) {
          outOfAmmoText.visible = true;
          outOfAmmoText.style.fontSize = 14;
          outOfAmmoText.text = TRANSLATIONS[g.currentLang].outOfAmmo;
          outOfAmmoText.x = w - outOfAmmoText.width - 16;
          outOfAmmoText.y = 52;
        } else {
          outOfAmmoText.visible = false;
        }

        // Compact warning on the counter, not a banner over the explosions.
        lowAmmoPill.clear();
        lowAmmoText.visible = false;
        if (Math.floor(g.ammo) <= 5 && g.lowAmmoTimer > 0) {
          const pulse = 0.6 + 0.4 * Math.sin(Date.now() / 200);
          const pillW = 74, pillH = 16;
          const pillX = w - pillW - 16, pillY = 50;
          lowAmmoPill.roundRect(pillX, pillY, pillW, pillH, pillH / 2)
            .fill({ color: 0xef4444, alpha: 0.22 * pulse })
            .stroke({ color: 0xef4444, alpha: pulse, width: 1 });
          lowAmmoText.visible = true;
          lowAmmoText.style.fontSize = 11;
          lowAmmoText.text = TRANSLATIONS[g.currentLang].lowAmmo;
          lowAmmoText.alpha = pulse;
          lowAmmoText.x = pillX + (pillW - lowAmmoText.width) / 2;
          lowAmmoText.y = pillY + 3;
        }

        threatHalo.clear();
        waveEdge.clear();
        if (g.waveFlashTimer > 0) {
          const a = Math.min(1, g.waveFlashTimer / 600);
          const kind = g.threatKind;
          const tx = TRANSLATIONS[g.currentLang];
          const elapsedWave = gameNow() - g.waveFlashStart;

          // WAVE n sits high on the screen, clear of the explosions below.
          const chars = ['W', 'A', 'V', 'E', String(g.wave)];
          const glyphs = waveGlyphs.map(x => x.t);
          glyphs.forEach((t, i) => {
            t.text = chars[i];
            t.visible = true;
            t.alpha = a;
            t.y = kind ? 70 : 76;
          });
          const spacing = 5;
          const totalW = glyphs.reduce((s, t) => s + t.width, 0) + spacing * (glyphs.length - 1);
          let gx = (w - totalW) / 2;
          glyphs.forEach((t, i) => {
            const m = waveGlyphs[i].m;
            t.x = gx;
            gx += t.width + spacing;
            const p = Math.min(1, Math.max(0, (elapsedWave - i * 80) / 260));
            const fillH = t.height * p;
            m.clear();
            if (fillH > 0) {
              m.rect(t.x, t.y + t.height - fillH, t.width, fillH).fill(0xffffff);
              if (p < 1) waveEdge.rect(t.x, t.y + t.height - fillH, t.width, 2)
                .fill({ color: 0x22d3ee, alpha: a });
            }
          });

          waveSub.visible = true;
          waveSub.alpha = g.wave === 1 && !kind ? 1 : a;
          waveSub.style.wordWrapWidth = Math.max(120, w - 40);
          waveSub.x = (w - waveSub.width) / 2;
          waveSub.y = h / 2 + (kind ? 78 : 12);

          threatSprite.visible = !!kind;
          if (kind) {
            // The same sprite that flies, scaled and tinted exactly as in play.
            const spec = DRONES[kind];
            const pulse = 0.85 + 0.15 * Math.sin(Date.now() / 150);
            threatSprite.texture = textureForKind(kind);
            threatSprite.tint = spec.tint;
            threatSprite.scale.set(artScale(kind, 1.6 * Math.min(spec.scale, 1.4) * pulse));
            threatSprite.x = w / 2; threatSprite.y = h / 2 - 18;
            threatSprite.rotation = kind === 'aviation' ? -Math.PI / 2 : 0;
            threatSprite.alpha = a;
            const haloR = 34 + 18 * Math.min(spec.scale, 1.4);
            threatHalo.circle(w / 2, h / 2 - 18, haloR * pulse)
              .stroke({ color: spec.tint, width: 3, alpha: a * 0.85 });
            threatHalo.circle(w / 2, h / 2 - 18, haloR + 14)
              .stroke({ color: 0xffffff, width: 1, alpha: a * 0.28 });
            const nameKey = `drone${kind[0].toUpperCase()}${kind.slice(1)}`;
            const name = (tx as unknown as Record<string, string>)[nameKey] || kind;
            waveSub.text = `${tx.newThreat}\n${name}`;
          } else if (g.wave === 1) {
            waveSub.text = tx.tapDroneToSaveCity;
          } else {
            // "WAVE 2" is already the big banner — the subtitle escalates.
            waveSub.text = (tx.waveWarnings[Math.min(g.wave, 21) - 1] || '').toUpperCase();
          }
        } else {
          for (const gl of waveGlyphs) { gl.t.visible = false; gl.m.clear(); }
          // Wave 1's two-line hint stays up while the guide is active instead
          // of blinking out with the banner — it is still teaching the lead.
          const showHint = g.wave === 1 && g.tutorialStreak < 3 && !g.threatKind;
          waveSub.visible = showHint;
          if (showHint) {
            waveSub.alpha = 1;
            waveSub.text = TRANSLATIONS[g.currentLang].tapDroneToSaveCity;
            waveSub.style.wordWrapWidth = Math.max(120, w - 40);
            waveSub.x = (w - waveSub.width) / 2;
            waveSub.y = h / 2 + 12;
          }
          threatSprite.visible = false;
        }

        // Fine-aim reticle. Zero tilt means it sits exactly under the pointer,
        // so basic-mouse play is unchanged; tilt shifts it visibly.
        reticle.clear();
        if (gameStateRef.current === 'playing' && !pausedRef.current && pointerRef.current.active) {
          const rx = clamp(pointerRef.current.x + aimOffsetRef.current.x, 0, w);
          const ry = clamp(pointerRef.current.y + aimOffsetRef.current.y, 0, h);
          const tilted = Math.abs(aimOffsetRef.current.x) > 1;
          const color = tilted ? 0xfbbf24 : 0x22d3ee;
          reticle.circle(rx, ry, 6).stroke({ color, width: 1, alpha: 0.75 });
          reticle.moveTo(rx - 12, ry).lineTo(rx - 8, ry)
            .moveTo(rx + 8, ry).lineTo(rx + 12, ry)
            .moveTo(rx, ry - 12).lineTo(rx, ry - 8)
            .moveTo(rx, ry + 8).lineTo(rx, ry + 12)
            .stroke({ color, width: 1, alpha: 0.55 });
        }

        // Guided helper: a small pulsing ring at the lead point. It disappears
        // for good after three assisted kills in a row.
        helperRing.clear();
        if (g.helperCircle && gameStateRef.current === 'playing' && !pausedRef.current) {
          const hx = g.helperCircle.x, hy = g.helperCircle.y;
          const pulse = 0.85 + 0.15 * Math.sin(gameNow() / 170);
          helperRing.circle(hx, hy, 19 * pulse).stroke({ color: 0x22d3ee, width: 2, alpha: 0.9 });
          helperRing.circle(hx, hy, 3).fill({ color: 0x22d3ee, alpha: 0.95 });
          helperRing.moveTo(hx - 27, hy).lineTo(hx - 22, hy)
            .moveTo(hx + 22, hy).lineTo(hx + 27, hy)
            .moveTo(hx, hy - 27).lineTo(hx, hy - 22)
            .moveTo(hx, hy + 22).lineTo(hx, hy + 27)
            .stroke({ color: 0x22d3ee, width: 1, alpha: 0.6 });
        }

        // Chunky arcade segments instead of a translucent wash: the Ukrainian
        // flag drains one block at a time, so damage reads at a glance.
        const barY = h - 60;
        const health = clamp(g.health / 100, 0, 1);
        const blocks = 20;
        const gap = 2;
        const bw = (w - gap * (blocks - 1)) / blocks;
        const lit = Math.round(health * blocks);
        uiHealthBar.clear();
        uiHealthBar.rect(0, barY, w, 60).fill({ color: 0x0f172a, alpha: 0.55 });
        for (let i = 0; i < blocks; i++) {
          const x = i * (bw + gap);
          const on = i < lit;
          uiHealthBar.rect(x, barY + 3, bw, 26).fill({ color: 0x0057b7, alpha: on ? 0.92 : 0.16 });
          uiHealthBar.rect(x, barY + 31, bw, 26).fill({ color: 0xffdd00, alpha: on ? 0.92 : 0.16 });
        }
        uiHealthBar.rect(0, barY, w, 2).fill({ color: 0xffffff, alpha: 0.22 });
      };

      app.ticker.add(() => {
        const now = performance.now();
        try {
          if (resumeAtRef.current > 0 && now >= resumeAtRef.current) {
            resumeAtRef.current = 0;
            pausedRef.current = false;
            setPaused(false);
            setPauseFading(false);
          }
          if (!pausedRef.current) {
            // Advance the pausable clock by real elapsed time, capped so a
            // backgrounded tab cannot jump the whole wave forward on return.
            const realDt = Math.min(100, Math.max(0, now - clockAnchorRef.current));
            const g = game.current;
            // A MiG kill stretches the game clock so the blast plays out.
            const scale = g.slowMoRemaining > 0 ? 0.25 : 1;
            g.slowMoRemaining = Math.max(0, g.slowMoRemaining - realDt);
            gameClockRef.current += realDt * scale;
            updatePhysics(gameNow());
            syncVisuals();
          }
        } catch (err) {
          // A bad texture/GPU state must not silently freeze the canvas while
          // React UI keeps working. Report once and rebuild the renderer.
          if (!crashReported) {
            crashReported = true;
            logHost(`ticker error: ${String(err)}`);
            // Stop the ticker now: a lost context makes the loop throw every
            // frame, and a destroyed object (_position null) must not be ticked.
            if (app?.ticker) { try { app.ticker.stop(); } catch {} }
            window.dispatchEvent(new CustomEvent('odesa:gpu-crash'));
          }
        }
        clockAnchorRef.current = now;
      });
      app.ticker.maxFPS = 60;
      clockAnchorRef.current = performance.now();
      game.current.lastTime = gameNow();

      // A fresh app is up — clear the restoring overlay from the lost context.
      if (recoveringRef.current) {
        recoveringRef.current = false;
        setRecovering(false);
      }

    })().catch((err) => {
      // Any throw during setup must not leave the "Restoring…" overlay stuck
      // over a dead canvas. Clear it so the React UI (pause/quit) still works.
      logHost(`renderer setup error: ${String(err)}`);
      recoveringRef.current = false;
      setRecovering(false);
    });

    return () => {
      isDestroyed = true;
      gunSpriteRef.current = null;
      removeContextLost?.();
      removeContextLost = null;
      removeContextMenu?.();
      removeContextMenu = null;
      removeMouseExtras?.();
      removeMouseExtras = null;
      recoveringRef.current = false;
      setRecovering(false);
      try { blastRenderer?.destroy(); } catch {}
      blastRenderer = null;
      if (app.renderer) {
        try { app.destroy(true, { children: true }); } catch {}
      }
      enemyPoolRef.current = null;
      missilePoolRef.current = null;
      missileSpritePoolRef.current = null;
      textPoolRef.current = null;
    };
  }, [gameState, pixiVersion]);

  return (
    <div className="absolute inset-0 flex justify-center bg-black touch-none select-none">
      {!isReady && <LoadingTrident className="absolute inset-0 bg-slate-900" />}
      {isReady && (
        <div ref={containerRef} className="relative w-full max-w-[430px] h-full overflow-hidden bg-slate-900 shadow-2xl">
          <AnimatePresence initial={false}>
            {gameState === 'menu' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/80 backdrop-blur-sm z-10 px-4">
                <div className="absolute bottom-2 left-3 font-mono text-[8px] text-slate-600">{APP_VERSION}</div>
                <div className="bg-slate-800 border-2 border-blue-500 rounded-2xl p-6 max-w-sm w-full text-center shadow-[0_0_40px_rgba(59,130,246,0.3)]">
                <h1 className="text-4xl font-extrabold tracking-tight uppercase mb-1 flex items-baseline justify-center gap-2">
                  <span className="retro-glow">{lang === 'uk' ? 'РЕТРО' : 'RETRO'}</span>
                  <span className="text-red-500 drop-shadow-[0_0_10px_rgba(239,68,68,0.8)]">РУС</span>
                </h1>
                <div className="mb-4">
                  <div ref={packRowRef} className="flex justify-center gap-1.5">
                    {ICON_PACKS.map(pack => (
                      <button key={pack} aria-label={`${pack} threat art`} title={pack}
                        onClick={() => {
                          setIconPack(pack);
                          try { localStorage.setItem('drones_icon_pack', pack); } catch {}
                        }}
                        className={`flex h-9 w-9 items-center justify-center rounded-lg border-2 transition-colors ${
                          iconPack === pack
                            ? 'border-cyan-300 bg-slate-900 shadow-[0_0_10px_rgba(34,211,238,0.5)]'
                            : 'border-slate-700 bg-slate-900/70 hover:border-slate-500'
                        }`}>
                        <img src={threatArtUrl('basic', pack)} alt="" className="h-6 w-6 object-contain" />
                      </button>
                    ))}
                  </div>
                </div>
                {challenge && (
                  <div className="mb-2 w-full rounded-lg border border-cyan-400/40 bg-cyan-950/40 px-3 py-1.5 text-center font-mono text-[10px] font-bold tracking-wide text-cyan-200">
                    {lang === 'uk'
                      ? `Бий рекорд ${challenge.by}: ${challenge.score} · хвиля ${challenge.wave}`
                      : `Beat ${challenge.by}'s ${challenge.score} · wave ${challenge.wave}`}
                  </div>
                )}
                <div className="w-full mb-5">
                  {/* Wave selector: an actual slider with a numbered handle. */}
                  {maxLevel > 1 && (
                    <div className="mb-1.5 font-mono text-[9px] font-bold uppercase tracking-widest text-slate-400">
                      {lang === 'uk' ? 'Тягни, щоб обрати хвилю' : 'Drag to choose wave'}
                    </div>
                  )}
                  <div ref={railRef} role="slider" tabIndex={0}
                    aria-label={t.campaign} aria-valuemin={1} aria-valuemax={maxLevel}
                    aria-valuenow={selectedLevel} aria-valuetext={`Wave ${selectedLevel}`}
                    onPointerDown={onRailDown} onPointerMove={onRailMove}
                    onPointerUp={onRailUp} onPointerCancel={onRailUp} onKeyDown={onRailKey}
                    className="relative h-9 touch-none select-none rounded-lg border border-slate-600 bg-slate-900/70 px-2 cursor-pointer outline-none focus-visible:border-cyan-300">
                    <div className="absolute inset-x-2 top-1/2 flex -translate-y-1/2 items-center gap-[2px]">
                      {Array.from({ length: 21 }, (_, i) => i + 1).map(n => (
                        <div key={n} className={`h-2 flex-1 rounded-sm ${
                          n <= selectedLevel ? 'bg-yellow-400/90'
                            : n <= maxLevel ? 'bg-slate-500'
                            : 'bg-slate-700/60'
                        }`} />
                      ))}
                    </div>
                    <div className="rail-thumb pointer-events-none absolute top-1/2"
                      style={{
                        left: `calc(0.5rem + (100% - 1rem) * ${(selectedLevel - 0.5) / 21})`,
                        animation: maxLevel > 1 ? undefined : 'none',
                      }}>
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg border-2 border-cyan-300 bg-slate-950 font-mono text-sm font-black text-cyan-200 shadow-[0_0_14px_rgba(34,211,238,0.7)]">
                        {selectedLevel}
                      </div>
                    </div>
                  </div>
                  <div className="mt-1 flex justify-between font-mono text-[8px] text-slate-500">
                    <span>1</span><span>5</span><span>10</span><span>15</span><span>21</span>
                  </div>
                  <div className="mt-3 flex items-end justify-between gap-2">
                    <div className="flex flex-col">
                      <span className="font-mono text-sm font-black text-cyan-300">WAVE {selectedLevel}</span>
                    </div>
                    <div className="flex flex-col items-end">
                      <span className="text-[9px] font-bold uppercase tracking-widest text-slate-500">Best</span>
                      <span className="font-mono text-3xl font-black leading-none text-yellow-300">{bestByLevel[selectedLevel] || 0}</span>
                    </div>
                  </div>
                  {/* The list follows the wave you're about to play: picking a
                      new level enables exactly the threats it can contain. */}
                    <div className="mt-3 grid grid-cols-2 gap-x-2 gap-y-0.5 text-left">
                      {(Object.keys(DRONES) as DroneKind[]).map(kind => {
                        const spec = DRONES[kind];
                        const unlocked = spec.minWave <= selectedLevel;
                        const key = `drone${kind[0].toUpperCase()}${kind.slice(1)}`;
                        const label = unlocked
                          ? ((t as unknown as Record<string, string>)[key] || kind)
                          : '???';
                        const tint = `#${spec.tint.toString(16).padStart(6, '0')}`;
                        return <div key={kind}
                          className={`flex items-center gap-1 font-mono text-[9px] ${unlocked ? 'text-slate-300' : 'text-slate-600'}`}
                          style={{ opacity: unlocked ? 1 : 0.12 }}>
                          {threatPic(kind, unlocked)}
                          <span className="max-w-[130px] truncate" style={unlocked ? { color: tint } : undefined}>{label}</span>
                          {(kind === 'swooper' || kind === 'ballistic') && (
                            <Zap className={`h-3 w-3 shrink-0 ${unlocked ? 'text-yellow-300' : 'text-slate-600'}`} />
                          )}
                        </div>;
                      })}
                    </div>
                </div>
                {adminUnlocked && (
                  <div className="mb-5 rounded-xl border border-cyan-500/50 bg-cyan-950/40 px-3 py-2">
                    <div className="text-[10px] font-black uppercase tracking-widest text-cyan-300 mb-2">
                      {t.adminMode} · {t.tier} {tier}/{MAX_TIER} · ×{tierSpeed(tier).toFixed(2)}
                    </div>
                    <div className="flex justify-center gap-2">
                      <button aria-label="decrease difficulty" onClick={() => bumpTier(-1)} className="w-12 h-9 rounded-lg bg-slate-800 border border-slate-600 text-xl font-black text-white active:scale-95 disabled:opacity-30" disabled={tier === 0}>−</button>
                      <button aria-label="increase difficulty" onClick={() => bumpTier(1)} className="w-12 h-9 rounded-lg bg-cyan-800 border border-cyan-500 text-xl font-black text-white active:scale-95 disabled:opacity-30" disabled={tier === MAX_TIER}>+</button>
                    </div>
                  </div>
                )}
                <div className="mt-3 flex items-stretch gap-2">
                  <div ref={difficultyRowRef} className="flex w-14 shrink-0 flex-col gap-1">
                    <button aria-label="easy mode" onClick={() => setDifficulty('easy')} className={`h-6 rounded-md border text-[8px] font-black uppercase tracking-wider transition-colors ${difficulty === 'easy' ? 'bg-green-600 border-green-300 text-white' : 'bg-slate-800 border-slate-600 text-slate-400'}`}>
                      {t.easyShort}
                    </button>
                    <button aria-label="hard mode" onClick={() => setDifficulty('hard')} className={`h-6 rounded-md border text-[8px] font-black uppercase tracking-wider transition-colors ${difficulty === 'hard' ? 'bg-red-700 border-red-300 text-white' : 'bg-slate-800 border-slate-600 text-slate-400'}`}>
                      {t.hardShort}
                    </button>
                  </div>
                  <button onClick={startGame} className="group relative flex flex-1 items-center justify-center overflow-hidden rounded-xl font-black py-3 px-6 text-xl hover:scale-[1.02] active:scale-95 transition-transform shadow-lg border-2 border-slate-700 hover:border-slate-500">
                    <div className="absolute inset-0 flex flex-col z-0"><div className="flex-1 bg-[#0057b7]"></div><div className="flex-1 bg-[#FFDD00]"></div></div>
                    <div className="relative z-10 flex items-center justify-center gap-3 text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)]">
                      <Play className="w-6 h-6 fill-current" /><span>{t.engage}</span>
                    </div>
                  </button>
                </div>
                {splashItems.length > 0 && (
                  <div className="mt-4 flex gap-1.5 overflow-x-auto px-1 py-1 max-w-full" style={{ scrollbarWidth: 'none' }}>
                    {splashItems.map((item: any) => (
                      <button
                        key={item.id}
                        onClick={() => window.Odesa?.toggleSplashItem?.(item.id)}
                        className={`flex-shrink-0 px-2 py-1 rounded-lg text-[9px] font-bold uppercase tracking-wider transition-all ${
                          item.visible !== false
                            ? 'bg-blue-500/30 text-blue-200'
                            : 'bg-slate-700/50 text-slate-500 grayscale'
                        }`}
                      >
                        {item.icon} {item.name}
                      </button>
                    ))}
                  </div>
                )}
                <a href="https://odesaplay.com.ua/other_apps/portfolio/" target="_blank" rel="noopener noreferrer"
                  aria-label="Open Presaince portfolio"
                  className="mt-4 flex items-center justify-center gap-1 whitespace-nowrap text-[9px] font-bold uppercase tracking-widest text-slate-500">
                  <span>Made by</span>
                  <span className="brand-gradient brand-glow text-sm font-extrabold tracking-tight normal-case">Presaince</span>
                </a>
              </div>
            </motion.div>
          )}
          </AnimatePresence>
          {iconsFlying && gameState === 'playing' && !paused && (
            <div className="hint-in-place pointer-events-none absolute right-2 top-[70px] z-[65] flex items-center gap-2">
              {/* Same glyphs and state colours as the hub's header toggles. */}
              <div className={`p-1.5 rounded-full flex items-center justify-center ${
                sfxOn ? 'text-[var(--text-success)] bg-[var(--text-success)]/10'
                  : 'text-[var(--text-error)] bg-[var(--text-error)]/10'}`}>
                {sfxOn ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
              </div>
              <div className={`p-1.5 rounded-full flex items-center justify-center ${
                musicOn ? 'text-[var(--text-success)] bg-[var(--text-success)]/10'
                  : 'text-[var(--text-error)] bg-[var(--text-error)]/10'}`}>
                <Music className="w-5 h-5" />
              </div>
            </div>
          )}
          {gameState === 'playing' && !paused && (
            <button aria-label="pause" onClick={e => { e.stopPropagation(); pauseGame(); }}
              className="absolute left-2 bottom-3 z-50 w-10 h-10 rounded-lg bg-slate-900/25 border border-cyan-500/20 text-cyan-200/35 font-black text-sm active:scale-95 hover:bg-slate-900/45 hover:text-cyan-100/70 active:bg-slate-900/70 active:text-cyan-100">
              II
            </button>
          )}
          {paused && (
            <div onClick={resumeByTap}
              className={`absolute inset-0 z-[60] bg-black/60 backdrop-blur-sm flex items-center justify-center pointer-events-auto cursor-pointer ${pauseFading ? 'pause-fade-out' : ''}`}>
              <div className="flex flex-col items-center gap-3">
                <div className="text-white text-2xl sm:text-3xl font-black tracking-wide drop-shadow-lg select-none">
                  {t.ceasefire}
                </div>
                <div className="font-mono text-[10px] uppercase tracking-widest text-cyan-300">
                  {t.peaceTalks} · {FINE_POINTER ? 'space or tap to resume' : 'tap to resume'}
                </div>
              </div>
            </div>
          )}
          {fullscreenToast && gameState === 'playing' && !paused && (
            <div className="absolute bottom-24 left-1/2 -translate-x-1/2 z-[70] rounded-lg border border-cyan-500/60 bg-slate-900/90 px-3 py-2">
              <button onClick={() => {
                if (!isFullscreen()) {
                  // Fullscreen the top-level page, not just the game iframe.
                  try {
                    const top = window.parent !== window
                      ? window.parent.document.documentElement : document.documentElement;
                    (top as HTMLElement & { requestFullscreen?: () => void }).requestFullscreen?.();
                  } catch {}
                }
                setFullscreenToast(false);
              }} className="font-mono text-[10px] uppercase tracking-widest text-cyan-200">
                tap for fullscreen
              </button>
            </div>
          )}
          {disruption && gameState === 'playing' && !paused && (
            <div className="pointer-events-none absolute left-1/2 top-[42%] z-[66] flex -translate-x-1/2 flex-col items-center gap-0.5 rounded border border-red-500/60 bg-slate-950/85 px-2 py-1 text-center font-mono uppercase tracking-widest shadow-[0_0_14px_rgba(239,68,68,0.4)]">
              <span className="text-[10px] font-black text-red-300">
                {disruption === 'starlink' ? t.starlinkDown : t.blackout}
              </span>
              <span className="text-4xl font-black leading-none tabular-nums text-red-200 drop-shadow-[0_0_10px_rgba(239,68,68,0.8)]">
                {disruptSeconds}
              </span>
            </div>
          )}
          {(gameState === 'gameover' || gameState === 'win') && (
            <GameEndScreen
              won={gameState === 'win'}
              score={finalScore}
              scoreLabel={t.score}
              shareText={lang === 'uk'
                ? `OdesaPlay RETRO РУС — ${finalScore} очок, хвиля ${endStats?.wave ?? game.current.wave}. Захищай Україну!`
                : `OdesaPlay RETRO РУС — ${finalScore} points, wave ${endStats?.wave ?? game.current.wave}. Defend Ukraine!`}
              shareUrl={`https://odesaplay.com.ua/drones?lang=${lang}&r=${(initials || 'AAA').toUpperCase()}&beat=${finalScore}&w=${endStats?.wave ?? game.current.wave}`}
              shareImageSrc="/games/drones/poster.png"
              shareInitials={(initials || 'AAA').toUpperCase()}
              shareNote={challenge ? (finalScore >= challenge.score
                ? (lang === 'uk' ? `Рекорд ${challenge.by} побито!` : `Beat ${challenge.by}'s record!`)
                : (lang === 'uk' ? `Рекорд ${challenge.by}: ${challenge.score}` : `Target ${challenge.by}: ${challenge.score}`)) : undefined}
              shareWave={endStats?.wave ?? game.current.wave}
              scoreSuffix={<span>{t.wave} {endStats?.wave ?? game.current.wave}</span>}
              title={{ win: t.winTitle, lose: t.baseDestroyed }}
              subtitle={gameState === 'win' ? t.winSub : undefined}
              onPlayAgain={startGame}
              secondaryLabel={gameState === 'gameover' && game.current.health > 0 ? t.backToGame : undefined}
              onSecondary={returnToGame}
              t={{ playAgain: t.deployAgain, tryAgain: t.deployAgain, quit: t.quit }}
              footer={
                <a href="https://odesaplay.com.ua/oko/" target="_blank" rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-950/50 px-2 py-1 transition-colors hover:border-sky-400/70">
                  <img src="/images/oko-icon.png" alt="Oko" className="h-5 w-5 shrink-0 rounded object-contain" />
                  <span className="text-[9px] font-black uppercase tracking-widest text-sky-200">{t.okoAd}</span>
                  <span className="font-mono text-[9px] font-black text-sky-200">→</span>
                </a>
              }
            >
              <div className="mt-2 flex w-[min(86vw,340px)] flex-col items-center gap-3">
                <div className="flex flex-col items-center gap-0.5">
                  <div className="text-[8px] font-bold uppercase tracking-widest text-slate-400">
                    {t.initialsHint}
                  </div>
                  <div className="flex gap-1">
                    {[0, 1, 2].map(i => (
                      <div key={i}
                        ref={el => { initialRefs.current[i] = el; }}
                        tabIndex={0}
                        data-letter={i}
                        onKeyDown={e => {
                          if (typeInitial(i, e.key)) { e.preventDefault(); e.stopPropagation(); }
                        }}
                        onFocus={() => setActiveInitial(i)}
                        onClick={() => {
                          // A tap cycles this letter (A → B → C…), same as the
                          // wheel. A swipe already changed it, so skip that tap.
                          if (initialTapMovedRef.current) { initialTapMovedRef.current = false; return; }
                          cycleInitial(i, 1);
                        }}
                        onWheel={e => { setActiveInitial(i); cycleInitial(i, e.deltaY > 0 ? -1 : 1); }}
                        onPointerDown={e => {
                          setActiveInitial(i);
                          e.currentTarget.focus();
                          initialDragRef.current = { index: i, lastY: e.clientY, moved: false };
                          e.currentTarget.setPointerCapture(e.pointerId);
                        }}
                        onPointerMove={e => {
                          const drag = initialDragRef.current;
                          if (!drag || drag.index !== i) return;
                          const steps = Math.trunc((drag.lastY - e.clientY) / 12);
                          if (steps !== 0) {
                            drag.moved = true;
                            initialTapMovedRef.current = true;
                            cycleInitial(i, steps);
                            drag.lastY -= steps * 12;
                          }
                        }}
                        onPointerUp={() => { initialDragRef.current = null; }}
                        onPointerCancel={() => { initialDragRef.current = null; }}
                        className={`flex h-9 w-8 touch-none select-none items-center justify-center rounded border-2 bg-slate-900 font-mono text-xl font-black outline-none transition-colors ${
                          activeInitial === i
                            ? 'border-cyan-300 text-cyan-200 shadow-[0_0_10px_rgba(34,211,238,0.6)]'
                            : 'border-yellow-400 text-yellow-300 hover:border-cyan-200'
                        }`}
                      >{initials[i] || 'A'}</div>
                    ))}
                  </div>
                  {challenge && (
                    <div className={`mt-2 w-full rounded-lg border px-2 py-1 font-mono text-[10px] font-bold tracking-wide ${
                      finalScore >= challenge.score
                        ? 'border-cyan-400/50 bg-cyan-950/40 text-cyan-200'
                        : 'border-slate-600 bg-slate-900/60 text-slate-300'
                    }`}>
                      {finalScore >= challenge.score
                        ? (lang === 'uk' ? `Рекорд ${challenge.by} побито!` : `Beat ${challenge.by}'s record!`)
                        : (lang === 'uk' ? `Рекорд ${challenge.by}: ${challenge.score}` : `Target ${challenge.by}: ${challenge.score}`)}
                    </div>
                  )}
                </div>
                {endStats && (
                  <div className="w-full">
                    {/* Campaign rail: how far this run actually got. */}
                    <div className="flex items-end gap-[2px]">
                      {Array.from({ length: 21 }, (_, i) => i + 1).map(n => (
                        <div key={n} className={`h-2 flex-1 rounded-sm ${
                          n <= endStats.wave
                            ? (n === endStats.wave
                              ? 'bg-cyan-300 shadow-[0_0_8px_rgba(34,211,238,0.8)]'
                              : 'bg-yellow-400/80')
                            : 'bg-slate-700'
                        }`} />
                      ))}
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 font-mono text-[11px] text-slate-300">
                      <span><b className="text-yellow-300">{endStats.kills}</b> {t.statKills}</span>
                      <span><b className="text-yellow-300">×{endStats.combo}</b> {t.statCombo}</span>
                      <span><b className="text-yellow-300">{endStats.leaks}</b> {t.statHits}</span>
                      <span><b className="text-yellow-300">
                        {Math.floor(endStats.seconds / 60)}:{String(endStats.seconds % 60).padStart(2, '0')}
                      </b> {t.statTime}</span>
                      <span><b className="text-yellow-300">{Math.round(endStats.accuracy * 100)}%</b> {t.statAcc}</span>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
                      {(Object.keys(endStats.byKind) as DroneKind[])
                        .filter(k => endStats.byKind[k].seen > 0)
                        .map(k => {
                          const st = endStats.byKind[k];
                          const pct = Math.round((st.kills / Math.max(1, st.seen)) * 100);
                          const key = `drone${k[0].toUpperCase()}${k.slice(1)}`;
                          const label = (t as unknown as Record<string, string>)[key] || k;
                          return (
                            <div key={k} className="flex w-16 flex-col gap-1" title={`${label} · ${st.kills}/${st.seen}`}>
                              <div className="flex items-center justify-between gap-1">
                                <img src={threatArtUrl(k, iconPack)} alt={label} className="h-7 w-7 shrink-0 object-contain" style={k === 'aviation' ? { transform: 'rotate(-90deg)' } : undefined} />
                                <span className="font-mono text-sm font-black leading-none text-slate-100">{pct}%</span>
                              </div>
                              <div className="h-1 overflow-hidden rounded bg-slate-700">
                                <div className="h-full rounded bg-cyan-300" style={{ width: `${pct}%` }} />
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                )}
              </div>
            </GameEndScreen>
          )}
        </div>
      )}
      {recovering && (
        <div className="absolute inset-0 z-50 bg-slate-900">
          <LoadingTrident text="Restoring..." />
        </div>
      )}
    </div>
  );
}
