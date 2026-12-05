import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Play, Volume2, VolumeX, Music, BarChart3, X, Loader2 } from 'lucide-react';
import GameEndScreen from '../GameEndScreen';
import { TRANSLATIONS, Lang } from './translations';
import { motion, AnimatePresence } from 'motion/react';
import { getAudioContext, resumeAudioContext, registerSoundPauser, unregisterSoundPauser } from '../../utils/audioContext';
import { CheatWatch, isCheat } from './anticheat';
import { loadRuns, saveRun, isOutlier, recentRuns, RunRecord } from './history';
import EndStats from './EndStats';
import { beginTiming, finishTiming, markWave, pauseTiming, resumeTiming, type RunClock } from './timing';import BreathBreak from './BreathBreak';
import InstallHint from './InstallHint';
import { setObserver } from './engine/bake/nebula';
import { loadComfort, saveComfort } from './skill';
import { armReminder, clearReminder, readReminder, reminderDue } from './reminder';
import { cachedCity, cachedLocation } from './city';
import { threatUrl } from './threatArt';
import {
  DRONES, MAX_WAVE, SKILL_WINDOW_MS, buildManifest, ammoForWave, leakPenalty, skillPressure,
  difficultyFor, waveNewTypes, removeDead,
  type DroneKind, type DroneSpec, type Mode, type PerfEvent,
} from './rules';
import { isDebug, debugProbe, debugPatch } from './debug';
import type {
  EnemyView, MissileView, ParticleView, BlastView as EngineBlastView, TextView, SpawnPulseView,
} from './engine/types';

// Injected by vite.config: the version the player sees is package.json's, and
// every build carries its own id so a stale tab can ask for the new one.
declare const __APP_VERSION__: string;
declare const __BUILD_ID__: string;
const APP_VERSION = `v${__APP_VERSION__}`;

// The footer's right quarter is the pause control. A finger has to hold it, so
// the taps of a firefight (which land on the health bar) never stop the game.
const FOOTER_PAUSE_H = 62;
const FOOTER_PAUSE_X = 0.75;

// Same-origin host keeps a short console trail; the iframe writes into it.
const logHost = (message: string) => {
  try { (window.parent as any).__odesaConsole?.push(message); } catch {}
};

// The real truck art (truck-bare.png is truck.png with its painted gun removed)
// plus the separate gun.png, which pivots toward the last shot. Numbers are in
// source-image pixels.
const TRUCK_SCALE = 0.21;
const TRUCK_BOTTOM_GAP = 60;
const TRUCK_IMG_H = 265;
const WHEEL_RADIUS = 44;
// How long the world takes to reach full speed after a pause. Chosen by
// playing both ends; it is not a dial any more, so it is not in the panel.
const RESUME_RAMP_MS = 1200;
const TRUCK_DRIVE_SPEED = 520;
const TRUCK_BODY_W = 534 * TRUCK_SCALE;
const MUZZLE_DIST = 30;
// Pintle mount on the bed rail: source x 140, y 96 on the 534x265 body. The rig
// mirrors when it drives the other way, so the pivot has to mirror with it —
// unmirrored, the muzzle sat on the cab and shots left through the windscreen.
const gunPivotAt = (w: number, h: number, offsetX = 0, face = 1) => ({
  x: w / 2 - (534 * TRUCK_SCALE) / 2 + (face < 0 ? 534 - 140 : 140) * TRUCK_SCALE + offsetX,
  y: h - TRUCK_BOTTOM_GAP - TRUCK_IMG_H * TRUCK_SCALE + 96 * TRUCK_SCALE,
});

// A fine pointer means a real keyboard is likely. Touch devices get tap-only
// instructions; desktop gets space with a note that tapping works too.
const FINE_POINTER = typeof window !== 'undefined'
  && !!(window.matchMedia && window.matchMedia('(pointer: fine)').matches);
import LoadingTrident from '../../components/LoadingTrident';
import { paletteFor, styleForKind, blastMs, type Blast } from './blastStyle';
import { Engine } from './engine';
import { ensureSatellites, ensureStarlink, satelliteOverUkraine, starlinkCountOverUkraine } from './satellites';

// The Starlink mark is the supplied logo's X, cropped by the art pass; drawing
// a satellite instead was inventing a brand.
const StarlinkMark = ({ className = '' }: { className?: string }) => (
  <img src="/games/drones/starlink-mark.png" alt="" aria-hidden="true"
    className={className} style={{ filter: 'invert(1) contrast(1.15)' }} />
);

// A satellite the eye can name. To scale it would be one pixel and the sky
// would look empty; the game already hangs missiles in the air, so a drawn
// body and two panels are the honest cartoon of the thing.
const SatGlyph = ({ width = 36, tint = '#dbeafe' }: { width?: number; tint?: string }) => (  <svg width={width} height={width * 0.55} viewBox="0 0 40 22" fill="none" aria-hidden="true"
    className="block drop-shadow-[0_0_10px_rgba(191,219,254,0.55)]">
    <g stroke={tint} strokeWidth="0.9" strokeLinejoin="round">
      {/* Two wings, four cells each: the shape that says "satellite" at 36 px. */}
      <rect x="0.6" y="6.4" width="13.2" height="9.2" rx="0.6" fill={tint} fillOpacity="0.4" />
      <path d="M3.9 6.4v9.2M7.2 6.4v9.2M10.5 6.4v9.2" strokeOpacity="0.6" strokeWidth="0.5" />
      <rect x="26.2" y="6.4" width="13.2" height="9.2" rx="0.6" fill={tint} fillOpacity="0.4" />
      <path d="M29.5 6.4v9.2M32.8 6.4v9.2M36.1 6.4v9.2" strokeOpacity="0.6" strokeWidth="0.5" />
      <path d="M13.8 11h2.4M23.8 11h2.4" strokeOpacity="0.95" />
      <rect x="16.2" y="4.2" width="7.6" height="13.4" rx="1.5" fill={tint} fillOpacity="0.95" />
      {/* The dish looks down at the country it is passing over. */}
      <ellipse cx="20" cy="19" rx="2.7" ry="1.35" fill={tint} fillOpacity="0.5" strokeOpacity="0.95" />
      <path d="M20 17.8v0.9" strokeOpacity="0.95" strokeWidth="0.8" />
    </g>
  </svg>
);

// The sky labels say where a pass is with the flag, not with a caption: less
// text over the scene, and the same tricolour the HUD already carries.
const UaFlag = ({ className = '' }: { className?: string }) => (
  <span aria-hidden="true"
    className={`inline-flex h-[9px] w-[14px] shrink-0 flex-col overflow-hidden rounded-[1px] ${className}`}
    style={{ verticalAlign: '-1px' }}>
    <span className="h-1/2 w-full bg-[#0057b7]" />
    <span className="h-1/2 w-full bg-[#ffd700]" />
  </span>
);

// The sky is generated, not downloaded: the constellations are the real ones
// for tonight over Odesa, the satellites are real passes, the stars are seeded
// by the wave. The wait is short, but the line says what is being built.
const SKY_LINES = {
  en: ['reticulating skies', 'finding your constellations', 'locating satellites over Ukraine', 'counting tonight’s stars'],
  uk: ['перепрошиваю небо', 'шукаю твої сузір’я', 'ловлю супутники над Україною', 'рахую сьогоднішні зорі'],
};
const LoadingSky = ({ lang }: { lang: string }) => {
  const lines = lang === 'uk' ? SKY_LINES.uk : SKY_LINES.en;
  // Start somewhere in the list and move every 700 ms: a load that finishes in
  // two seconds should not spend both of them on one line.
  const [line, setLine] = useState(() => Math.floor(Math.random() * lines.length));
  useEffect(() => {
    const id = setInterval(() => setLine(v => (v + 1) % lines.length), 700);
    return () => clearInterval(id);
  }, [lines.length]);
  return <LoadingTrident text={`${lines[line]}…`} />;
};

type GameState = 'menu' | 'playing' | 'gameover' | 'win';
interface ArcadeScore { i: string; s: number; w?: number }
type SkyCard = { x: number; y: number; r: number } & (
  | { kind: 'moon'; illum: number; alt: number; az: number; waxing: boolean }
  | { kind: 'sat'; name: string; altKm: number; periodMin: number; incDeg: number }
  | { kind: 'planet'; key: string; alt: number; az: number; dist: number }
  | { kind: 'const'; names: { en: string; uk: string } }
  | { kind: 'place'; name: string }
);

/** The pause card's spotlight: the sky goes almost black, with a hole and a
 *  thin ring around the one thing being looked at. Shared with the render loop,
 *  which re-aims it at a satellite while the card is open. */
const skySpot = (x: number, y: number, r: number) =>
  `radial-gradient(circle at ${x}px ${y}px, rgba(2,6,23,0.06) 0px, rgba(2,6,23,0.06) ${r + 10}px, rgba(2,6,23,0.93) ${r + 58}px)`;

// Four planets, the ones a person can actually find from a city.
const PLANET_NAMES: Record<string, { en: string; uk: string }> = {
  venus: { en: 'Venus', uk: 'Венера' },
  mars: { en: 'Mars', uk: 'Марс' },
  jupiter: { en: 'Jupiter', uk: 'Юпітер' },
  saturn: { en: 'Saturn', uk: 'Сатурн' },
};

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
type IconPack = 'russian';

const THREAT_ART: Record<DroneKind, string> = {
  basic: 'recon', swooper: 'shahed', weaver: 'fpv',
  // A recon plane is a light scout, not the three-hit heavy: give the heavy
  // slot ordnance art instead of painting a 3-hit label on a recon silhouette.
  swarm: 'shahed', tank: 'ballistic', cruise: 'cruise', fpv: 'fpv',
  ballistic: 'ballistic', kab: 'kab', aviation: 'aviation', diver: 'fpv',
};
const threatArtUrl = (kind: string, pack: string) =>
  threatUrl(pack, THREAT_ART[kind as DroneKind] ?? THREAT_ART.basic);

// The footer's broken power line: a jagged horizontal bolt, split in two so it
// reads as snapped cable rather than a drawn squiggle. Vector, so it stays
// crisp at any density — and alive: the cable flickers and a spark runs along
// it, so the outage announces itself instead of cutting in.
// How long the Starlink failure plays. The outage starts when this ends, so the
// constant is shared: the craft fades, and the portal opens on the same beat.
// Five seconds, not eight: the whole campaign is meant to run in about five
// minutes, and the card is a beat in the wave, not a cutscene in the middle of
// it.
const STARLINK_FALL_MS = 5000;

// The Starlink outage, shown rather than announced. The satellite drifts in and
// slows to a stop, holds while the player reads three short lines, then blinks
// in and out like a dropped connection and fades where it hangs. It never
// leaves the sky: losing the feed is the point, not losing the satellite.
// A bigger, draughtsman's satellite for the outage: two solar wings with cell
// lines, a body with a shadow band, a dish. Vector, so it stays sharp at any
// size and matches the flat sky art — a photographic cut-out would not.
const SatArt = ({ width = 96 }: { width?: number }) => (
  <svg width={width} height={width * (56 / 120)} viewBox="0 0 120 56" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id="satPanel" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#24428e" />
        <stop offset="50%" stopColor="#1d4ed8" />
        <stop offset="100%" stopColor="#0b1a3a" />
      </linearGradient>
      <linearGradient id="satBody" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#e2e8f0" />
        <stop offset="45%" stopColor="#94a3b8" />
        <stop offset="100%" stopColor="#3f4a5c" />
      </linearGradient>
    </defs>
    {[6, 78].map(x => (
      <g key={x}>
        <rect x={x} y={18} width="36" height="20" fill="url(#satPanel)" stroke="#0b1a3a" />
        {[1, 2, 3].map(i => (
          <line key={i} x1={x} y1={18 + i * 5} x2={x + 36} y2={18 + i * 5} stroke="#3b82f6" strokeOpacity="0.35" strokeWidth="0.8" />
        ))}
        <line x1={x + 18} y1={18} x2={x + 18} y2={38} stroke="#3b82f6" strokeOpacity="0.25" strokeWidth="0.8" />
      </g>
    ))}
    <rect x="46" y="14" width="28" height="28" rx="3" fill="url(#satBody)" stroke="#0b1a3a" strokeOpacity="0.6" />
    <rect x="46" y="24" width="28" height="6" fill="#1e293b" opacity="0.55" />
    <path d="M60 14v-5" stroke="#cbd5e1" strokeWidth="1.2" />
    <circle cx="60" cy="7" r="2.6" fill="#f8fafc" />
    <path d="M74 28h9" stroke="#94a3b8" strokeWidth="1.2" />
    <ellipse cx="85" cy="28" rx="4.5" ry="6" fill="none" stroke="#cbd5e1" strokeWidth="1.1" />
  </svg>
);

// Piecewise-linear keyframes: framer's `animate` arrays can only replay from
// the start, so the fall is read as a function of elapsed ms instead.
const kf = (p: number, times: number[], values: number[]) => {
  if (p <= times[0]) return values[0];
  for (let i = 1; i < times.length; i++) {
    if (p <= times[i]) {
      const span = Math.max(1e-6, times[i] - times[i - 1]);
      return values[i - 1] + (values[i] - values[i - 1]) * ((p - times[i - 1]) / span);
    }
  }
  return values[values.length - 1];
};

// The failed Starlink is a cutscene on the wall clock. It has to freeze where
// it is when the player pauses and carry on from there: keyframes could only
// replay it from the left, which read as a second event arriving — that is why
// a pause used to cancel the fall outright.
const SatFall = ({ lines, elapsed }: { lines: string[]; elapsed: () => number }) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const craftRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const iconRef = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const p = Math.min(1, Math.max(0, elapsed() / STARLINK_FALL_MS));
      // Run in from the left, then drift the last few percent: the old
      // ['-22%', '36%', '40%'] at times [0, 0.3, 1] with an ease-out.
      const run = Math.min(1, p / 0.3);
      const left = -22 + 58 * (1 - Math.pow(1 - run, 3)) + 4 * Math.max(0, (p - 0.3) / 0.7);
      if (rootRef.current) rootRef.current.style.left = `${left}%`;
      if (craftRef.current) {
        craftRef.current.style.opacity = String(kf(p,
          [0, 0.62, 0.67, 0.72, 0.77, 0.82, 0.86, 0.89, 0.92, 0.95, 0.98, 1],
          [1, 1, 0.18, 1, 0.12, 1, 0.4, 0.9, 0.15, 0.75, 0.1, 0]));
        const rot = kf(p, [0, 1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6, 1], [0, 0, -3, 2, -2, 1, 0]);
        craftRef.current.style.transform = `rotate(${rot}deg)`;
      }
      if (cardRef.current) {
        cardRef.current.style.opacity = String(kf(p,
          [0, 0.9, 0.93, 0.96, 0.985, 1], [1, 1, 0.35, 1, 0.2, 0]));
      }
      // The logo itself is the blink. It runs on the wall clock so it keeps
      // flashing while the cutscene is frozen under the pause card.
      if (iconRef.current) {
        iconRef.current.style.opacity = String(0.55 + 0.45 * Math.cos(performance.now() / 900 * Math.PI * 2));
      }
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [elapsed]);
  return (
    <div
      ref={rootRef}
      className="pointer-events-none absolute top-[22%] z-[18] flex flex-col items-center will-change-[left]"
      style={{ left: '-22%' }}
    >
      <div className="relative flex flex-col items-center">
        {/* The craft is what glitches; the words stay steady until the end so
            there is always something readable to follow. */}
        <div ref={craftRef} className="relative">
          {/* A red warning haze rather than a red-tinted craft: the fault is in
              the link, not in the paintwork. */}
          <span className="pointer-events-none absolute left-1/2 top-1/2 h-16 w-28 -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-500/12 blur-xl" />
          <SatArt width={96} />
        </div>
        {/* No pulse ring: after the craft fades it left a red circle hanging in
            an empty sky. The logo is the only mark this needs. */}
        <div
          ref={cardRef}
          className="mt-2 flex w-[214px] items-center gap-2 rounded-md border border-red-400/40 bg-slate-950/92 px-2.5 py-1.5"
        >
          {/* The Starlink mark blinking out says the link is gone; the words
              were one line too many. */}
          <span ref={iconRef} className="block shrink-0">
            <StarlinkMark className="h-4 w-auto shrink-0" />
          </span>
          <div className="flex min-w-0 flex-col">
            {lines.map(line => (
              <span key={line} className="font-mono text-[9px] uppercase leading-tight tracking-widest text-slate-300">{line}</span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

// The blackout's cable: a continuous current, not a flicker. More sparks and a
// shorter run as the wave climbs, so wave 19 reads as a grid under load and
// wave 2 as a cable barely alive. The label never changes size around it.
const PowerCurrent = ({ wave }: { wave: number }) => {
  const t = Math.min(1, Math.max(0, (wave - 1) / 20));
  const sparks = 1 + Math.round(t * 3);
  return (
    <span className="power-wire" style={{ ['--pw' as string]: t.toFixed(2) } as React.CSSProperties}>
      <span className="power-line" />
      {Array.from({ length: sparks }, (_, i) => (
        <span key={i} className="power-spark" style={{
          ['--dur' as string]: `${(1.75 - t * 0.85 + i * 0.3).toFixed(2)}s`,
          animationDelay: `${(-i * 0.37).toFixed(2)}s`,
          opacity: 0.55 + t * 0.45,
        } as React.CSSProperties} />
      ))}
    </span>
  );
};

const BoltLine = ({ className = '' }: { className?: string }) => {
  const jitter = (i: number) => {
    const raw = Math.sin(i * 12.9898 + 4.7) * 43758.5453;
    return (raw - Math.floor(raw)) * 2 - 1;
  };
  const seg = (from: number, to: number) => {
    const pts: string[] = [];
    const n = 7;
    for (let k = 0; k <= n; k++) {
      const t = from + (to - from) * (k / n);
      const x = t * 120;
      const edge = k === 0 || k === n;
      pts.push(`${x.toFixed(1)},${(12 + (edge ? 0 : jitter(k + from * 17) * 9.5)).toFixed(1)}`);
    }
    return pts.join(' ');
  };
  return (
    <svg viewBox="0 0 120 24" preserveAspectRatio="none" className={`bolt-line ${className}`} aria-hidden="true">
      {[seg(0, 0.47), seg(0.53, 1)].map((pts, i) => (
        <g key={i}>
          <polyline className="bolt-glow" points={pts} fill="none" stroke="#ffb020" strokeOpacity={0.4}
            strokeWidth={5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          <polyline points={pts} fill="none" stroke="#fffbe6"
            strokeWidth={1.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          <polyline className="bolt-spark" points={pts} fill="none" stroke="#ffe9a8"
            strokeWidth={2.6} strokeLinejoin="round" strokeDasharray="12 108" strokeDashoffset="0"
            vectorEffect="non-scaling-stroke" />
        </g>
      ))}
    </svg>
  );
};

// One roster, three jobs: scouts report, strike drones hunt, heavies carry
// ordnance. The intro lists them this way so the wave you pick reads as a
// cast, not a spreadsheet.
const THREAT_GROUPS: { key: 'scout' | 'strike' | 'heavy'; kinds: DroneKind[] }[] = [
  { key: 'scout', kinds: ['basic'] },
  { key: 'strike', kinds: ['swooper', 'weaver', 'fpv', 'diver', 'swarm'] },
  { key: 'heavy', kinds: ['cruise', 'ballistic', 'kab', 'tank', 'aviation'] },
];

type Copy = (typeof TRANSLATIONS)['en'];

/**
 * The two sliders that decide the sky. One component on purpose: it belongs on
 * the way in and on the end screen, so a lost run can be re-tuned where the loss
 * is still fresh instead of going back to the menu to find the same controls.
 */
function DifficultySettings({ t, stress, skill, onStress, onSkill, className = '' }: {
  t: Copy;
  stress: number;
  skill: number;
  onStress: (v: number) => void;
  onSkill: (v: number) => void;
  className?: string;
}) {
  const difficulty = difficultyFor(stress, skill);
  // What today's two answers actually do. Symbols, not a sentence: the old
  // dot-joined 8 px line was unreadable and said "slow/fast" without saying how
  // much. These read straight off the same numbers the run uses.
  const reads = [
    { key: t.effSky, value: `×${speedScale(difficulty.pressure).toFixed(2)}` },
    { key: t.ammoWord, value: `×${difficulty.ammo.toFixed(2)}` },
    { key: t.effAim, value: difficulty.mode === 'hard' ? t.bulletStopShort : t.bulletFlyShort },
  ];
  return (
    <div className={`w-full rounded-xl border border-slate-700/70 bg-slate-900/45 px-3 pb-2.5 pt-2 ${className}`}>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <span className="font-mono text-[10px] font-black uppercase tracking-widest text-slate-200">{t.difficulty}</span>
        <span className="font-mono text-[10px] font-black uppercase tracking-widest text-cyan-300">
          {difficulty.mode === 'easy' ? t.diffShore : difficulty.mode === 'hard' ? t.diffStorm : t.diffSea}
        </span>
      </div>
      <label className="flex items-center gap-2">
        <span className="w-[86px] shrink-0 whitespace-nowrap text-left font-mono text-[11px] font-bold uppercase tracking-widest text-slate-300">{t.yourStress}</span>
        <input type="range" min={0} max={100} step={20} value={stress}
          onChange={e => onStress(Number(e.target.value))}
          aria-label={t.yourStress}
          className="dslider min-w-0 flex-1" />
        <span className="w-7 shrink-0 text-right font-mono text-[12px] font-black tabular-nums text-slate-200">{stress}</span>
      </label>
      <label className="mt-1.5 flex items-center gap-2">
        <span className="w-[86px] shrink-0 whitespace-nowrap text-left font-mono text-[11px] font-bold uppercase tracking-widest text-slate-300">{t.yourSkill}</span>
        <input type="range" min={0} max={100} step={20} value={skill}
          onChange={e => onSkill(Number(e.target.value))}
          aria-label={t.yourSkill}
          className="dslider min-w-0 flex-1" />
        <span className="w-7 shrink-0 text-right font-mono text-[12px] font-black tabular-nums text-slate-200">{skill}</span>
      </label>
      <div className="mt-2 grid grid-cols-3 gap-1.5">
        {reads.map(({ key, value }) => (
          <div key={key} className="rounded-md border border-slate-700/60 bg-slate-950/55 px-1 py-1 text-center">
            <div className="font-mono text-[8.5px] font-bold uppercase tracking-widest text-slate-500">{key}</div>
            <div className="mt-0.5 whitespace-nowrap font-mono text-[11.5px] font-black text-cyan-200">{value}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

type EnergyMap = { step: number; runs: number[][]; zones?: number[] };
// energy.json is keyed by source file name, while the host publishes the
// TrackKey from useAudio. Without this map every lookup returned undefined and
// the game has never seen a single energy zone.
const ENERGY_KEY: Record<string, string> = {
  anthem: 'UkraineAnthem',
  hava: 'HavaNagilah',
  seven: '740',
  odessa: 'OdesaMama',
  stefania: 'KalushStefania',
  verka: 'DancingLashaTumbai',
  nich: 'NichYakaMisyachn',
  nichStrings: 'NichYakaMisyachn_strings',
};
// 0 chill, 1 groove, 2 chorus, 3 intense. Offline analysis lives in
// public/music/energy.json, built once from the actual audio files.
// The raw runs flip every half-second, which reads as noise rather than an
// arc. Average over a six-second window so a chorus stays a chorus.
const smoothZones = (map: EnergyMap): EnergyMap => {
  const total = Math.max(1, ...map.runs.map(([, start, len]) => start + len));
  const raw = new Uint8Array(total);
  raw.fill(1);
  for (const [zone, start, len] of map.runs) {
    for (let i = start; i < Math.min(total, start + len); i++) raw[i] = zone;
  }
  const half = Math.max(1, Math.round(3000 / map.step));
  const prefix = new Int32Array(total + 1);
  for (let i = 0; i < total; i++) prefix[i + 1] = prefix[i] + raw[i];
  const zones = new Array<number>(total);
  for (let i = 0; i < total; i++) {
    const a = Math.max(0, i - half);
    const b = Math.min(total, i + half + 1);
    // Keep the average fractional: rounding throws away exactly the chorus
    // signal this is looking for.
    zones[i] = (prefix[b] - prefix[a]) / (b - a);
  }
  return { ...map, zones };
};
const zoneAt = (data: EnergyMap, pos: number): number => {
  const frame = Math.max(0, Math.floor(pos / data.step));
  if (data.zones) return data.zones[Math.min(frame, data.zones.length - 1)] ?? 1;
  for (const [zone, start, len] of data.runs) {
    if (frame >= start && frame < start + len) return zone;
  }
  return 1;
};

const clamp = (v: number, lo: number, hi: number) => v < lo ? lo : v > hi ? hi : v;


// pressure: -1 = elite, +1 = overwhelmed. Single knob for the whole game.
// Skill is rewarded with MORE pressure, not less. The previous sign made good
// play literally slow the game down, so the better you got the duller it felt.
// The assistance side is deliberately much wider than the challenge side: a
// first-time player should be able to finish a wave with no practice at all.
const speedScale = (p: number) => p > 0 ? 1 - p * 0.52 : 1 - p * 0.2;
// Negative pressure is a player who is not struggling: it has to open the taps
// as hard as positive pressure closes them, or a good player sits waiting for
// the next drone while the game decides they are fine.
const delayScale = (p: number) => p > 0 ? 1 + p * 1.2 : 1 + p * 0.55;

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
// Three seconds of warning before the sky goes dark — the footer has to read as
// the grid complaining, not as a jump cut into a black screen.
const POWER_WARN_MS = 3000;
// One launcher, one cadence, in two parts: a small reserve of shots that fires
// at once (three fingers really do get three rockets), then a refill rate the
// fingers cannot beat. The reserve is what a busy hand feels; the rate is what
// keeps six fingers from turning the sky into a net forever. Harder settings
// give a smaller reserve and a slower pump.
const SHOT_BURST: Record<Mode, number> = { easy: 8, normal: 5, hard: 3 };
const SHOT_RATE: Record<Mode, number> = { easy: 12, normal: 9, hard: 7 };
// The Starlink outage gets a spoken warning too, but on screen rather than in
// the footer: a footer chip is what you read after the fact, and by then the
// feed has already dropped.
const WARP_KINDS = new Set<DroneKind>(['tank']);
// Ordnance flies true: no banking wobble and no hard-mode weave.
const STRAIGHT_KINDS = new Set<DroneKind>(['cruise', 'ballistic', 'kab']);
// Recon scouts report rather than attack: a leak costs no health or ammo.
const SPOTTER_KINDS = new Set<DroneKind>(['basic']);

// Time constant for the pressure ease; hides the adjustment from the player.
const SKILL_SMOOTH_MS = 1200;

interface Enemy { id: number; x: number; y: number; vx: number; vy: number; width: number; height: number; kind: DroneKind; hp: number; maxHp: number; phase: number; warp: number; bombed?: boolean; doom?: boolean; flash?: boolean; z?: number; }
interface Missile {
  id: number; startX: number; startY: number; targetX: number; targetY: number;
  x: number; y: number; vx: number; vy: number; speed: number;
  state: 'flying' | 'exploding'; radius: number; maxRadius: number; explodeSpeed: number; hits?: number; credited?: boolean; precision?: boolean;
  damage: number; born: number;
  prevX: number; prevY: number;
  // Enemy ids this blast has already damaged. A missile's explosion lives for
  // ~0.3s (radius grows 5 -> 50), during which the collision test runs every
  // frame. Without this the same blast re-damaged the same drone each frame,
  // so a 3hp tank died to one shot and the hits counter faked a combo bonus.
  hitIds: Set<number>;
}
interface Particle { id: string; x: number; y: number; vx: number; vy: number; life: number; decay: number; color: string; }
interface FloatingText { id: string; text: string; x: number; y: number; life: number; big?: boolean; bullet?: boolean; }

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
    // One shot, one graph: disconnect when the source ends so a long run does
    // not leave thousands of gain nodes wired to the destination.
    osc.onended = () => {
      try { osc.disconnect(); gainNode.disconnect(); } catch {}
    };
    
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
       oscLow.onended = () => {
         try { oscLow.disconnect(); gainLow.disconnect(); } catch {}
       };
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
// The truck's drive-in sound waits for the sky: on the first run the engine is
// still building behind the loading screen, and a diesel rumble over
// "reticulating the sky" is the one sound that gives the stage away.
let stageReady = false;
let pendingTruckSound = false;

const playTruckEngine = (audio: HTMLAudioElement | null, muted?: boolean) => {
  if (!audio || muted || !_soundEnabled) return;
  if (!stageReady) { pendingTruckSound = true; return; }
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
    if (isDebug()) debugProbe('__lastHaptic', { type, supported: false });
    return;
  }
  const patterns: Record<typeof type, number | number[]> = {
    shot: 20, kill: [35, 25, 55], combo: [60, 40, 90], hit: 75, leak: [110, 70, 150],
  };
  try {
    const ok = navigator.vibrate(patterns[type]);
    if (isDebug()) debugProbe('__lastHaptic', { type, supported: true, ok, at: Date.now() });
  } catch (e) {
    if (isDebug()) debugProbe('__lastHaptic', { type, supported: true, ok: false, error: String(e) });
  }
};

// Oko's feed speaks Ukrainian raion names with the level glued on
// ("Березівський район: yellow"). The card wants the name and the colour, not
// the word, and English readers want the name in Latin.
const ALERT_LEVEL_COLOUR: Record<string, string> = {
  green: '#34d399',
  yellow: '#facc15',
  orange: '#fb923c',
  red: '#ef4444',
  blue: '#60a5fa',
  purple: '#c084fc',
};

const RAION_EN: Record<string, string> = {
  'Березівський': 'Berezivka',
  'Білгород-Дністровський': 'Bilhorod-Dnistrovskyi',
  'Болградський': 'Bolhrad',
  'Ізмаїльський': 'Izmail',
  'Одеський': 'Odesa',
  'Подільський': 'Podilsk',
  'Роздільнянський': 'Rozdilna',
};

// Generic Ukrainian → Latin, so a raion nobody hand-listed still reads in
// English instead of staying Cyrillic.
const UA_LATIN: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'h', ґ: 'g', д: 'd', е: 'e', є: 'ie', ж: 'zh', з: 'z',
  и: 'y', і: 'i', ї: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p',
  р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh',
  щ: 'shch', ь: '', ю: 'iu', я: 'ia', "'": '', '’': '',
};

function translitUa(word: string) {
  const lower = word.toLowerCase().split('').map(c => UA_LATIN[c] ?? c).join('');
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function zoneParts(raw: string): { name: string; level: string } {
  const i = raw.lastIndexOf(':');
  if (i <= 0) return { name: raw.trim(), level: '' };
  return { name: raw.slice(0, i).trim(), level: raw.slice(i + 1).trim().toLowerCase() };
}

function zoneLabel(name: string, lang: string): string {
  if (lang !== 'en') return name;
  const stem = name.replace(/\s*район$/i, '').trim();
  return RAION_EN[stem] ?? `${translitUa(stem)} raion`;
}

export default function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [gameState, setGameState] = useState<GameState>('menu');
  const gameStateRef = useRef(gameState);
  const [finalScore, setFinalScore] = useState(0);
  const [endStats, setEndStats] = useState<{
    wave: number; kills: number; shots: number; hits: number; leaks: number;
    combo: number; accuracy: number; damage: number; seconds: number; best: number;
    handicap: number; byKind: Record<DroneKind, KindStat>; counted: boolean; runNumber: number;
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

  const captureEndStats = (won = false) => {
    const g = game.current;
    // Three paths end a run (host stop, Escape, the win card). The run is
    // recorded once: a second call would save the same run twice.
    if (g.statsCaptured) return;
    g.statsCaptured = true;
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
    const seconds = Math.round((gameNow() - g.startedAt) / 1000);
    const score = g.score;
    // The end screen's slider opens on the wave that just ended, so retrying
    // that wave is one tap.
    setSelectedLevel(Math.max(1, Math.min(MAX_WAVE, g.wave)));
    // Average assistance the run actually received, 0..1.
    const handicap = g.handicapMs > 0 ? g.handicapSum / g.handicapMs : Math.max(0, g.pressure);
    // The wall clock of each wave, pauses removed, kept with the run so "my
    // stats" can show where the time actually went without a network read.
    const timing = finishTiming(runClockRef.current, performance.now(), g.wave, won);
    const record: RunRecord = {
      at: Date.now(), wave: g.wave, score, kills: g.kills, shots: g.shots,
      hits: g.hits, leaks: g.leaks, seconds, handicap,
      accuracy: g.shots ? g.hits / g.shots : 0,
      counted: !isOutlier(runsRef.current, score),
      mode: g.mode, device: FINE_POINTER ? 'mouse' : 'touch',
      byKind: { ...g.byKind },
      splits: timing.splits,
    };
    saveComfort(handicap);
    setRuns(saveRun(record));
    // The host owns the database and the sign-in, so the timing leaves as a
    // message like the score does. A run that reached wave 1 with no kills is
    // still worth having: knowing where people stop is the point.
    try {
      window.parent.postMessage({
        type: 'ODESAPLAY_RUN',
        run: {
          ...timing,
          score,
          kills: g.kills,
          leaks: g.leaks,
          device: FINE_POINTER ? 'mouse' : 'touch',
          mode: g.mode,
        },
      }, window.location.origin);
    } catch {}
    setEndStats({
      wave: g.wave, kills: g.kills, shots: g.shots, hits: g.hits, leaks: g.leaks,
      combo: g.maxCombo, accuracy: g.shots ? g.hits / g.shots : 0, handicap,
      damage: g.damageTaken, seconds, best, byKind: { ...g.byKind },
      counted: record.counted, runNumber: runsRef.current.length + 1,
    });
  };

  // A death no longer ends the run, so the per-wave death count has to leave on
  // its own instead of riding the final record. Same payload shape, so the host
  // needs no change: it increments dronesDeaths[wave] and updates the partial
  // run, while only the real ending writes the best score.
  const reportDeath = () => {
    const g = game.current;
    const timing = finishTiming(runClockRef.current, performance.now(), g.wave, false);
    try {
      window.parent.postMessage({
        type: 'ODESAPLAY_RUN',
        run: {
          ...timing,
          score: g.score, kills: g.kills, leaks: g.leaks,
          device: FINE_POINTER ? 'mouse' : 'touch', mode: g.mode,
        },
      }, window.location.origin);
    } catch {}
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

  // A satellite is over Ukraine for a few minutes at a time, so the game polls
  // real TLEs and lets one cross the sky when it genuinely is. If the fetch
  // fails, nothing pretends to be a pass.
  const [satPass, setSatPass] = useState<string | null>(null);
  const lastPassRef = useRef<{ altKm: number; periodMin: number; incDeg: number } | null>(null);
  const satShownRef = useRef<string | null>(null);
  // The Starlink shell: a train of dots, real sub-points, same rule as the ISS.
  const [starTrain, setStarTrain] = useState(0);
  const starShownRef = useRef(false);
  // After an outage the train blinks back in at the right edge and leaves: the
  // link returns, then the shell finishes its pass instead of vanishing.
  const [starReturn, setStarReturn] = useState(false);
  const starReturnTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const returnStar = () => {
    setStarReturn(true);
    if (starReturnTimer.current) clearTimeout(starReturnTimer.current);
    starReturnTimer.current = setTimeout(() => setStarReturn(false), 3400);
  };
  useEffect(() => {
    let alive = true;
    let hideTimer: ReturnType<typeof setTimeout> | null = null;
    let starTimer: ReturnType<typeof setTimeout> | null = null;
    const tick = () => {
      const over = satelliteOverUkraine();
      if (!alive) return;
      if (!over) { satShownRef.current = null; return; }
      if (satShownRef.current === over.name) return;
      satShownRef.current = over.name;
      lastPassRef.current = { altKm: over.altKm, periodMin: over.periodMin, incDeg: over.incDeg };
      setSatPass(over.name);
      if (hideTimer) clearTimeout(hideTimer);
      // One crossing per pass: the dot does not loop while the satellite is
      // still up there.
      hideTimer = setTimeout(() => { if (alive) setSatPass(null); }, 52000);
    };
    const tickStars = () => {
      const count = starlinkCountOverUkraine();
      if (!alive) return;
      if (!count) { starShownRef.current = false; return; }
      if (starShownRef.current) return;
      starShownRef.current = true;
      setStarTrain(count);
      if (starTimer) clearTimeout(starTimer);
      starTimer = setTimeout(() => { if (alive) setStarTrain(0); }, 48000);
    };
    void ensureSatellites()
      .then(() => { if (alive) tick(); })
      // The Starlink TLEs are a megabyte: fetch them after the stations have
      // landed so the first pass of the evening never waits on them.
      .then(() => ensureStarlink())
      .then(() => { if (alive) tickStars(); });
    const id = setInterval(() => { tick(); tickStars(); }, 15000);
    return () => {
      alive = false;
      clearInterval(id);
      if (hideTimer) clearTimeout(hideTimer);
      if (starTimer) clearTimeout(starTimer);
    };
  }, []);

  // A newer build on the server. The page's own HTML carries the version and
  // the build id; a cache-busting query makes the CDN answer with what is
  // deployed now rather than what it cached an hour ago.
  const [updateTo, setUpdateTo] = useState<string | null>(null);
  const [updateTapped, setUpdateTapped] = useState(false);
  const [versionRoll, setVersionRoll] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    const check = async () => {
      try {
        const res = await fetch(`${location.pathname}?_=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const html = await res.text();
        const build = /name="app-build" content="([^"]+)"/.exec(html)?.[1];
        if (!alive || !build || build === __BUILD_ID__) return;
        const version = /name="app-version" content="([^"]+)"/.exec(html)?.[1];
        setUpdateTo(version ? `v${version}` : APP_VERSION);
      } catch {}
    };
    const timer = setTimeout(check, 5000);
    const poll = setInterval(check, 180000);
    const onVisible = () => { if (document.visibilityState === 'visible') void check(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      clearTimeout(timer);
      clearInterval(poll);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // Tapping NEW counts the patch number up to the new build, then reloads.
  useEffect(() => {
    if (!updateTapped || !updateTo) return;
    const target = Number(updateTo.split('.').pop());
    const from = Number(APP_VERSION.split('.').pop());
    if (!Number.isFinite(target) || !Number.isFinite(from) || target <= from) {
      const t = setTimeout(() => location.reload(), 320);
      return () => clearTimeout(t);
    }
    let n = from;
    const id = setInterval(() => {
      n += 1;
      setVersionRoll(n);
      if (n >= target) {
        clearInterval(id);
        setTimeout(() => location.reload(), 450);
      }
    }, 110);
    return () => clearInterval(id);
  }, [updateTapped, updateTo]);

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
  // Both sliders are the player's own report, not a preset: 40/40 is the
  // middle grade, which is the old "sea".
  const [stress, setStress] = useState(40);
  const [skill, setSkill] = useState(40);
  const difficulty = difficultyFor(stress, skill);
  // Two intro steps: the pitch and the reminder, then the setup with waves
  // and difficulty. One card was carrying both and read as a cockpit.
  const [setupOpen, setSetupOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  // The little i beside Oko: what the app is, in one card.
  const [okoInfo, setOkoInfo] = useState(false);
  // "Busy now?" was for the first send to friends; the game belongs to whoever
  // opens it now, so the reminder picker is gone. A reminder armed in an older
  // visit still surfaces when it comes due.
  const [reminderPending, setReminderPending] = useState(() => readReminder());
  // The all-clear names the player's own city when the network says which.
  const [city, setCity] = useState(() => cachedCity());
  // One art set. The pack picker was a second decision nobody needed.
  const iconPack: IconPack = 'russian';
  const [disruption, setDisruption] = useState<'starlink' | 'blackout' | null>(null);
  const disruptionRef = useRef<'starlink' | 'blackout' | null>(null);
  // The first seconds of an event are an announcement, not a status chip: the
  // sky itself changes, so the message has to win the player's attention.
  const [disruptAnnounce, setDisruptAnnounce] = useState(false);
  const announceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The outage announces itself before the lights go: the footer bolts flicker
  // and a countdown runs, so the blackout never feels like a bug.
  const [powerWarn, setPowerWarn] = useState(0);
  const powerWarnRef = useRef(0);
  // Timestamp of the last Starlink fall: each one replays the satellite animation.
  const [satFall, setSatFall] = useState(0);
  // The Starlink train and the failing craft are the same system: while the
  // feed is going down, no healthy Starlink crosses the sky.
  const [starlinkOut, setStarlinkOut] = useState(false);
  // The portal is armed on a plain wall-clock timer the moment the fall starts.
  // The game clock scales and stalls with the frame rate, so timing the outage
  // off it left the fall over and nothing happening after it.
  const starlinkDoneRef = useRef(false);
  const starlinkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // How much of the fall has played: `done` is the time banked by earlier
  // segments, `start` is when the current one began (0 while frozen). The
  // craft reads this instead of animating itself, so a pause holds it mid-air
  // and the same 8s of cutscene survives as many pauses as the player takes.
  const fallClockRef = useRef({ start: 0, done: 0 });
  const fallElapsed = useCallback(() => {
    const c = fallClockRef.current;
    return c.done + (c.start ? performance.now() - c.start : 0);
  }, []);
  const armStarlinkEnd = (ms = STARLINK_FALL_MS) => {
    if (starlinkTimerRef.current) clearTimeout(starlinkTimerRef.current);
    starlinkDoneRef.current = false;
    starlinkTimerRef.current = setTimeout(() => { starlinkDoneRef.current = true; }, ms);
  };
  const beginFall = () => {
    fallClockRef.current = { start: performance.now(), done: 0 };
    armStarlinkEnd(STARLINK_FALL_MS);
    setSatFall(performance.now());
  };
  const disarmStarlinkEnd = () => {
    if (starlinkTimerRef.current) clearTimeout(starlinkTimerRef.current);
    starlinkTimerRef.current = null;
  };
  // A one-line confirmation for the owner's test keys, in the footer where the
  // player already looks for events. Silence made a working key look dead.
  const [devFlash, setDevFlash] = useState<string | null>(null);
  const devFlashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flashDev = (msg: string) => {
    setDevFlash(msg);
    if (devFlashTimer.current) clearTimeout(devFlashTimer.current);
    devFlashTimer.current = setTimeout(() => setDevFlash(null), 1500);
  };
  // The three owner tools, callable from a key or a button. A phone has no
  // keyboard, so the same actions live in the setup panel once admin is on.
  const devActionRef = useRef<(k: 'e' | 's' | 'm') => void>(() => {});
  const devAction = (k: 'e' | 's' | 'm') => {
    if (gameStateRef.current !== 'playing') return;
    // A dev key implies play: pressing it while paused resumes first, so the
    // key never gets eaten by the "any key resumes" rule.
    if (pausedRef.current) resumeGame();
    if (airPausedRef.current) return;
    const g = game.current;
    if (k === 's' || k === 'e') {
      if (g.disruptKind || g.holdKind) return;
      if (k === 's') {
        // The test key makes the scene the real event needs: an empty sky, so
        // the craft failing is the only thing on screen.
        g.enemies.length = 0;
        g.holdKind = 'starlink';
        g.holdUntil = gameNow() + STARLINK_FALL_MS * 2;
        if (breathDelayRef.current) { clearTimeout(breathDelayRef.current); breathDelayRef.current = null; }
        setBreathOn(false);
        setStarlinkOut(true);
        beginFall();
        flashDev('STARLINK');
        return;
      }
      g.holdKind = 'blackout';
      g.holdUntil = gameNow() + POWER_WARN_MS;
      powerWarnRef.current = POWER_WARN_MS / 1000;
      setPowerWarn(POWER_WARN_MS / 1000);
      flashDev('POWER OFF');
      return;
    }
    // m: a MiG pass, right now.
    const w = containerRef.current?.clientWidth ?? 430;
    const h = containerRef.current?.clientHeight ?? 700;
    const dir = Math.random() < 0.5 ? 1 : -1;
    g.enemies.push({
      id: g.enemyCount++, kind: 'aviation', hp: 4, maxHp: 4, phase: 0, warp: 0,
      x: dir > 0 ? -180 : w + 180,
      y: h * (0.12 + Math.random() * 0.18),
      vx: dir * 220, vy: 0,
      width: 30 * DRONES.aviation.scale, height: 30 * DRONES.aviation.scale,
    });
    g.byKind.aviation.seen++;
    g.bombDropDone = false;
    flashDev('MIG');
  };
  devActionRef.current = devAction;
  const setDisruptionKind = (kind: 'starlink' | 'blackout' | null) => {
    if (disruptionRef.current === kind) return;
    disruptionRef.current = kind;
    setDisruption(kind);
    if (kind) {
      setDisruptAnnounce(true);
      if (announceTimerRef.current) clearTimeout(announceTimerRef.current);
      announceTimerRef.current = setTimeout(() => setDisruptAnnounce(false), 2600);
    } else {
      setDisruptAnnounce(false);
    }
  };
  const [paused, setPaused] = useState(false);
  // A long press on the moon or a satellite pauses into its details instead of
  // the ceasefire card.
  const [skyCard, setSkyCard] = useState<SkyCard | null>(null);
  // The loop needs the open card without re-subscribing to state.
  const skyCardRef = useRef<SkyCard | null>(null);
  useEffect(() => { skyCardRef.current = skyCard; }, [skyCard]);
  // The spotlight and its ring are DOM, not React: a satellite is a CSS
  // animation and keeps crossing the sky while the game is paused, so the loop
  // re-aims these at the live element every frame.
  const skySpotRef = useRef<HTMLDivElement | null>(null);
  const skyRingRef = useRef<HTMLDivElement | null>(null);
  // Hold the pause card and it steps aside: some people pause precisely to
  // look at the sky. Let go and it is a pause screen again, not a resume.
  const [peeking, setPeeking] = useState(false);
  // The render loop needs the peek without re-subscribing to state.
  const peekRef = useRef(false);
  useEffect(() => { peekRef.current = peeking; }, [peeking]);
  const peekTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const peekedRef = useRef(false);
  const peekDown = () => {
    peekedRef.current = false;
    if (peekTimerRef.current) clearTimeout(peekTimerRef.current);
    peekTimerRef.current = setTimeout(() => {
      peekedRef.current = true;
      setPeeking(true);
    }, 420);
  };
  // The run's own stopwatch: started on Begin, one split per wave cleared,
  // paused with the game. Kept out of React state so the loop never re-renders
  // for a number nobody sees until the end card.
  const runClockRef = useRef<RunClock | null>(null);
  // A pause holds the fall, it does not end it. The craft is driven by elapsed
  // ms, so freezing is just stopping the clock; the queued outage and the
  // half-played fall both survive, and the player resumes into the same cutscene
  // instead of an empty sky.
  useEffect(() => {
    const c = fallClockRef.current;
    const g = game.current;
    const clock = runClockRef.current;
    if (paused) {
      pauseTiming(clock, performance.now());
      if (c.start) {
        c.done += performance.now() - c.start;
        c.start = 0;
        disarmStarlinkEnd();
      }
      return;
    }
    resumeTiming(clock, performance.now());
    if (g.holdKind === 'starlink' && !starlinkDoneRef.current
      && c.done > 0 && c.done < STARLINK_FALL_MS && c.start === 0) {
      c.start = performance.now();
      armStarlinkEnd(STARLINK_FALL_MS - c.done);
    }
  }, [paused]);
  const peekUp = () => {
    if (peekTimerRef.current) { clearTimeout(peekTimerRef.current); peekTimerRef.current = null; }
    if (peekedRef.current) {
      peekedRef.current = false;
      setPeeking(false);
      return true;
    }
    return false;
  };
  // A real air-raid alert is not a game pause: no ceasefire card, no music
  // switch. The run freezes under a footer strip that links to Oko.
  type AirAlert = { active: boolean; zones: string[]; at: number };
  const readAlert = (): AirAlert | null => {
    const s = (window as any).__alertStatus;
    if (!s) return null;
    return { active: !!s.active, zones: (s.odesa || []) as string[], at: s.lastUpdate || 0 };
  };
  const [airAlert, setAirAlert] = useState<AirAlert | null>(() => readAlert());
  const [alertOpen, setAlertOpen] = useState(false);
  // The worst level in the feed decides the colour: a yellow alert must not be
  // dressed as a red one.
  const alertLv = airAlert?.zones.map(z => zoneParts(z).level)
    .find(l => l === 'red' || l === 'orange' || l === 'yellow') ?? 'red';
  const alertColour = ALERT_LEVEL_COLOUR[alertLv] ?? '#ef4444';
  // The Oko card is a place to read: the run holds still underneath it.
  const alertCardRef = useRef(false);
  alertCardRef.current = alertOpen;
  // Real alerts are opt-out, but the switch only appears once the player has
  // actually been interrupted twice — nobody should meet a setting before the
  // thing it controls.
  const [alertPref, setAlertPref] = useState(() => {
    try { return localStorage.getItem('drones_alert_pref') !== 'off'; } catch { return true; }
  });
  const alertPrefRef = useRef(alertPref);
  alertPrefRef.current = alertPref;
  const [alertSeen, setAlertSeen] = useState(() => {
    try { return Number(localStorage.getItem('drones_alert_seen') || 0) || 0; } catch { return 0; }
  });
  const [airPaused, setAirPaused] = useState(false);
  const airAlertRef = useRef<AirAlert | null>(airAlert);
  const airPausedRef = useRef(false);
  // The breath beat between waves: state, timer, and the frame it started.
  const [breathOn, setBreathOn] = useState(false);
  const breathOnRef = useRef(false);
  useEffect(() => { breathOnRef.current = breathOn; }, [breathOn]);
  const breathTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const breathDelayRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const endBreath = () => {
    if (breathTimerRef.current) clearTimeout(breathTimerRef.current);
    if (breathDelayRef.current) clearTimeout(breathDelayRef.current);
    breathTimerRef.current = null;
    breathDelayRef.current = null;
    setBreathOn(false);
  };
  const [strikeOver, setStrikeOver] = useState<'starlink' | 'blackout' | null>(null);
  const strikeOverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [fakeOut, setFakeOut] = useState(false);
  const fakeOutTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showStrikeOver = (kind: 'starlink' | 'blackout') => {
    setStrikeOver(kind);
    if (strikeOverTimerRef.current) clearTimeout(strikeOverTimerRef.current);
    strikeOverTimerRef.current = setTimeout(() => setStrikeOver(null), 2300);
  };
  const [pauseFading, setPauseFading] = useState(false);
  // The footer's right quarter is the pause control. It reacts on press.
  const [footerHold, setFooterHold] = useState(false);
  // A finger held still anywhere on the sky also pauses, after a moment.
  const holdPauseRef = useRef<{ id: number; x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  // The pointer that paused by holding is still down. Its release lands on the
  // fresh pause card and must not count as the tap that resumes.
  const holdPausedIdRef = useRef<number | null>(null);
  const [fullscreenToast, setFullscreenToast] = useState(false);
  const fullscreenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Set when the end card has sat untouched: the CTA asks for the tap.
  const [idleCta, setIdleCta] = useState(false);
  const pausedRef = useRef(false);
  // Set when a pause starts, so the release of the pausing tap is not read as
  // "tap anywhere to resume".
  const pauseGuardRef = useRef(0);
  // Resume is a ramp, not a delay: the clock starts near zero and eases up to
  // full speed. Both knobs are adjustable from the admin panel so the feel can
  // be tried rather than argued about.
  const resumeRampAtRef = useRef(0);
  // The truck reuses the shooter's car engine sample when it drives in.
  const truckEngineRef = useRef<HTMLAudioElement | null>(null);
  // The MiG's engine loops while a jet is on screen; the volume is ramped every
  // frame so it fades in on the pass and out when the sky is clear again.
  const migEngineRef = useRef<HTMLAudioElement | null>(null);
  const migOnRef = useRef(false);

  // Game time advances only while the game is actually running. Every in-game
  // deadline (spawns, disruptions, wave cards, assists, blasts) uses this clock,
  // so a pause freezes the countdown instead of letting it expire off-screen.
  const gameClockRef = useRef(0);
  const clockAnchorRef = useRef(0);
  // Separate from the game clock: the sky keeps turning while the game is
  // paused, and faster while the player is holding to look at it.
  const skyTurnRef = useRef(performance.now());
  const gameNow = () => gameClockRef.current;
  // The player-controlled gun tracks the last aim point.
  const aimPointRef = useRef<{ x: number; y: number } | null>(null);

  // Music lives in the host page, so pause/resume travel as messages.
  const musicPausedByGameRef = useRef(false);
  const notifyMusicPaused = (paused: boolean) => {
    try {
      window.parent.postMessage({
        type: paused ? 'ODESAPLAY_PAUSE_MUSIC' : 'ODESAPLAY_RESUME_MUSIC',
      }, window.location.origin);
    } catch {}
  };

  // The menu's own bed. "Nich yaka misyachna" is the sky song: it loops under
  // the intro, then hands back to whatever the host was playing.
  const requestMusic = (track: 'nich' | null, loop = false) => {
    try {
      window.parent.postMessage({ type: 'ODESAPLAY_STING', track, loop }, window.location.origin);
    } catch {}
  };

  const pauseGame = () => {
    if (gameStateRef.current !== 'playing') return;
    resumeRampAtRef.current = 0;
    // A pause freezes a Starlink failure where it is; the effect on `paused`
    // stops the cutscene clock and re-arms it on resume.
    // The gesture that paused is still landing. Without this the release of
    // that same tap arrives on the fresh pause card and resumes instantly.
    pauseGuardRef.current = performance.now() + 550;
    setPauseFading(false);
    pausedRef.current = true;
    setPaused(true);
    musicPausedByGameRef.current = true;
    notifyMusicPaused(true);
  };

  // Resuming always takes a deliberate tap, space press or host resume call.
  const beginResume = () => {
    holdPausedIdRef.current = null;
    // No dead beat: the run is live again on the next frame, but the clock
    // starts at a crawl and eases up to full speed over the chosen window.
    pausedRef.current = false;
    setPaused(false);
    setPauseFading(false);
    resumeRampAtRef.current = performance.now();
    notifyMusicPaused(false);
    // Resuming can happen after the browser dropped fullscreen (tab switch,
    // address bar, orientation change). Recheck now instead of trusting the
    // state from when the game was paused.
    showFullscreenToast();
  };
  const resumeGame = () => {
    if (!pausedRef.current) return;
    setPeeking(false);
    if (peekTimerRef.current) { clearTimeout(peekTimerRef.current); peekTimerRef.current = null; }
    beginResume();
  };
  // Touch devices have no Space key, so the overlay is always tappable.
  const resumeByTap = () => resumeGame();

  // Quitting shows the end card so the run can be reviewed.
  
  const [recovering, setRecovering] = useState(false);
  const recoveringRef = useRef(false);
  const [engineVersion, setEngineVersion] = useState(0);
  // Pressed-and-working: the renderer rebuild is synchronous and long enough
  // that a button with no acknowledgement reads as broken.
  const [starting, setStarting] = useState(false);
  const startingRef = useRef(false);
  useEffect(() => {
    if (!starting) return;
    const t = setTimeout(() => { startingRef.current = false; setStarting(false); }, 9000);
    return () => clearTimeout(t);
  }, [starting]);
  // A GPU/texture crash is recoverable: rebuild the whole renderer and its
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
      setEngineVersion(v => v + 1);
    };
    window.addEventListener('odesa:gpu-crash', onCrash);
    return () => window.removeEventListener('odesa:gpu-crash', onCrash);
  }, []);
  // Watchdog: recovery must never leave the "Restoring…" overlay stuck. If a
  // rebuild stalls (e.g. the browser refuses a new WebGL context), clear it
  // after a few seconds so the player is never trapped on a dead canvas.
  // The overlay itself is delayed: a rebuild usually takes a few hundred ms
  // and flashing a full-screen trident reads as a crash, not a recovery.
  const [slowRecovery, setSlowRecovery] = useState(false);
  useEffect(() => {
    if (!recovering) { setSlowRecovery(false); return; }
    const show = setTimeout(() => setSlowRecovery(true), 800);
    const id = setTimeout(() => {
      recoveringRef.current = false;
      setRecovering(false);
      logHost('recovery watchdog — clearing overlay');
    }, 5000);
    return () => { clearTimeout(show); clearTimeout(id); };
  }, [recovering]);
  const [challenge, setChallenge] = useState<{ score: number; wave: number; by: string } | null>(null);
  const [adminUnlocked, setAdminUnlocked] = useState(false);
  const adminUnlockedRef = useRef(false);
  const tierRef = useRef(0);
  const [maxLevel, setMaxLevel] = useState(1);
  const [anthem, setAnthem] = useState(false);
  const anthemRef = useRef(false);
  const energyRef = useRef<Record<string, EnergyMap> | null>(null);
  const [selectedLevel, setSelectedLevel] = useState(1);
  const railRef = useRef<HTMLDivElement>(null);
  const railDragRef = useRef(false);
  // What the menu sky should show: updated every render so the canvas follows
  // the wave rail without re-creating the render loop.
  const previewWaveRef = useRef(1);
  previewWaveRef.current = selectedLevel;
  // Advanced-mouse state. All of it is additive: with no tilt, no side buttons
  // and a normal polling rate, controls are exactly the old left-click-only.
  const pointerRef = useRef({ x: 0, y: 0, active: false });
  // Copy follows the hardware: a desktop with a mouse reads "click", a phone
  // reads "tap". Seeded from the media query, corrected on the first event.
  const mouseModeRef = useRef(
    typeof window !== 'undefined' && window.matchMedia('(hover: hover) and (pointer: fine)').matches,
  );
  const aimOffsetRef = useRef({ x: 0, y: 0 });
  const pollRef = useRef({ last: 0, ms: 0 });
  // Cheat signals stay out of the game object: they are telemetry, not rules.
  const cheatRef = useRef(new CheatWatch());
  const touchPointsRef = useRef(new Set<number>());
  const pointerPointsRef = useRef(new Map<number, number>());
  const lastCheatCheckRef = useRef(0);
  const cheatLevelRef = useRef<'none' | 'soft' | 'hard'>('none');
  const chillUntilRef = useRef(0);
  const [runs, setRuns] = useState<RunRecord[]>(() => loadRuns());
  const runsRef = useRef(runs);
  useEffect(() => { runsRef.current = runs; }, [runs]);
  const [globalRank, setGlobalRank] = useState(0);

  useEffect(() => { adminUnlockedRef.current = adminUnlocked; }, [adminUnlocked]);
  useEffect(() => { anthemRef.current = anthem; }, [anthem]);

  // One-time energy map produced offline from the actual music files.
  useEffect(() => {
    fetch('/music/energy.json').then(r => r.ok ? r.json() : null)
      .then(d => {
        if (!d || typeof d !== 'object') return;
        const smooth: Record<string, EnergyMap> = {};
        for (const [key, map] of Object.entries(d as Record<string, EnergyMap>)) {
          smooth[key] = smoothZones(map);
        }
        energyRef.current = smooth;
      })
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
      debugProbe('__fullscreenCheck', { api, fills, vw, vh, sw, sh });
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
      // The tier dial used to be restored from storage, so a single bump was
      // baked into every later run at 1.75x and read as the game being wrong.
      // It is a per-session test dial now: always starts at zero.
      tierRef.current = 0;
      try { localStorage.removeItem('drones_tier'); } catch {}
      const reached = clamp(parseInt(localStorage.getItem('drones_max_wave') || '1', 10) || 1, 1, MAX_WAVE);
      setMaxLevel(reached);
      // Start two levels back from the best run — a nudge to replay, not restart.
      setSelectedLevel(clamp(reached - 2, 1, MAX_WAVE));
      // A shared challenge link carries the sender's score, wave and initials.
      const q = new URLSearchParams(window.location.search);
      const by = (q.get('r') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3);
      if (by) localStorage.setItem('drones_referrer', by);
      const w = clamp(parseInt(q.get('w') || '', 10) || 0, 1, MAX_WAVE);
      const beat = parseInt(q.get('beat') || '', 10) || 0;
      if (w) { setMaxLevel(MAX_WAVE); setSelectedLevel(w); }
      if (beat > 0) setChallenge({ score: beat, wave: w || MAX_WAVE, by: by || 'AAA' });
    } catch {}
  }, []);

  // Shared by the keyboard shortcut and the on-screen buttons. Kept ref-based
  // so the game loop always reads the latest tier without re-subscribing.
  const bumpTier = (delta: number) => {
    const next = tierOf(tierRef.current + delta);
    tierRef.current = next;
    // Not persisted: a test dial that outlives the session is a bug, not a setting.
  };

  // Type `admin` anywhere to unlock the dial; + / - (or arrows) then steer it.
  const startGameRef = useRef<() => void>(() => {});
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
      // The end card answers to the keyboard: Space or Enter deploys again,
      // so a loss never needs the mouse.
      if ((e.key === ' ' || e.code === 'Space' || e.key === 'Enter')
        && (gameStateRef.current === 'gameover' || gameStateRef.current === 'win')) {
        e.preventDefault();
        startGameRef.current();
        return;
      }
      // Paused: any ordinary key gets the player straight back in.
      const printable = e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
      // Type `admin` anywhere to unlock the dial. This runs before the resume
      // branch: typing while paused used to be eaten by "any key resumes", so
      // the code never completed and the shortcuts looked dead.
      if (printable && /[a-z]/i.test(e.key)) {
        buffer = (buffer + e.key.toLowerCase()).slice(-ADMIN_CODE.length);
        if (buffer === ADMIN_CODE) {
          buffer = '';
          setAdminUnlocked(true);
          adminUnlockedRef.current = true;
          try { localStorage.setItem('drones_admin', '1'); } catch {}
          flashDev('ADMIN');
          return;
        }
        if (pausedRef.current && gameStateRef.current === 'playing'
          && buffer.length > 0 && ADMIN_CODE.startsWith(buffer)) {
          return; // mid-code: do not resume on 'a'
        }
      }
      const nav = ['Enter', 'Space', 'Backspace', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
      if (pausedRef.current && gameStateRef.current === 'playing' && (printable || nav.includes(e.key))) {
        const k = e.key.toLowerCase();
        const devKey = adminUnlockedRef.current && (k === 'e' || k === 's' || k === 'm');
        if (!devKey) {
          e.preventDefault();
          // One key starts the resume; further keys during the fade must not
          // restart it and hold the ceasefire card on screen.
          resumeGame();
          return;
        }
      }
      if (e.code === 'Space' || e.key === ' ') {
        if (gameStateRef.current === 'playing') {
          e.preventDefault();
          if (pausedRef.current) resumeGame(); else pauseGame();
        }
        return;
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
    const mig = new Audio('/games/drones/audio/mig_engine.ogg');
    mig.preload = 'auto';
    mig.loop = true;
    mig.volume = 0;
    migEngineRef.current = mig;
    const pauser = {
      pause: () => { audio.pause(); mig.pause(); },
      resume: () => {
        if (!audio.paused && audio.currentTime > 0) audio.play().catch(() => {});
        // Only a run that is still live may start the jet back up: a pause that
        // ends in a loss must not hand the sound back to the next screen.
        if (migOnRef.current && gameStateRef.current === 'playing') mig.play().catch(() => {});
      },
    };
    registerSoundPauser(pauser);
    return () => {
      unregisterSoundPauser(pauser);
      audio.pause();
      audio.src = '';
      truckEngineRef.current = null;
      mig.pause();
      mig.src = '';
      migEngineRef.current = null;
      migOnRef.current = false;
    };
  }, []);

  // The jet loop follows the run, not the last frame the loop happened to draw.
  // A paused run, a finished wave or a loss silences it immediately; without
  // this it kept droning after the level ended and came back on resume.
  useEffect(() => {
    if (gameState === 'playing' && !paused && !airPaused) return;
    const mig = migEngineRef.current;
    if (!mig) return;
    mig.pause();
    mig.currentTime = 0;
    mig.volume = 0;
    migOnRef.current = false;
  }, [gameState, paused, airPaused]);

  useEffect(() => {
    if (window.Odesa?.getConfig) {
      const config = window.Odesa.getConfig();
      if (config) {
        setLang(config.lang === 'uk' ? 'uk' : 'en');
        setIsMuted(!(config.sound !== false && config.sfxEnabled !== false));
        setSfxOn(config.sfxEnabled !== false);
        setMusicOn(config.musicEnabled !== false);
        setAnthem(config.anthem === true);
        if (typeof config.dronesRank === 'number') setGlobalRank(config.dronesRank);
        if (config.splashItems) setSplashItems(config.splashItems);
      }
    }
    setIsReady(true);
  }, []);

  useEffect(() => {
    const Odesa = window.Odesa;
    if (!Odesa) return;
    const onConfig = (config: any) => {
      setLang(config.lang === 'uk' ? 'uk' : 'en');
      setIsMuted(!(config.sound !== false && config.sfxEnabled !== false));
      if (typeof config.sfxEnabled === 'boolean') _soundEnabled = config.sfxEnabled;
      setSfxOn(config.sfxEnabled !== false);
      setMusicOn(config.musicEnabled !== false);
      setAnthem(config.anthem === true);
      if (typeof config.dronesRank === 'number') setGlobalRank(config.dronesRank);
      if (config.splashItems) setSplashItems(config.splashItems);
    };
    const stopHandler = () => {
      const g = game.current;
      const finalScore = g.score;
      notifyMusicPaused(false);
      setFinalScore(finalScore);
      captureEndStats();
      setGameState('gameover');
      if (g.gameOverReported) return;
      g.gameOverReported = true;
      if (Odesa.gameOver) Odesa.gameOver(finalScore, g.wave);
      else if (Odesa.saveScore) Odesa.saveScore(finalScore);
    };
    if (Odesa.onConfig) Odesa.onConfig(onConfig);
    if (Odesa.onStop) Odesa.onStop(stopHandler);
    if (Odesa.ready) Odesa.ready();
    if (Odesa.onPause) Odesa.onPause(pauseGame);
    if (Odesa.onResume) Odesa.onResume(resumeGame);
    return () => {
      const host = Odesa as unknown as Record<string, ((cb: unknown) => void) | undefined>;
      host._removeConfigListener?.(onConfig);
      host._removeStopListener?.(stopHandler);
      host._removePauseListener?.(pauseGame);
      host._removeResumeListener?.(resumeGame);
    };
  }, []);

  // Host's Escape/back gesture asks this game for its end card, never a hard
  // exit. Score submission waits for the player to choose Defend again/Quit.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      if (e.data?.type !== 'ODESAPLAY_END_RUN') return;
      if (gameStateRef.current !== 'playing') return;
      setFinalScore(game.current.score);
      captureEndStats();
      pausedRef.current = false;
      setPaused(false);
      setPauseFading(false);
      gameStateRef.current = 'gameover';
      setGameState('gameover');
      notifyMusicPaused(false);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

      const game = useRef({
    score: 0, health: 100, ammo: 40, wave: 1, manifest: [] as DroneSpec[], manifestIndex: 0,
    enemies: [] as Enemy[], missiles: [] as Missile[], particles: [] as Particle[],
    spawnPulses: [] as { x: number; y: number; born: number }[],
    lastTime: 0, nextSpawn: 0, anthemFxAt: 0, missileCount: 0, enemyCount: 0,
    shots: 0, hits: 0, kills: 0, leaks: 0, maxCombo: 0, damageTaken: 0, startedAt: 0,
    damageAtWaveStart: 0,
    lastBreathWave: -99,
    pressure: 0, perf: [] as PerfEvent[], pressureSeed: 0,
    handicapSum: 0, handicapMs: 0,
    surgeEase: 0, boostEase: 1, zoneEase: 1,
    helperCircle: null as { x: number; y: number } | null,
    tutorialStreak: 0, assistTargetId: null as number | null, hintDone: false,
    assistMissileId: null as number | null, assistPoint: null as { x: number; y: number } | null,
    assistUntil: 0,
    byKind: emptyKindStats(),
    screenShake: 0, muted: false, currentLang: 'uk' as Lang, mode: 'normal' as Mode, ammoMul: 1,
    flashRed: 0, waveFlashTimer: 2000, waveFlashStart: 0, cardPending: 0, threatKind: null as DroneKind | null, lowAmmoTimer: 0,
    shotTokens: 0, shotTokenAt: 0,
    disruptKind: null as 'starlink' | 'blackout' | null, disruptUntil: 0, disruptSpawnAt: 0,
    disruptDur: 0, fakeBlackoutAt: 0, fakeActive: false, starlinkQueued: false,
    holdKind: null as 'starlink' | 'blackout' | null, holdUntil: 0,
    calmUntil: 0, onslaughtUntil: 0, stallSince: 0,
    nextDisruptAt: 0, disruptCount: 0, blackoutEase: 0,
    disruptWave: 0, lastScheduledWave: 0,
    seenDisrupt: { blackout: false, starlink: false },
    pendingDisruptKind: null as 'starlink' | 'blackout' | null, pendingDisruptAt: 0,
    floatingTexts: [] as FloatingText[], blasts: [] as Blast[],
    groundHits: [] as { x: number; born: number }[],
    stars: Array.from({ length: 60 }, () => ({
      x: Math.random(), y: Math.random(), size: Math.random() * 1.5 + 0.5, alpha: Math.random() * 0.8 + 0.2
    })),
    truckX: 0, truckTargetX: 0, truckSpin: 0, truckVX: 0, truckPitch: 0, truckPitchV: 0, truckFace: 1 as 1 | -1,
    truckMoveAt: 0, pendingTruckX: 0, pendingTruckTarget: 0, pendingTruckFace: 1 as 1 | -1, waveKills: 0, waveTargets: 1,
    slowMoRemaining: 0, migFlash: 0, bombDropDone: false,
    migAssists: 0,
    // A tapping burst opens a minute of relief that fades out on its own.
    relief: 0, shotTimes: [] as number[],
    // Set when health hits zero; the tail lets the killing blast burn before
    // the respawn ceremony starts.
    dyingUntil: 0,
    // When the ceremony ends and the same wave starts again. Death no longer
    // ends the run: the level is retried until it is beaten or the player quits.
    respawnAt: 0,
    statsCaptured: false,
    gameOverReported: false, winAt: 0
  });

  const t = TRANSLATIONS[lang];

  // A reminder armed in an earlier visit keeps running while this tab is open,
  // and if it came due while the tab was shut the menu says so plainly.
  useEffect(() => {
    armReminder(t.title);
    setReminderPending(readReminder());
  }, [t.title]);

  useEffect(() => {
    // The sky is the sky over Odesa, not a random field. The city line always
    // speaks for Odesa: there is no third-party location lookup any more.
    const seed = cachedLocation();
    setObserver(seed.lat, seed.lon);
    setCity(cachedCity());
  }, []);

  // A real alert pauses the run once, silently, and only on the edge of
  // becoming active. An hour-long alert must not re-pause every poll.
  useEffect(() => {
    const onAlert = (e: Event) => {
      const d = (e as CustomEvent).detail || {};
      const next: AirAlert = {
        active: !!d.odesaActive,
        zones: (d.odesa || []) as string[],
        at: d.updatedAt || Date.now(),
      };
      const was = airAlertRef.current;
      airAlertRef.current = next;
      setAirAlert(next);
      if (next.active && !was?.active && alertPrefRef.current
        && gameStateRef.current === 'playing'
        && !pausedRef.current && !airPausedRef.current) {
        // Its own flag: the normal pause keeps working while an alert holds
        // the run, and neither one silently unfreezes the other.
        airPausedRef.current = true;
        setAirPaused(true);
        setAlertSeen(n => {
          const v = n + 1;
          try { localStorage.setItem('drones_alert_seen', String(v)); } catch {}
          return v;
        });
      }
    };
    window.addEventListener('odesa:neptun', onAlert);
    // The hub's first poll can land after this mounts.
    const seed = setTimeout(() => {
      const a = readAlert();
      if (a) { airAlertRef.current = a; setAirAlert(a); }
    }, 1500);
    return () => {
      window.removeEventListener('odesa:neptun', onAlert);
      clearTimeout(seed);
    };
  }, []);

  const resumeFromAlert = () => {
    airPausedRef.current = false;
    setAirPaused(false);
  };

  const toggleAlertPref = () => {
    const next = !alertPref;
    setAlertPref(next);
    try { localStorage.setItem('drones_alert_pref', next ? 'on' : 'off'); } catch {}
    if (!next) { airPausedRef.current = false; setAirPaused(false); }
  };

  // Dev shortcuts. They act on the live game object, so the effect is
  // immediate; the only delay is the event's own reveal (0.8s).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      // These are owner tools, not player controls: 'a' also has to stay out of
      // the way of typing initials, and 'm' must not spawn a MiG mid-run.
      if (!adminUnlockedRef.current) return;
      const k = e.key.toLowerCase();
      if (k === 'a') {
        e.preventDefault();
        const on = !!airAlertRef.current?.active;
        window.dispatchEvent(new CustomEvent('odesa:neptun', {
          detail: {
            odesaActive: !on,
            odesa: on ? [] : ['Одеський район: alert'],
            updatedAt: Date.now(),
          },
        }));
        return;
      }
      if (!['s', 'e', 'm'].includes(k)) return;
      if (gameStateRef.current !== 'playing') return;
      e.preventDefault();
      devActionRef.current(k as 'e' | 's' | 'm');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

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
    return clamp(Math.floor(t * MAX_WAVE) + 1, 1, maxLevel);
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
    ];
    return () => unbind.forEach(fn => fn());
  }, [maxLevel]);

  // The start screen shows the same oko art that flies in play, not stand-in
  // glyphs — every row's picture now matches its threat type.

  // Each wave the truck picks a new parking spot. The entry side is always the
  // far side, so it never creeps in for a token 1px, and that side is also the
  // direction the rig faces for the whole wave: it drives forward, never turns
  // on the spot.
  const rollTruckSpot = () => {
    const parentW = containerRef.current?.clientWidth || 430;
    const range = Math.max(36, (parentW - TRUCK_BODY_W) / 2 - 12);
    const target = (Math.random() * 2 - 1) * range;
    const face: 1 | -1 = target >= 0 ? 1 : -1;
    const start = target >= 0 ? -(parentW / 2 + TRUCK_BODY_W / 2 + 16) : parentW / 2 + TRUCK_BODY_W / 2 + 16;
    return { x: start, target, face };
  };

  const beginRun = () => {
    // The menu's song ends the moment the player commits.
    requestMusic(null);    // A new run starts clean: no leftover sky event, flash, camera push or
    // shockwave from the run that just ended.
    engineRef.current?.reset();
    // Playing cancels any reminder: the thing it was reminding about happened.
    clearReminder();
    setReminderPending(null);
    setStrikeOver(null);
    setFakeOut(false);
    setPowerWarn(0);
    powerWarnRef.current = 0;
    setDevFlash(null);
    setStarlinkOut(false);
    setSatFall(0);
    starlinkDoneRef.current = false;
    fallClockRef.current = { start: 0, done: 0 };
    runClockRef.current = beginTiming(performance.now());
    disarmStarlinkEnd();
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
    setRenderError(null);
    cheatRef.current.reset();
    cheatLevelRef.current = 'none';
    chillUntilRef.current = 0;
    lastCheatCheckRef.current = 0;
    touchPointsRef.current.clear();
    pointerPointsRef.current.clear();
    // The host owns music; only nudge it when it was actually left paused.
    if (musicPausedByGameRef.current) {
      musicPausedByGameRef.current = false;
      notifyMusicPaused(false);
    }
    // Briefly show the sound icons in place at the top right, then fade them.
    setIconsFlying(true);
    setTimeout(() => setIconsFlying(false), 1700);
    gameClockRef.current = 0;
    aimPointRef.current = null;
    const now = gameNow();
    const startWave = adminUnlockedRef.current ? clamp(selectedLevel, 1, MAX_WAVE) : 1;
    const startScore = 0;

    const preset = difficulty;
    // Carry the help the player needed last run into the opening seconds.
    const initialPressure = startWave === 1
      ? clamp(preset.pressure + loadComfort(), -1, 1)
      : 0;
    const manifest = buildManifest(startWave, initialPressure, tierRef.current);
    const truckSpot = rollTruckSpot();

    game.current = {
      ...game.current, mode: difficulty.mode, ammoMul: preset.ammo, score: startScore, health: 100,
      ammo: ammoForWave(manifest, startWave, preset.ammo, anthemRef.current, initialPressure), wave: startWave,
      manifest, manifestIndex: 0, enemies: [], missiles: [], particles: [], spawnPulses: [],
      lastTime: now, nextSpawn: now + 1100, anthemFxAt: now,
      shots: 0, hits: 0, kills: 0, leaks: 0, maxCombo: 0, damageTaken: 0, startedAt: now,
      damageAtWaveStart: 0,
      lastBreathWave: -99,
      missileCount: 0, enemyCount: 0, screenShake: 0, flashRed: 0, waveFlashTimer: 2000, waveFlashStart: now, cardPending: 0, threatKind: null, lowAmmoTimer: 0, shotTokens: 0, shotTokenAt: 0, floatingTexts: [], blasts: [], groundHits: [],
      pressure: initialPressure, perf: [], pressureSeed: initialPressure,
      handicapSum: 0, handicapMs: 0,
      surgeEase: 0, boostEase: 1, zoneEase: 1,
      helperCircle: null, tutorialStreak: 0, assistTargetId: null, hintDone: false,
      assistMissileId: null, assistPoint: null, assistUntil: 0,
      byKind: emptyKindStats(),
      disruptKind: null, disruptUntil: 0, disruptSpawnAt: 0, calmUntil: 0, onslaughtUntil: 0, nextDisruptAt: now + 24000,
      disruptDur: 0, fakeBlackoutAt: 0, fakeActive: false, starlinkQueued: false,
      holdKind: null, holdUntil: 0,
      disruptCount: 0, blackoutEase: 0, stallSince: 0,
      disruptWave: 0, lastScheduledWave: 0,
      seenDisrupt: { blackout: false, starlink: false },
      pendingDisruptKind: null, pendingDisruptAt: 0,
      truckX: truckSpot.x, truckTargetX: truckSpot.target, truckSpin: 0,
      truckVX: 0, truckPitch: 0, truckPitchV: 0, truckFace: truckSpot.face,
      truckMoveAt: 0, pendingTruckX: 0, pendingTruckTarget: 0, pendingTruckFace: 1 as 1 | -1,
      waveKills: 0, waveTargets: manifest.length,
      slowMoRemaining: 0, migFlash: 0, bombDropDone: false,
      migAssists: 0,
      relief: 0, shotTimes: [],
      dyingUntil: 0,
      respawnAt: 0,
      statsCaptured: false,
      gameOverReported: false, winAt: 0,
    };
    playTruckEngine(truckEngineRef.current, game.current.muted);
    setDisruptionKind(null);
    setSetupOpen(false);
    setAirPaused(false);
    airPausedRef.current = false;
    setAlertOpen(false);
    endBreath();
    pausedRef.current = false;
    setPaused(false);
    setPauseFading(false);
    setSkyCard(null);
    setGameState('playing');
    if (window.parent) window.parent.postMessage({ type: 'ODESAPLAY_GAME_STARTED' }, window.location.origin);
  };
  // A press has to reach the screen before the renderer rebuild takes the main
  // thread. React flushes the effect that builds the engine in the same task as
  // the click, so without this gap the busy screen is never painted and the
  // button looks dead for the whole wait.
  const startGame = () => {
    if (startingRef.current) return;
    // A restart from a paused run already has a renderer: there is nothing to
    // build, and showing the sky loader would leave it over a game that is
    // still running behind it, with no effect left to clear it.
    if (gameStateRef.current === 'playing' && engineRef.current) {
      beginRun();
      return;
    }
    startingRef.current = true;
    setStarting(true);
    // Two frames: the first commits the busy screen, the browser paints it, and
    // only then does the second hand the main thread to the engine build.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      startingRef.current = false;
      beginRun();
    }));
  };
  // The keyboard listener lives for the whole session, so it calls through a
  // ref and always gets the current difficulty and wave.
  startGameRef.current = startGame;

  const engineRef = useRef<Engine | null>(null);
  const frameDtRef = useRef(16.7);
  const [renderError, setRenderError] = useState<string | null>(null);
  useEffect(() => {
    engineRef.current?.setIconPack(iconPack);
  }, [iconPack]);

  useEffect(() => {
    if (gameState !== 'playing') return;
    const parent = containerRef.current;
    if (!parent) return;

    let engine: Engine | null = null;
    let isDestroyed = false;
    let crashReported = false;
    let removeInput: (() => void) | null = null;
    let raf = 0;
    let engineW = 1, engineH = 1;
    let lastNow = performance.now();
    let lastWave = game.current.wave;

    const engineConfig = {
      iconPack,
      threatArt: THREAT_ART as Record<string, string>,
      lowAmmoLabel: TRANSLATIONS[lang].lowAmmo,
      outOfAmmoLabel: TRANSLATIONS[lang].outOfAmmo,
      waveLabel: TRANSLATIONS[lang].wave,
      maxWave: MAX_WAVE,
      skylineLabels: TRANSLATIONS[lang].skylineLabels,
    };

    (async () => {
      try {
        engine = await Engine.create(parent, engineConfig);
        if (isDestroyed) { engine.destroy(); return; }
        engineRef.current = engine;
        if (isDebug()) debugProbe('__dronesEngine', engine);
        engineW = Math.max(1, parent.clientWidth);
        engineH = Math.max(1, parent.clientHeight);
        engine.prebakeSky();
        startingRef.current = false;
        setStarting(false);
        // The stage exists now: anything the run asked for while the loader was
        // up (the truck's engine) can be heard.
        stageReady = true;
        if (pendingTruckSound) {
          pendingTruckSound = false;
          playTruckEngine(truckEngineRef.current, game.current.muted);
        }

        const canvas = engine.canvas;
        const local = (e: PointerEvent | MouseEvent) => {
          const r = canvas.getBoundingClientRect();
          return {
            x: clamp((e.clientX - r.left) / Math.max(1, r.width) * engineW, 0, engineW),
            y: clamp((e.clientY - r.top) / Math.max(1, r.height) * engineH, 0, engineH),
          };
        };
        const skyTargetAt = (ex: number, ey: number, cx: number, cy: number): SkyCard | null => {
          const host = containerRef.current;
          if (!host) return null;
          const box = host.getBoundingClientRect();
          const moon = engine?.moonInfo() ?? null;
          if (moon && Math.hypot(ex - moon.x, ey - moon.y) <= Math.max(26, moon.r)) {
            return { kind: 'moon', x: moon.x, y: moon.y, r: moon.r, illum: moon.illum, alt: moon.alt, az: moon.az, waxing: moon.waxing };
          }
          for (const el of Array.from(document.querySelectorAll<HTMLElement>('[data-sat]'))) {
            const glyph = el.querySelector('svg') ?? el;
            const r = glyph.getBoundingClientRect();
            if (cx >= r.left - 8 && cx <= r.right + 8 && cy >= r.top - 8 && cy <= r.bottom + 8) {
              const name = el.dataset.sat || 'SATELLITE';
              // The Starlink shell is a known orbit; a station's comes from the
              // TLE that placed it on screen. No number is invented.
              const train = name.startsWith('STARLINK');
              const orbit = train
                ? { altKm: 550, periodMin: 95, incDeg: 53.0 }
                : lastPassRef.current ?? { altKm: 0, periodMin: 0, incDeg: 0 };
              return {
                kind: 'sat', name,
                x: r.left + r.width / 2 - box.left, y: r.top + r.height / 2 - box.top,
                r: Math.max(r.width, r.height) / 2,
                ...orbit,
              };
            }
          }
          const planet = engine?.planetAt(ex, ey) ?? null;
          if (planet) {
            return {
              kind: 'planet', key: planet.key, x: planet.x, y: planet.y, r: 10,
              alt: planet.alt, az: planet.az, dist: planet.dist,
            };
          }
          const figure = engine?.constellationAt(ex, ey) ?? null;
          if (figure) return { kind: 'const', names: figure.names, x: figure.x, y: figure.y, r: figure.r };
          // The skyline is the last thing tried: it sits under everything, and
          // its card is the one that names the shape you have been looking at.
          const mark = engine?.landmarkAt(ex, ey) ?? null;
          if (mark) return { kind: 'place', name: mark.name, x: mark.x, y: mark.y, r: mark.r };
          return null;
        };
        const down = (e: PointerEvent) => {
          const g = game.current;
          if (e.pointerType !== 'touch' && ((e.button !== 0 && e.button !== 2) || !e.isPrimary)) return;
          if (gameStateRef.current !== 'playing' || pausedRef.current || airPausedRef.current || alertCardRef.current) return;
          if (g.health <= 0) return;
          const p = local(e);
          if (e.pointerType !== 'touch') mouseModeRef.current = true;
          // The pause strip is the bottom right quarter: wide enough to find in
          // a panic, far enough from where the low drones are shot at that a
          // tap there is never a shot. It reacts on the way down - a pause that
          // needs a hold is a pause that arrives too late.
          if (p.y >= engineH - FOOTER_PAUSE_H && p.x >= engineW * FOOTER_PAUSE_X) {
            setFooterHold(true);
            pauseGame();
            return;
          }
          if (e.pointerType === 'touch') {
            touchPointsRef.current.add(e.pointerId);
            pointerPointsRef.current.set(e.pointerId, p.y);
            const high = Array.from(touchPointsRef.current).every(id =>
              (pointerPointsRef.current.get(id) ?? 0) < engineH * 0.3);
            cheatRef.current.pointers(gameNow(), touchPointsRef.current.size, high);
          }
          // A still pointer is a pause request after 420 ms; a tap is a shot
          // and a drag is an aim, so neither of those is affected. The mouse
          // gets the same rule: it only ever paused in the footer, which made
          // the two inputs feel like two different games. The Starlink fall is
          // the one exception: it is an event, not a thing to inspect, and a
          // long press on it did nothing but stop the event mid-sentence.
          if ((e.pointerType === 'touch' || e.button === 0) && game.current.holdKind !== 'starlink') {
            if (holdPauseRef.current) clearTimeout(holdPauseRef.current.timer);
            holdPauseRef.current = {
              id: e.pointerId, x: p.x, y: p.y,
              timer: setTimeout(() => {
                holdPauseRef.current = null;
                if (!pausedRef.current) {
                  const hit = skyTargetAt(p.x, p.y, e.clientX, e.clientY);
                  if (hit) setSkyCard(hit);
                  holdPausedIdRef.current = e.pointerId;
                  pauseGame();
                }
              }, 420),
            };
          }
          pointerRef.current.x = p.x;
          pointerRef.current.y = p.y;
          const aim = pointerRef.current.active ? reticlePos() : p;
          if (g.waveFlashTimer > 69) { g.waveFlashTimer = 69; return; }
          fireMissile(aim.x, aim.y);
        };
        const clear = (e: PointerEvent) => {
          setFooterHold(false);
          if (holdPauseRef.current && holdPauseRef.current.id === e.pointerId) {
            clearTimeout(holdPauseRef.current.timer);
            holdPauseRef.current = null;
          }
          touchPointsRef.current.delete(e.pointerId);
          pointerPointsRef.current.delete(e.pointerId);
        };
        const move = (e: PointerEvent) => {
          if (e.pointerType !== 'touch') mouseModeRef.current = true;
          const p = local(e);
          // Dragging is aiming, not pausing: a finger that travels is no longer
          // a hold.
          if (holdPauseRef.current && holdPauseRef.current.id === e.pointerId
            && Math.hypot(p.x - holdPauseRef.current.x, p.y - holdPauseRef.current.y) > 14) {
            clearTimeout(holdPauseRef.current.timer);
            holdPauseRef.current = null;
          }
          pointerRef.current.x = p.x;
          pointerRef.current.y = p.y;
          pointerRef.current.active = true;
          aimPointRef.current = reticlePos();
          const now = performance.now();
          if (pollRef.current.last) {
            const dt = now - pollRef.current.last;
            pollRef.current.ms = pollRef.current.ms ? pollRef.current.ms * 0.9 + dt * 0.1 : dt;
          }
          pollRef.current.last = now;
        };
        const context = (e: Event) => e.preventDefault();
        const wheel = (e: WheelEvent) => {
          if (!e.deltaX) return;
          if (gameStateRef.current !== 'playing' || pausedRef.current || airPausedRef.current) return;
          e.preventDefault();
          const off = aimOffsetRef.current;
          off.x = clamp(off.x + e.deltaX * 0.35, -120, 120);
          debugPatch('__mouseTuning', { tilt: off.x });
        };
        const side = (e: MouseEvent) => {
          if (e.button !== 3 && e.button !== 4) return;
          e.preventDefault();
          if (gameStateRef.current !== 'playing' || pausedRef.current || airPausedRef.current) return;
          const g = game.current;
          if (e.button === 3) { g.waveFlashTimer = Math.min(g.waveFlashTimer, 69); return; }
          if (g.waveFlashTimer > 69) { g.waveFlashTimer = 69; return; }
          const aim = pointerRef.current.active ? reticlePos() : { x: engineW / 2, y: engineH / 2 };
          fireMissile(aim.x, aim.y, true);
        };
        canvas.addEventListener('pointerdown', down);
        canvas.addEventListener('pointerup', clear);
        canvas.addEventListener('pointercancel', clear);
        canvas.addEventListener('pointermove', move, { passive: true });
        canvas.addEventListener('contextmenu', context);
        canvas.addEventListener('wheel', wheel, { passive: false });
        canvas.addEventListener('mousedown', side);
        removeInput = () => {
          canvas.removeEventListener('pointerdown', down);
          canvas.removeEventListener('pointerup', clear);
          canvas.removeEventListener('pointercancel', clear);
          canvas.removeEventListener('pointermove', move);
          canvas.removeEventListener('contextmenu', context);
          canvas.removeEventListener('wheel', wheel);
          canvas.removeEventListener('mousedown', side);
          if (holdPauseRef.current) { clearTimeout(holdPauseRef.current.timer); holdPauseRef.current = null; }
        };
      } catch (err) {
        logHost(`engine init failed: ${String(err)}`);
        setRenderError(String(err));
        startingRef.current = false;
        setStarting(false);
      }
    })();

      const spawnExplosion = (x: number, y: number, color: string, count: number, spread = 8) => {
        for (let i = 0; i < count; i++) {
          game.current.particles.push({
            id: Math.random().toString(), x, y,
            vx: (Math.random() - 0.5) * spread, vy: (Math.random() - 0.5) * spread,
            life: 1.0, decay: Math.random() * 0.03 + 0.01, color,
          });
        }
      };

      const fireMissile = (tx: number, ty: number, precision = false) => {
        const g = game.current;
        const w = engineW;
        const h = engineH;
        const helper = g.helperCircle;
        const assisted = !!helper && g.wave === 1 && g.tutorialStreak < 3
          && Math.hypot(tx - helper.x, ty - helper.y) <= 46;
        if (assisted && helper) { tx = helper.x; ty = helper.y; }
        const pivot = gunPivotAt(w, h, g.truckX, g.truckFace);
        const angle = Math.atan2(ty - pivot.y, tx - pivot.x);
        const startX = pivot.x + Math.cos(angle) * MUZZLE_DIST;
        const startY = pivot.y + Math.sin(angle) * MUZZLE_DIST;
        aimPointRef.current = { x: tx, y: ty };
        const dx = tx - startX, dy = ty - startY;
        const dist = Math.hypot(dx, dy);
        if (dist === 0 || g.health <= 0 || gameNow() < chillUntilRef.current) return;
        // A manic tapper is venting, not cheating: rapid taps buy a faster
        // volley (more tokens), never free bullets. Free bullets froze the ammo
        // counter for a minute, which read as a broken counter — and the
        // counter is the feedback that a shot happened.
        const shotAt = gameNow();
        const relief = g.relief > 0.02;
        // One cursor cannot tap three targets at once. The token budget is the
        // wall a mouse player hits first: a phone fires a burst with three
        // fingers where a mouse needs three clean clicks, so the same reserve
        // lasts less than half as long. Same rule as the spawn handicap.
        const mouseShot = mouseModeRef.current ? 1.7 : 1;
        // Refill, then spend: the reserve allows a volley, the rate decides how
        // long a hand can keep one going.
        const refill = ((shotAt - g.shotTokenAt) / 1000) * SHOT_RATE[g.mode] * (relief ? 2.5 : 1) * mouseShot;
        g.shotTokens = Math.min(SHOT_BURST[g.mode] * (relief ? 3 : 1) * mouseShot, g.shotTokens + Math.max(0, refill));
        g.shotTokenAt = shotAt;
        if (g.shotTokens < 1) return;
        g.shotTokens -= 1;
        g.shotTimes.push(shotAt);
        while (g.shotTimes.length && shotAt - g.shotTimes[0] > 3000) g.shotTimes.shift();
        if (g.wave <= 8 && g.shotTimes.length >= 10 && g.relief <= 0.01) {
          g.relief = 1;
          g.shotTimes.length = 0;
        }
        if (g.ammo <= 0) return;
        g.ammo--;
        if (g.ammo <= 5) g.lowAmmoTimer = 1000;
        g.hintDone = true;
        g.perf.push({ t: shotAt, kind: 'shot' });
        g.shots++;
        if (g.relief <= 0) cheatRef.current.shot(shotAt);
        let aimed: DroneKind | null = null;
        let bestDist = 90;
        for (const e of g.enemies) {
          const d = Math.hypot(e.x - tx, e.y - ty);
          if (d < bestDist) { bestDist = d; aimed = e.kind; }
        }
        if (aimed) g.byKind[aimed].shots++;
        playSound('shoot', g.muted);
        triggerHaptic('shot');

        const pollMs = pollRef.current.ms;
        const fastAim = pollMs > 0 && pollMs < 8;
        const radius = assisted ? 60 : (precision ? 18 : 28) * (fastAim ? 1.08 : 1);
        if (isDebug()) debugPatch('__mouseTuning', { pollMs, fastAim, tilt: aimOffsetRef.current.x });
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
          born: gameNow(),
          prevX: startX, prevY: startY,
          hitIds: new Set<number>(),
        });
        if (assisted && helper) {
          g.assistMissileId = missileId;
          g.assistPoint = { x: helper.x, y: helper.y };
          g.assistUntil = gameNow() + (dist / speed) * 1000;
          g.assistTargetId = g.enemies
            .filter(e => e.y > 30 && e.y < h - 90)
            .sort((a, b) => b.y - a.y)[0]?.id ?? null;
        }
      };

      const reticlePos = () => ({
        x: clamp(pointerRef.current.x + aimOffsetRef.current.x, 0, engineW),
        y: clamp(pointerRef.current.y + aimOffsetRef.current.y, 0, engineH),
      });

      // Reused by every frame: the set of enemy ids that died this frame.
      const deadIds = new Set<number>();

      const updatePhysics = (timeMs: number) => {
        // Quitting to the end screen must freeze the run, not let drones keep
        // leaking behind the card. The death path has its own later guard.
        if (gameStateRef.current !== 'playing') return;
        const g = game.current;
        if (g.gameOverReported) return;
        // Blasts expire by clock, not by flow. A fireball that outlives its
        // life must be dropped even on a frame that returns early, or anything
        // that waits for the sky to clear — the wave card, the win hold — waits
        // for ever. That is exactly how wave 21 froze.
        for (let i = g.blasts.length - 1; i >= 0; i--) {
          if (timeMs - g.blasts[i].born > blastMs(g.blasts[i].style)) g.blasts.splice(i, 1);
        }
        const tier = tierRef.current;
        const w = engineW;
        const h = engineH;

        // One rule for every scene change: nothing is announced over a burning
        // sky. The last kill of a wave is still a fireball for a second after
        // it scores, and a card laid on top of it reads as interrupting the
        // payoff the player just earned.
        const skyBusy = () => g.blasts.length > 0 || g.missiles.some(m => m.state === 'exploding');

        const music = (window as any).__odesaMusic;
        const track = music?.track as string | undefined;
        const data = track ? energyRef.current?.[ENERGY_KEY[track] ?? track] as EnergyMap | undefined : undefined;
        const zone = data ? zoneAt(data, music?.getPosition?.() ?? 0) : 1;
        const boost = zone >= 2.35 ? 1.5 : zone >= 2 ? 1.2 : zone >= 1.5 ? 1 : 0.9;
        // Only when the anthem is genuinely playing — not a stale config flag.
        const spectacle = anthemRef.current && music?.track === 'anthem' && music?.isPlaying?.() === true;

        // Both modes get one disruption per selected wave, fired at the
        // halfway point of the wave: it lands as a beat that even a flawless
        // player reaches, instead of a random interruption.
        const hard = g.mode === 'hard';
        // Blind: no clock anywhere. Four seconds early, up to twenty-one deep
        // in the run, and storm runs to the full range.
        // A blackout is a beat, not a level. Four seconds in the dark, six by
        // the end of the run; the old ramp ran to fifteen, and with the second
        // drop that was half a minute of a screen with nothing on it.
        const maxDur = 3400 + (g.wave / MAX_WAVE) * 2800 * (hard ? 1 : 0.65);
        const duration = 3200 + Math.random() * Math.max(0, maxDur - 3200);

        if (g.disruptKind && timeMs >= g.disruptUntil) {
          const finished = g.disruptKind;
          // A short outage that snaps back is the tease, not the repair: the
          // grid drops again a moment later and stays down for a long stretch,
          // which is how it actually goes.
          // Only a genuinely short FIRST outage teases. The second drop is
          // itself 4.5–6 s, and without this guard its end also counted as
          // "short", queueing another drop — the grid then flickered off and on
          // for the rest of the run.
          const wasShort = g.disruptDur > 0 && g.disruptDur <= 4200 && !g.fakeActive;
          g.fakeActive = false;
          g.disruptKind = null;
          setDisruptionKind(null);
          if (finished === 'starlink') { setStarlinkOut(false); returnStar(); }
          // The false calm: spawns stop for three seconds, then the fake-out.
          // Whatever is already in the air keeps falling — clearing the sky
          // looked like a bug, not a beat.
          if (finished === 'blackout' && wasShort) {
            g.calmUntil = 0;
            // The joke needs room to land: "back to sleep" promises calm, so
            // give it six seconds of actual calm and traffic before the grid
            // drops again. At 1.5 s the wave had barely sent one drone.
            g.fakeBlackoutAt = timeMs + 6000;
          } else {
            // The lights are back: the sky should get busy again straight away,
            // not after a five-second hush.
            g.calmUntil = timeMs + 350;
          }
          g.onslaughtUntil = 0;
          showStrikeOver(finished);
        }
        // The second drop: no calm, no warning tone change - just the lights
        // going out again, further down the clock than before.
        if (g.fakeBlackoutAt > 0 && timeMs >= g.fakeBlackoutAt) {
          g.fakeBlackoutAt = 0;
          g.fakeActive = true;
          g.disruptKind = 'blackout';
          g.disruptDur = 4500 + Math.random() * 1500;
          g.disruptUntil = timeMs + g.disruptDur;
          g.disruptSpawnAt = timeMs + 1200;
          setDisruptionKind('blackout');
          // "…or not" lands on the dark, not before it.
          setFakeOut(true);
          if (fakeOutTimerRef.current) clearTimeout(fakeOutTimerRef.current);
          fakeOutTimerRef.current = setTimeout(() => setFakeOut(false), 1800);
        }
        if (!g.disruptKind && g.calmUntil > 0 && timeMs >= g.calmUntil) {
          g.calmUntil = 0;
          g.onslaughtUntil = timeMs + 5000;
          // The punchline has to bite inside this wave. If the sky dried up
          // while the event ran, top the manifest up rather than promise drones
          // that only ever arrive as the next wave's targets.
          if (g.manifestIndex >= g.manifest.length) {
            g.manifest.push(...buildManifest(g.wave, g.pressure, tier).slice(0, 4));
            g.waveTargets = g.manifest.length;
          }
          // Let "…or not!" land, then get straight back to it.
          g.nextSpawn = timeMs + 350;
          // The all-clear is a repair, not a reprieve from a corpse: coming out
          // of an event on 10 HP is what made the punchline feel like a trap.
          g.health = Math.max(g.health, 45);
          // No punchline here. The gag only works when it follows the promise of
          // calm — the tease before the second blackout. Firing it on every
          // outage's tail put "…or not" in the sky 350 ms after a portal closed,
          // with nothing it was contradicting: a random card, not a joke.
        }

        const scheduled = (g.wave === 2 || g.wave === 3
          || (g.wave >= 5 && g.wave - g.lastScheduledWave >= 4))
          && g.wave !== g.lastScheduledWave;
        const halfway = Math.ceil(g.waveTargets * 0.5);
        if (!g.disruptKind && !g.holdKind && scheduled && g.waveKills >= halfway
          && g.manifestIndex < g.manifest.length && !skyBusy()) {
          const kind = hard
            ? (g.disruptCount % 2 === 0 ? 'starlink' : 'blackout')
            : (g.wave === 2 ? 'blackout'
              : g.wave === 3 ? 'starlink'
                : (g.disruptCount % 2 === 0 ? 'blackout' : 'starlink'));
          g.disruptCount++;
          g.lastScheduledWave = g.wave;
          g.seenDisrupt[kind] = true;
          if (kind === 'starlink') {
            // Starlink waits for a cleared sky: the satellite is shown failing,
            // and nothing else should be on screen while it does.
            g.starlinkQueued = true;
          } else {
            // The blackout counts down in the footer.
            g.holdKind = kind;
            g.holdUntil = timeMs + POWER_WARN_MS;
            powerWarnRef.current = POWER_WARN_MS / 1000;
            setPowerWarn(POWER_WARN_MS / 1000);
          }
        }
        if (g.starlinkQueued && g.enemies.length === 0 && !g.holdKind && !g.disruptKind && !breathOnRef.current) {
          g.starlinkQueued = false;
          g.holdKind = 'starlink';
          g.holdUntil = timeMs + STARLINK_FALL_MS * 2;
          if (breathDelayRef.current) { clearTimeout(breathDelayRef.current); breathDelayRef.current = null; }
          setBreathOn(false);
          setStarlinkOut(true);
          beginFall();
        }
        if (g.holdKind) {
          const holdDone = g.holdKind === 'starlink'
            ? starlinkDoneRef.current || timeMs >= g.holdUntil
            : timeMs >= g.holdUntil;
          if (holdDone) {
            const held = g.holdKind;
            g.holdKind = null;
            g.holdUntil = 0;
            starlinkDoneRef.current = false;
            disarmStarlinkEnd();
            g.disruptKind = held;
            // The portal is the beat, so it has to stay open long enough to be
            // fought through. The Starlink outage gets its own window: the
            // portal is the only thing on screen and the attack streams out of
            // it, so it must not close before the first drone clears the mouth.
            const portalMs = held === 'starlink'
              ? 6500 + (g.wave / MAX_WAVE) * 2500
              : duration;
            g.disruptUntil = timeMs + portalMs;
            g.disruptDur = portalMs;
            g.disruptSpawnAt = timeMs + (held === 'starlink' ? 500 : 1400);
            if (g.manifestIndex >= g.manifest.length - 2) {
              g.manifest.push(...buildManifest(g.wave, g.pressure, tier).slice(0, 4));
              g.waveTargets = g.manifest.length;
            }
            setDisruptionKind(held);
            triggerHaptic('hit');
            powerWarnRef.current = 0;
            setPowerWarn(0);
          } else if (g.holdKind === 'blackout') {
            const secs = Math.max(1, Math.ceil((g.holdUntil - timeMs) / 1000));
            if (secs !== powerWarnRef.current) {
              powerWarnRef.current = secs;
              setPowerWarn(secs);
            }
          }
        }
        if (g.health <= 0 && g.dyingUntil === 0) {
          // Death is a retry, not the end of the run. The tail lets the blast
          // that killed the rig finish burning before the ceremony starts.
          g.dyingUntil = timeMs + 900;
          g.health = 0;
        }
        if (g.dyingUntil > 0) {
          if (timeMs < g.dyingUntil) {
            // Nothing new falls during the tail; what is already burning does.
            g.nextSpawn = timeMs + 300;
          } else if (g.respawnAt === 0) {
            // The ceremony: the sky is cleared, the rig gets a hit of light,
            // and the same wave is reseeded. The score is untouched - a death
            // costs ammo, not points.
            g.respawnAt = timeMs + 1800;
            g.nextSpawn = timeMs + 300;
            g.enemies = [];
            g.missiles = [];
            g.holdKind = null;
            g.holdUntil = 0;
            g.calmUntil = 0;
            g.onslaughtUntil = 0;
            g.stallSince = 0;
            if (g.disruptKind) { g.disruptKind = null; setDisruptionKind(null); }
            powerWarnRef.current = 0;
            setPowerWarn(0);
            g.flashRed = 0.85;
            g.screenShake = 55;
            spawnExplosion(w / 2, h * 0.72, '#fbbf24', 36);
            playSound('explosion', g.muted);
            triggerHaptic('leak');
            reportDeath();
          } else if (timeMs < g.respawnAt) {
            g.nextSpawn = timeMs + 300;
          } else {
            // Same wave, same score, a little less ammo. The wave card lands
            // again so the retry is announced rather than the sky just refilling.
            g.dyingUntil = 0;
            g.respawnAt = 0;
            g.health = 100;
            g.manifest = buildManifest(g.wave, g.pressure, tier);
            g.manifestIndex = 0;
            g.waveKills = 0;
            g.waveTargets = g.manifest.length;
            g.ammo = Math.max(1, Math.round(
              ammoForWave(g.manifest, g.wave, g.ammoMul, anthemRef.current, g.pressure) * 0.75));
            g.cardPending = 1600;
            g.nextSpawn = timeMs + 1600;
            g.lastBreathWave = -99;
            g.damageAtWaveStart = g.damageTaken;
            g.bombDropDone = false;
            g.nextDisruptAt = Math.max(g.nextDisruptAt, timeMs + 15000);
            markWave(runClockRef.current, performance.now(), g.wave);
          }
        }

        // All speeds are px/second and integrated with dt — a 60Hz and a 120Hz device
        // now see identical world speed. The dt cap stops a frame hitch from
        // teleporting a drone past a blast it should have been caught by.
        const dt = timeMs - g.lastTime;
        g.lastTime = timeMs;
        // Shake decays per frame, so it has to be re-based onto dt or a 120 Hz
        // phone calms down in half the time.
        if (g.screenShake > 0) g.screenShake *= Math.pow(0.9, dt / 16.667);
        if (g.screenShake < 0.5) g.screenShake = 0;
        // The relief winds down over a full minute: no cliff, no punishment.
        if (g.relief > 0) g.relief = Math.max(0, g.relief - dt / 14000);

        // Cheat detection is a storm-only rule. Shore and sea are for
        // unwinding, and late waves are too dense for a pace signal to mean
        // anything anyway. Soft drains ammo; hard cuts the inflated score.
        if (g.mode === 'hard' && g.relief <= 0 && timeMs - lastCheatCheckRef.current > 1000) {
          lastCheatCheckRef.current = timeMs;
          cheatRef.current.score(timeMs, g.score, (timeMs - g.startedAt) / 1000);
          const level = isCheat(cheatRef.current, timeMs);
          if (level !== cheatLevelRef.current) {
            cheatLevelRef.current = level;
            if (level === 'soft') {
              g.ammo = Math.max(1, g.ammo - 3);
            } else if (level === 'hard') {
              g.score = Math.round(g.score * 0.2);
              g.ammo = Math.max(1, Math.round(g.ammo * 0.5));
              chillUntilRef.current = timeMs + 1500;
            }
            // The score and ammo already paid for the cadence; nothing is shown.
          }
        }
        if (g.migFlash > 0) g.migFlash = Math.max(0, g.migFlash - dt);
        const s = Math.min(dt, 50) / 1000;

        // A queued truck move waits until the breath is over.
        if (g.truckMoveAt > 0 && timeMs >= g.truckMoveAt) {
          g.truckMoveAt = 0;
          g.truckX = g.pendingTruckX;
          g.truckTargetX = g.pendingTruckTarget;
          g.truckFace = g.pendingTruckFace;
          playTruckEngine(truckEngineRef.current, g.muted);
        }

        // Each wave the truck drives in from whichever side is farther from
        // its new spot. After parking, it nudge-dodges the lowest nearby threat.
        // Velocity is integrated with a capped acceleration, so the stop is a
        // real deceleration rather than a snap — the spring below feeds on it.
        const prevVX = g.truckVX;
        const toTarget = g.truckTargetX - g.truckX;
        const wantVX = clamp(toTarget * 3.2, -TRUCK_DRIVE_SPEED, TRUCK_DRIVE_SPEED);
        const accelMax = 760;
        g.truckVX += clamp(wantVX - g.truckVX, -accelMax * s, accelMax * s);
        if (Math.abs(toTarget) < 1.2 && Math.abs(g.truckVX) < 24) {
          g.truckVX = 0;
          g.truckX = g.truckTargetX;
        } else {
          g.truckX += g.truckVX * s;
        }
        g.truckSpin += (g.truckVX * s) / (WHEEL_RADIUS * TRUCK_SCALE);

        // Damped spring on the body angle, driven by longitudinal acceleration.
        const longAccel = s > 0 ? (g.truckVX - prevVX) / s : 0;
        const kSpring = 120, cDamp = 13;
        g.truckPitchV += (-kSpring * g.truckPitch - cDamp * g.truckPitchV - longAccel * 0.003) * s;
        g.truckPitch = clamp(g.truckPitch + g.truckPitchV * s, -0.05, 0.05);

        if (Math.abs(toTarget) < 0.5 && g.truckVX === 0) {
          const centre = w / 2 + g.truckX;
          let threat: Enemy | null = null;
          for (const e of g.enemies) {
            if (e.kind === 'aviation' || e.y <= h * 0.55) continue;
            if (!threat || e.y > threat.y) threat = e;
          }
          if (threat && Math.abs(threat.x - centre) < 72) {
            const range = Math.max(36, (w - TRUCK_BODY_W) / 2 - 12);
            const dir = centre >= threat.x ? 1 : -1;
            g.truckTargetX = clamp(g.truckX + dir * 64, -range, range);
          }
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
        // Average help across the run, for the end card and the next run's seed.
        g.handicapSum += Math.max(0, g.pressure) * dt;
        g.handicapMs += dt;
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
          let target: Enemy | null = null;
          for (const e of g.enemies) {
            if (e.y <= 30 || e.y >= h - 90) continue;
            if (!target || e.y > target.y) target = e;
          }
          if (target) {
            const pivot = gunPivotAt(w, h, g.truckX, g.truckFace);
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
          // A wave must never stand still. Every gate below has a reason to wait
          // a moment — a card owed, a hold, the portal's reveal, the false calm —
          // but a gate that waits with an empty sky for six seconds is a wedge,
          // and the player reads it as the game having nothing left to say.
          //
          // The Starlink fall is exempt: eight seconds of an empty sky is the
          // cutscene, and clearing the hold here killed the portal outright.
          if (g.holdKind !== 'starlink' && g.enemies.length === 0
            && (g.cardPending > 0 || g.holdKind || g.disruptKind || timeMs < g.calmUntil)) {
            if (g.stallSince === 0) g.stallSince = timeMs;
            if (timeMs - g.stallSince > 6000) {
              g.stallSince = 0;
              g.cardPending = 0;
              g.holdKind = null;
              g.holdUntil = 0;
              g.calmUntil = 0;
              if (g.disruptKind) { g.disruptKind = null; setDisruptionKind(null); }
              g.nextSpawn = timeMs;
            }
          } else {
            g.stallSince = 0;
          }
          if (g.cardPending > 0 || g.waveFlashTimer > 0) {
            // A card is owed or readable: the wave has not started yet, so
            // nothing arrives while the sky is still being announced.
            g.nextSpawn = timeMs + 300;
          } else if (g.holdKind) {
            // A hold is a held tableau: nothing new arrives while the blackout
            // counts down or the Starlink craft is failing. The event is the
            // only thing on screen, which is what makes it read.
            g.nextSpawn = timeMs + 300;
          } else if (g.disruptKind && timeMs < g.disruptSpawnAt) {
            // The reveal: hold the attack for a beat, not a third of the show.
            g.nextSpawn = timeMs + 300;
          } else if (timeMs < g.calmUntil) {
            // The false calm after the all-clear.
            g.nextSpawn = timeMs + 300;
          } else if (g.manifestIndex < g.manifest.length) {
            // A sustained chorus folds the stream into tight groups: lots of
            // drones, one clean shot, combo after combo. The smoothed zone
            // reading means this now happens with the song, not once per
            // playlist cycle when the anthem happens to be playing.
            const surge = g.zoneEase >= 2.35;
            const pressing = timeMs < g.onslaughtUntil;
            const throttled = g.disruptKind === 'starlink';
            // The punchline doubles the chorus, but a first group of eight in
            // a sky that was empty a second ago is a guaranteed leak. Cap it.
            // One pointer is not three fingers. A mouse fires one shot at a
            // time, so the tempo a phone player meets with taps is a wall of
            // targets under a cursor: arrivals come in pairs, and the queue
            // between them breathes. Touch keeps the original numbers.
            const solo = mouseModeRef.current;
            // A Starlink outage is a stream, not a wall: two at a time out of
            // the portal, with a beat between groups. Four landing together as
            // the portal opens was the "impossible, basically death" report.
            const groupSize = Math.min(
              solo ? 2 : (throttled ? 2 : pressing ? 5 : 4),
              (surge && g.wave > 1 ? (zone >= 2.6 ? 3 : 2) : 1) * (pressing ? 2 : 1),
            );
            // A swarm card promises four at once, so its four are one spawn,
            // not four turns of the queue. A mouse gets two, and the rest of
            // that swarm follows in its own group.
            let swarmRun = 0;
            for (let s = g.manifestIndex; s < g.manifest.length && g.manifest[s].kind === 'swarm'; s++) swarmRun++;
            const group = Math.max(groupSize, Math.min(solo ? 2 : 4, swarmRun));
            const waveRamp = 1 + (g.wave - 1) * 0.06;
            const anchorX = Math.random() * (w - 120) + 60;

            for (let k = 0; k < group && g.manifestIndex < g.manifest.length; k++) {
              const spec = g.manifest[g.manifestIndex++];
              const width = 30 * spec.scale; const height = 30 * spec.scale;
              // Pressure and music used to stack into a near-stall on some
              // ordnance. Keep a floor so nothing crawls down the screen.
              const minVy = spec.speed >= 2 ? 140 : 70;
              // Lesson 1 is played for speed, not endurance: the first wave's
              // threats actually move, so it teaches lead instead of waiting.
              const waveSpeed = g.wave === 1 ? 2 : 1;
              let vy = Math.max(minVy * (g.wave === 1 ? 1.7 : 1),
                (Math.random() * 0.5 + 1.0) * spec.speed * waveRamp * waveSpeed
                * speedScale(g.pressure) * tierSpeed(tier) * 60
                * (1 - 0.21 * g.surgeEase) / (1 + Math.max(0, g.zoneEase - 2) * 0.1));

              // Straight flyers go straight down. The old random ±30 px/s made
              // every drone look like it was drifting off its aim.
              let vx = 0;
              let x = Math.random() * (w - width) + width / 2;
              let phase = 0;

              if (surge && spec.kind !== 'aviation' && spec.kind !== 'diver') {
                // Perfect formation: even spacing, no sideways drift, one phase.
                x = clamp(anchorX + (k - (group - 1) / 2) * (width + 4), width / 2, w - width / 2);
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
              } else if (spec.kind === 'diver') {
                // Comes in from a side, low and quick, and grows as it closes:
                // the first threat that reads as depth rather than a falling icon.
                const dir = Math.random() < 0.5 ? 1 : -1;
                vx = dir * (170 + Math.random() * 70) * waveRamp / tierDelay(tier);
                vy = 70 + Math.random() * 40;
                x = dir > 0 ? -width : w + width;
              }

              const starlink = g.disruptKind === 'starlink';
              // A Starlink outage pulls the spawn point far down the screen:
              // less warning before a threat reaches the city line.
              const warping = (WARP_KINDS.has(spec.kind) || starlink) && spec.kind !== 'aviation';
              let spawnY: number;
              if (spec.kind === 'aviation') {
                spawnY = h * (0.12 + Math.random() * 0.2);
              } else if (spec.kind === 'diver') {
                spawnY = h * (0.1 + Math.random() * 0.22);
              } else if (warping) {
                // Starlink now forbids spawning at the tear: the override below
                // places every threat at the portal.
                spawnY = h * 0.45;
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
              if (starlink && spec.kind !== 'aviation') {
                // Everything pours out of the portal and fans out to different
                // spots on the ground, so the eye follows one line per threat
                // instead of watching the whole top edge. A MiG still enters
                // from the side: a jet does not come out of a satellite hole.
                const portalX = w / 2 + Math.sin(timeMs / 900) * w * 0.02;
                const portalY = h * 0.40;
                // The hole is a disc, not a pixel: spread the exits across it.
                const ang = Math.random() * Math.PI * 2;
                const rad = Math.sqrt(Math.random());
                x = portalX + Math.cos(ang) * rad * w * 0.11;
                spawnY = portalY + Math.sin(ang) * rad * h * 0.05;
                const targetX = 30 + Math.random() * (w - 60);
                const dx = targetX - x;
                const dy = (h - 70) - spawnY;
                const len = Math.hypot(dx, dy) || 1;
                const sp = Math.max(vy, 190 + Math.random() * 90);
                vx = (dx / len) * sp;
                vy = Math.max(140, (dy / len) * sp);
              }
              // A missed MiG comes back wounded: each pass that escapes lowers
              // its HP by one (floor 1), so a player who cannot lead the jet
              // still gets it on the next fly-by.
              const spawnHp = spec.kind === 'aviation'
                ? Math.max(1, spec.hp - (g.migAssists || 0))
                : spec.hp;
              g.enemies.push({
                id: g.enemyCount++, kind: spec.kind, hp: spawnHp, maxHp: spawnHp, phase,
                x, y: spawnY, vx, vy, width, height,
                warp: warping ? WARP_MS : 0,
              });
              g.byKind[spec.kind].seen++;
              if (warping) spawnExplosion(x, spawnY, '#22d3ee', starlink ? 12 : 8, 3);
              // Tell the renderer exactly where this one came out, so the
              // portal flares at the throat instead of guessing at its centre.
              if (starlink && spec.kind !== 'aviation') {
                g.spawnPulses.push({ x, y: spawnY, born: timeMs });
                if (g.spawnPulses.length > 8) g.spawnPulses.shift();
              }
            }

            let baseDelay = 1650 * delayScale(g.pressure) / tierDelay(tier)
              * (1 + 0.21 * g.surgeEase) / g.boostEase;
            if (surge) baseDelay *= 1.35;
            // The intro wave keeps a tight rhythm; nobody should wait on it.
            if (g.wave === 1) baseDelay *= 0.5;
            else if (g.wave === 2) baseDelay *= 0.78;
            if (pressing) baseDelay *= 0.55;
            // A throttled uplink is a portal, not a flood: the same targets
            // leave it over the outage's whole window instead of all at once.
            // At 0.55 the portal was over before the first pair cleared the rim.
            if (throttled) baseDelay *= 1.15;
            // Same handicap as the group size: one cursor needs the gap between
            // arrivals to be a beat longer, or the queue never clears.
            if (solo) baseDelay *= 1.45;
            baseDelay = Math.max(g.wave === 1 ? 280 : 320, baseDelay - (g.wave * 90));
            g.nextSpawn = timeMs + Math.max(220, baseDelay);
          } else if (g.enemies.length === 0) {
            if (g.disruptKind || g.holdKind) {
              // A wave can dry up while an event is still running. Roll it over
              // and "…or not!" lands on the next wave's card, which reads as the
              // game heckling a level that has not started. Hold the clear.
              g.nextSpawn = timeMs + 300;
            } else if (g.wave === 1 && g.waveKills < 10) {
              // The first wave ends on ten kills, not ten spawned targets. If
              // scouts escape, refill the lesson and keep going.
              const remaining = 10 - g.waveKills;
              g.manifest = buildManifest(1, g.pressure, tier).slice(0, remaining);
              g.manifestIndex = 0;
              g.waveTargets = 10;
              g.ammo += Math.ceil(remaining * 1.5);
              g.nextSpawn = timeMs + 900;
            } else if (g.wave >= MAX_WAVE && g.waveKills > 0) {
              // The last wave is cleared. Do not cut to the card on the frame the
              // final drone dies: that is the adrenaline peak, and the win used
              // to arrive as a surprise. Play the held sky for two seconds with
              // "SKY HELD" over it, then hand over to the card.
              if (g.winAt === 0) {
                // The final kill is still a fireball: the held sky starts when
                // the sky is actually held. Fall through rather than return:
                // the blast list is pruned further down, and returning here
                // meant the fireball that triggered the wait could never
                // expire — wave 21 froze for good, input still live.
                if (!skyBusy()) {
                  g.winAt = timeMs + 2000;
                  g.flashRed = 0;
                  g.screenShake = 0;
                  setFinalScore(g.score);
                  captureEndStats(true);
                  g.floatingTexts.push({
                    id: 'sky-held', text: 'SKY HELD', x: w / 2, y: h * 0.34, life: 2000, big: true,
                  });
                  try {
                    window.parent.postMessage({ type: 'ODESAPLAY_STING', track: 'anthem' }, window.location.origin);
                  } catch {}
                }
              } else if (timeMs >= g.winAt && !g.gameOverReported) {
                g.gameOverReported = true;
                notifyMusicPaused(false);
                setGameState('win');
                if (window.Odesa) window.Odesa.gameOver(g.score, g.wave);
              }
            } else if (g.wave >= MAX_WAVE) {
              // Seeded at wave 21 but nothing was ever shot down — a fast
              // restart must not insta-win. Re-seed the wave and play it.
              g.manifest = buildManifest(g.wave, g.pressure, tier);
              g.manifestIndex = 0;
              g.waveTargets = g.manifest.length;
              g.ammo = ammoForWave(g.manifest, g.wave, g.ammoMul, anthemRef.current, g.pressure);
              g.nextSpawn = timeMs + 1200;
            } else {
              markWave(runClockRef.current, performance.now(), g.wave);
              g.wave++;
              try {
                const seen = parseInt(localStorage.getItem('drones_max_wave') || '1', 10) || 1;
                if (g.wave > seen) localStorage.setItem('drones_max_wave', String(Math.min(MAX_WAVE, g.wave)));
              } catch (e) {}
              g.manifest = buildManifest(g.wave, g.pressure, tier);
              g.manifestIndex = 0;
              g.waveKills = 0;
              g.waveTargets = g.manifest.length;
              g.ammo = ammoForWave(g.manifest, g.wave, g.ammoMul, anthemRef.current, g.pressure);
              g.health = Math.min(100, g.health + 10);
              g.nextDisruptAt = Math.max(g.nextDisruptAt, timeMs + 18000);
              g.bombDropDone = false;
              const spot = rollTruckSpot();
              // New types get a longer, graphic announcement — a name alone
              // vanishes before an expert has read it.
              const fresh = waveNewTypes(g.wave, g.pressure, tier)
                .filter(k => g.manifest.some(d => d.kind === k));
              // Nothing flies while the card is still readable: the first
              // threat only arrives as it finishes fading.
              const cardMs = fresh.length ? 3200 : 1600;
              g.nextSpawn = timeMs + cardMs;
              // A breath belongs to the end of a level that actually bit. The
              // old test also demanded health under 60, so a brutal wave that
              // happened to leave you at 64 got no breath and a mild one at 58
              // did — the one thing the player felt was randomness. Now the
              // wave's own damage decides, scaled by how late it is, and a
              // three-wave cooldown keeps it rare.
              const hurt = g.damageTaken - g.damageAtWaveStart;
              g.damageAtWaveStart = g.damageTaken;
              const breathLine = 30 + g.wave * 1.5;
              const wantsBreath = hurt >= breathLine && g.wave - g.lastBreathWave >= 3
                // One thing at a time: a sky event owns the screen this wave,
                // and a breath landing inside it read as three things at once.
                && !g.starlinkQueued && !g.holdKind && !g.disruptKind && !breathOnRef.current;
              if (wantsBreath) {
                g.lastBreathWave = g.wave;
                const breathEndsAt = timeMs + cardMs + 4200;
                g.nextSpawn = Math.max(g.nextSpawn, breathEndsAt);
                // The truck waits its turn: no engine noise, no drive-in
                // behind the breathing circle.
                g.truckMoveAt = breathEndsAt;
                g.pendingTruckX = spot.x;
                g.pendingTruckTarget = spot.target;
                g.pendingTruckFace = spot.face;
                if (breathDelayRef.current) clearTimeout(breathDelayRef.current);
                if (breathTimerRef.current) clearTimeout(breathTimerRef.current);
                // The card reads first, then the breath: two overlays at once
                // hid the announcement of the wave that follows.
                breathDelayRef.current = setTimeout(() => {
                  breathDelayRef.current = null;
                  setBreathOn(true);
                  breathTimerRef.current = setTimeout(() => {
                    breathTimerRef.current = null;
                    setBreathOn(false);
                  }, 4200);
                }, cardMs);
              } else {
                g.truckX = spot.x;
                g.truckTargetX = spot.target;
                g.truckFace = spot.face;
                playTruckEngine(truckEngineRef.current, g.muted);
              }
              g.threatKind = fresh.length ? fresh[0] : null;
              g.waveFlashStart = timeMs;
              g.waveFlashTimer = 0;
              // The card waits for the last explosion of the wave that just
              // ended to finish burning. It starts on the frame after that.
              g.cardPending = cardMs;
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
            } else if (g.mode !== 'hard') {
              // Shore and sea are the honest sky: the round keeps going past
              // the tapped point and only stops on something, or off the edge. A flight
              // that somehow lingers is retired so nothing hovers.
              if (m.x < -24 || m.x > w + 24 || m.y < -24 || m.y > h + 24
                || timeMs - m.born > 3000) {
                g.missiles.splice(i, 1);
                continue;
              }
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
              g.missiles.splice(i, 1);
            }
          }
        }

        // One removal point for the whole enemy walk. Splicing inside it was
        // what let a MiG clearance remove the indices under the outer loop and
        // leave the dead MiG alive to score again. Kills are collected by id
        // and dropped once, after the walk.
        deadIds.clear();
        for (let i = g.enemies.length - 1; i >= 0; i--) {
          const e = g.enemies[i];
          if (deadIds.has(e.id)) continue;
          e.x += e.vx * s; e.y += e.vy * s;
          // Bombs fall like bombs, not like balloons: gravity keeps the last
          // stretch short instead of a three-second crawl.
          if (e.kind === 'kab' && e.vy < 520) e.vy += 240 * s;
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

          if (e.warp > 0) e.warp = Math.max(0, e.warp - Math.min(dt, 50));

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
                const bx = clamp(((b + 0.5) / count) * w, bw / 2, w - bw / 2);
                const by = h * 0.16 + (b % 3) * 34;
                g.enemies.push({
                  id: g.enemyCount++, kind: 'kab', hp: spec.hp, maxHp: spec.hp,
                  phase: 0, x: bx, y: by, vx: 0,
                  vy: Math.max(220, (Math.random() * 0.4 + 1) * spec.speed * ramp
                    * speedScale(g.pressure) * tierSpeed(tier) * 60),
                  width: bw, height: bw, warp: 0,
                });
                g.byKind.kab.seen++;
                spawnExplosion(bx, by, '#fdba74', 8);
              }
            }
            // The warning pass leaves the far edge without hitting the city.
            if ((e.vx > 0 && e.x > w + e.width) || (e.vx < 0 && e.x < -e.width)) {
              if (e.kind === 'aviation') g.migAssists = Math.min(3, (g.migAssists || 0) + 1);
              deadIds.add(e.id);
              continue;
            }
          } else if (e.kind === 'diver') {
            // Depth: the closer it gets, the bigger it reads. Hitbox follows.
            const depth = clamp(e.y / (h - 60), 0, 1);
            e.z = 0.55 + depth * 1.05;
            const cw = 30 * DRONES.diver.scale * e.z;
            e.width = cw; e.height = cw;
            if (e.x < -e.width || e.x > w + e.width) {
              deadIds.add(e.id);
              continue;
            }
          } else if (e.x < 0 || e.x > w) {
            e.vx *= -1;
          }

          // From wave 10 the whole sky gets depth: everything reads small at
          // the horizon and grows as it closes. The hitbox follows the art, so
          // a far drone is genuinely a smaller target.
          if (g.wave >= 10 && e.kind !== 'diver') {
            const depth = clamp(e.y / (h - 60), 0, 1);
            e.z = 0.74 + depth * 0.46;
            const base = 30 * DRONES[e.kind].scale;
            e.width = base * e.z;
            e.height = base * e.z;
          }

          // Nothing may drift off the side and hang there: a threat that leaves
          // the field is invisible but still counts as alive, so the wave never
          // ends. Hold every faller inside the frame; only the two crossing
          // kinds (MiG, diver) are allowed to leave.
          if (e.kind !== 'aviation' && e.kind !== 'diver') {
            const half = Math.max(10, e.width / 2);
            if (e.x < half) {
              e.x = half;
              if (e.vx < 0) e.vx = -e.vx;
            } else if (e.x > w - half) {
              e.x = w - half;
              if (e.vx > 0) e.vx = -e.vx;
            }
          }

          // The city line is where the art stops, not where its centre is. A
          // long missile is drawn centred on y, so testing y alone let half of
          // it sink through the ground before the leak registered. The engine
          // knows how far each threat reaches below its own centre; the nose
          // hits the ground, and then it is a leak.
          const ground = h - 60;
          const halfH = engineRef.current
            ? engineRef.current.threatHalfHeight(e.kind, DRONES[e.kind].scale * (e.z ?? 1), g.wave <= 5)
            : e.height / 2;
          if (e.y + halfH > ground) {
            // A doomed MiG's last salvo: it hit the dirt and takes the block
            // with it. Some of these are white-flash bombs.
            if (e.doom) {
              g.blasts.push({
                id: Math.random(), x: e.x, y: ground, born: timeMs,
                style: 'bloom', kind: 'kab', mid: 0xffb060, tint: 0xfdba74,
                droneScale: 1.4, radius: Math.min(260, w * 0.55), seed: Math.random() * Math.PI * 2,
                retro: g.wave <= 5,
              });
              g.blasts.push({
                id: Math.random(), x: clamp(e.x + (Math.random() - 0.5) * 120, 40, w - 40), y: ground, born: timeMs,
                style: 'advanced', kind: 'kab', mid: 0xff9040, tint: 0xfdba74,
                droneScale: 1.2, radius: Math.min(150, w * 0.34), seed: Math.random() * Math.PI * 2,
                retro: g.wave <= 5,
              });
              if (e.flash) g.migFlash = Math.max(g.migFlash, 420);
              g.screenShake = Math.max(g.screenShake, e.flash ? 30 : 20);
              playSound('explosion', g.muted, e.flash ? 2.1 : 1.5);
              triggerHaptic('hit');
              spawnExplosion(e.x, h - 62, '#fdba74', 40);
              g.groundHits.push({ x: e.x, born: timeMs });
              g.health -= 10; g.damageTaken += 10;
              deadIds.add(e.id);
              continue;
            }
            g.perf.push({ t: timeMs, kind: 'leak' });
            g.leaks++;
            if (g.wave === 1 && g.tutorialStreak > 0) {
              g.tutorialStreak = 0;
              g.assistTargetId = null;
            }
            if (SPOTTER_KINDS.has(e.kind)) {
              // A scout that gets through pings and marks the next threat
              // instead of hurting the city. No damage, no ammo loss.
              const next = (() => {
                let best: Enemy | null = null;
                for (const o of g.enemies) {
                  if (o.id === e.id || o.y <= 20 || o.y >= h - 90) continue;
                  if (!best || o.y > best.y) best = o;
                }
                return best;
              })();
              if (next) {
                g.assistTargetId = next.id;
                g.assistPoint = { x: next.x, y: next.y };
                g.assistUntil = gameNow() + 1400;
              }
              g.floatingTexts.push({ id: Math.random().toString(), text: 'SPOTTED',
                x: e.x, y: e.y - 22, life: 900 });
              spawnExplosion(e.x, e.y, '#22d3ee', 10);
              playSound('shoot', g.muted, 0.4);
              deadIds.add(e.id);
              continue;
            }
            // Everything that reaches the city line rocks the skyline there:
            // the buildings take the hit, not the whole frame.
            g.groundHits.push({ x: e.x, born: timeMs });
            const hitTruck = Math.abs(e.x - (w / 2 + g.truckX)) < TRUCK_BODY_W / 2 + 12;
            const cost = Math.round(leakPenalty(g.wave) * (1 - 0.45 * Math.max(0, g.pressure)));
            if (hitTruck) {
              g.ammo = Math.max(0, g.ammo - cost);
              g.health -= 20; g.damageTaken += 20; g.flashRed = 1.0; g.screenShake = 30;
              // The "…or not!" punchline may hurt, it may never end the run:
              // five seconds of theatre is not a death sentence.
              if (timeMs < g.onslaughtUntil) g.health = Math.max(1, g.health);
              playSound('hit', g.muted); triggerHaptic('hit');
              spawnExplosion(e.x, e.y, '#ef4444', 30);
              g.floatingTexts.push({ id: Math.random().toString(), text: `-${cost}`, x: e.x, y: e.y, life: 1500, bullet: true });
            } else {
              g.health -= 10; g.damageTaken += 10; g.screenShake = 15;
              if (timeMs < g.onslaughtUntil) g.health = Math.max(1, g.health);
              playSound('hit', g.muted); triggerHaptic('hit');
              spawnExplosion(e.x, e.y, '#ef4444', 15);
            }
            deadIds.add(e.id);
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
              // No emoji: the canvas text cache sizes its atlas from the glyphs
              // it knows, and the flame fallback made the callout a wide plate
              // that the edge clamp then parked in the top-right corner.
              g.floatingTexts.push({ id: Math.random().toString(), text: `${TRANSLATIONS[g.currentLang].combo} ×${struck.hits}`, x: e.x, y: e.y, life: 1600, big: true });
            }

            if (e.hp <= 0) {
              const spec = DRONES[e.kind];
              g.byKind[e.kind].kills++;
              g.score += spec.score + (struck.precision ? 1 : 0);
              g.perf.push({ t: timeMs, kind: 'kill' });
              g.kills++;
              g.waveKills++;
              if (e.kind === 'aviation') {
                g.migAssists = 0;
                // Prize kill: slow motion, a cinematic blast and a shockwave
                // that takes out everything else in the sky.
                const bx = clamp(e.x, 96, Math.max(96, w - 96));
                const by = clamp(e.y, 72, h * 0.52);
                g.score += 30;
                g.migFlash = 900;
                g.screenShake = 22;
                playSound('explosion', g.muted, 1.9);
                triggerHaptic('kill');
                g.blasts.push({
                  id: Math.random(), x: bx, y: by, born: timeMs,
                  style: 'mig', kind: e.kind, mid: paletteFor(e.kind), tint: spec.tint,
                  droneScale: spec.scale,
                  radius: Math.min(120, w * 0.34), seed: Math.random() * Math.PI * 2,
                  retro: g.wave <= 5,
                });
                let shockBlasts = 0;
                for (let j = g.enemies.length - 1; j >= 0; j--) {
                  const o = g.enemies[j];
                  if (o.id === e.id || deadIds.has(o.id)) continue;
                  const os = DRONES[o.kind];
                  g.score += Math.max(1, Math.round(os.score / 2));
                  g.kills++; g.waveKills++;
                  g.byKind[o.kind].kills++;
                  // A MiG kill clears the whole sky. Drawing a full blast for
                  // every drone at once melted weaker GPUs (a lost context at
                  // wave 13), so only the nearest few get the show.
                  if (shockBlasts < 8) {
                    shockBlasts++;
                    g.blasts.push({
                      id: Math.random(), x: o.x, y: o.y, born: timeMs,
                      style: styleForKind(o.kind, g.wave), kind: o.kind,
                      mid: paletteFor(o.kind), tint: os.tint,
                      droneScale: os.scale,
                      radius: clamp(55 * os.scale, 40, 110), seed: Math.random() * Math.PI * 2,
                      retro: g.wave <= 5,
                    });
                  }
                  deadIds.add(o.id);
                }
                g.assistTargetId = null;
                g.assistMissileId = null;
                g.floatingTexts.push({ id: Math.random().toString(), text: '+30',
                  x: bx, y: by - 80, life: 1600, big: true });
                // Sometimes the MiG sees the shot coming and dumps its load on
                // the way down. Those bombs land on the city line with a
                // full-width blast; one of them can white-flash the screen.
                if (Math.random() < 0.6) {
                  const n = Math.random() < 0.4 ? 3 : 2;
                  for (let b = 0; b < n; b++) {
                    const bw = 30 * DRONES.kab.scale;
                    g.enemies.push({
                      id: g.enemyCount++, kind: 'kab', hp: 1, maxHp: 1, phase: 0,
                      x: clamp(bx + (b - (n - 1) / 2) * 38, bw / 2, w - bw / 2),
                      y: by + 14, vx: b % 2 ? 26 : -26, vy: 560 + Math.random() * 160,
                      width: bw, height: bw, warp: 0,
                      doom: true, flash: b === 0 && Math.random() < 0.65,
                    });
                    g.byKind.kab.seen++;
                  }
                }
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
                droneScale: spec.scale,
                radius: clamp(
                  42 * spec.scale * boost * (0.5 + Math.min(20, g.wave - 1) / 20 * 0.5),
                  16, 78,
                ),
                seed: Math.random() * Math.PI * 2,
                retro: g.wave <= 5,
              });
              g.screenShake = Math.max(g.screenShake, Math.min(7, 3 + g.wave * 0.16));
              if (spec.score > 1) {
                g.floatingTexts.push({ id: Math.random().toString(), text: `+${spec.score}`, x: e.x, y: e.y - 30, life: 900 });
              }
              deadIds.add(e.id);
            } else {
              playSound('hit', g.muted, 0.5);
              spawnExplosion(e.x, e.y, '#fcd34d', 8);
            }
          }
        }
        g.enemies = removeDead(g.enemies, deadIds);

        // Confidence shortcut: three clean kills and wave 1 is done. A player
        // who can already lead a target should not sit through the lesson.
        if (g.wave === 1 && g.waveKills >= 3 && g.leaks === 0) {
          g.waveKills = 10;
          g.enemies.length = 0;
          g.manifest = [];
          g.manifestIndex = 0;
          g.helperCircle = null;
          g.tutorialStreak = 3;
        }

        // Particles carry px-per-frame values: scale them by real frame time or
        // a 120 Hz phone halves their reach and their life.
        const particleScale = Math.min(6, dt / 16.667);
        for (let i = g.particles.length - 1; i >= 0; i--) {
          const p = g.particles[i];
          p.x += p.vx * particleScale;
          p.y += p.vy * particleScale;
          p.life -= p.decay * particleScale;
          if (p.life <= 0) g.particles.splice(i, 1);
        }

        for (let i = g.groundHits.length - 1; i >= 0; i--) {
          if (timeMs - g.groundHits[i].born > 1500) g.groundHits.splice(i, 1);
        }

        for (let i = g.floatingTexts.length - 1; i >= 0; i--) {
          const ft = g.floatingTexts[i];
          // Position is chosen in syncVisuals; keep the anchor steady so a
          // callout never jumps from above the blast to below it mid-fade.
          ft.life -= dt;
          if (ft.life <= 0) { g.floatingTexts.splice(i, 1); }
        }

        if (g.flashRed > 0) g.flashRed = Math.max(0, g.flashRed - dt / 500);
        if (g.waveFlashTimer > 0) g.waveFlashTimer -= dt;
        // A card that was held back for the fireball starts here, and the wave
        // waits with it: nothing new flies while its announcement is readable.
        if (g.cardPending > 0 && !skyBusy()) {
          g.waveFlashTimer = g.cardPending;
          g.waveFlashStart = timeMs;
          g.cardPending = 0;
          g.nextSpawn = Math.max(g.nextSpawn, timeMs + g.waveFlashTimer);
        }
        if (g.lowAmmoTimer > 0) g.lowAmmoTimer -= dt;

        // Live motion probe: ordnance should show vx ~0 and rotation 0.
        if (isDebug()) {
          const motion = ((window as any).__threatMotion ||= {});
          for (const kind of STRAIGHT_KINDS) {
            const e = g.enemies.filter(o => o.kind === kind).slice(-1)[0];
            motion[kind] = e
              ? { vx: +e.vx.toFixed(2), vy: +e.vy.toFixed(2),
                  x: +e.x.toFixed(1), rotation: 0 }
              : null;
          }
        }
      };

      // Views the renderer reads synchronously inside one sync() call. Reusing
      // the arrays and their objects removes the per-frame garbage the old
      // five .map() calls produced at 60 fps.
      const enemyViews: EnemyView[] = [];
      const missileViews: MissileView[] = [];
      const particleViews: ParticleView[] = [];
      const blastViews: EngineBlastView[] = [];
      const textViews: TextView[] = [];
      const pulseViews: SpawnPulseView[] = [];

      const syncVisuals = () => {
        const g = game.current;
        const w = engineW;
        const h = engineH;
        const eng = engineRef.current;
        if (!eng) return;
        const isPaused = pausedRef.current || airPausedRef.current || alertCardRef.current;
        // Holding the pause card to look keeps the sky alive: the game clock is
        // stopped, so the sky gets wall time and its own shaders keep turning.
        // Content ages are game time, always. Handing the wall clock in here
        // during a hold-to-view made every blast instantly ancient (age =
        // wall - game time), so the fire vanished and only bullets were left.
        const now = gameNow();
        const tx = TRANSLATIONS[g.currentLang];

        let ei = 0;
        for (const e of g.enemies) {
          const spec = DRONES[e.kind];
          const lateral = (e.kind === 'weaver' || e.kind === 'fpv')
            ? Math.cos(e.phase) * 90 * (e.kind === 'fpv' ? 2.4 : 1.4)
            : e.vx;
          const bank = clamp(Math.atan2(-lateral, Math.max(1, e.vy)) * 0.35, -0.35, 0.35);
          const angle = STRAIGHT_KINDS.has(e.kind)
            ? 0
            : e.kind === 'aviation'
              // The MiG art is a side view, nose left. It mirrors, it does not
              // rotate: a 180° turn puts it belly-up, which is the smear.
              ? Math.sin(now * 0.002 + e.id) * 0.03
              : e.warp > 0
                ? 0
                : bank + Math.sin(now * 0.004 + e.id * 1.7) * 0.025;
          let scale = spec.scale * (e.z ?? 1);
          let alpha = 0.5 + 0.5 * (e.hp / e.maxHp);
          let tint = spec.tint;
          if (e.warp > 0) {
            const p = 1 - e.warp / WARP_MS;
            // A settle, not a punch: the old curve jumped from 8% to 118% and
            // read as a cannon shot. Start closer to size, overshoot 2%.
            const grow = p < 0.75
              ? 0.55 + (p / 0.75) * 0.47
              : 1.02 - ((p - 0.75) / 0.25) * 0.02;
            scale = spec.scale * grow;
            alpha = Math.min(1, 0.45 + p * 1.6);
            tint = p < 0.15 ? 0xffffff : spec.tint;
          }
          const v = (enemyViews[ei] ||= {
            id: 0, kind: '', x: 0, y: 0, angle: 0, scale: 1, alpha: 1, tint: 0,
          });
          v.id = e.id; v.kind = e.kind; v.x = e.x; v.y = e.y;
          v.angle = angle; v.scale = scale; v.alpha = alpha; v.tint = tint;
          v.flip = e.kind === 'aviation' && e.vx > 0;
          ei++;
        }
        enemyViews.length = ei;

        let mi = 0;
        for (const m of g.missiles) {
          const v = (missileViews[mi] ||= {
            x: 0, y: 0, vx: 0, vy: 0, state: 'flying', radius: 0, hits: 0, alpha: 1,
          });
          v.x = m.x; v.y = m.y; v.vx = m.vx; v.vy = m.vy;
          v.state = m.state; v.radius = m.radius; v.hits = m.hits ?? 0; v.alpha = 1;
          mi++;
        }
        missileViews.length = mi;

        let pi = 0;
        for (const p of g.particles) {
          const v = (particleViews[pi] ||= { x: 0, y: 0, life: 0, color: 0xffffff });
          v.x = p.x; v.y = p.y; v.life = p.life;
          v.color = typeof p.color === 'number' ? p.color : parseInt(String(p.color).replace('#', ''), 16) || 0xffffff;
          pi++;
        }
        particleViews.length = pi;

        let bi = 0;
        for (const b of g.blasts) {
          const v = (blastViews[bi] ||= {
            id: 0, x: 0, y: 0, born: 0, style: 'simple', radius: 0, seed: 0, kind: '', tint: 0,
          });
          v.id = b.id; v.x = b.x; v.y = b.y; v.born = b.born; v.style = b.style;
          v.radius = b.radius; v.seed = b.seed; v.kind = b.kind; v.tint = b.tint; v.retro = b.retro;
          bi++;
        }
        blastViews.length = bi;

        let ti = 0;
        for (const ft of g.floatingTexts) {
          const v = (textViews[ti] ||= { text: '', x: 0, y: 0, life: 0, maxLife: 1500 });
          v.text = ft.text; v.x = ft.x; v.y = ft.y; v.life = ft.life;
          v.maxLife = ft.big ? 1600 : 1500; v.big = ft.big; v.bullet = ft.bullet;
          ti++;
        }
        textViews.length = ti;

        let si = 0;
        for (const sp of g.spawnPulses) {
          if (now - sp.born > 520) continue;
          const v = (pulseViews[si] ||= { x: 0, y: 0, born: 0 });
          v.x = sp.x; v.y = sp.y; v.born = sp.born;
          si++;
        }
        pulseViews.length = si;

        const showCard = g.waveFlashTimer > 0;
        const hint = !showCard && g.wave === 1 && !g.hintDone && !g.threatKind
          && now - g.startedAt < 6000
          ? (mouseModeRef.current ? tx.clickDroneToSaveCity : tx.tapDroneToSaveCity) : '';
        const kind = g.threatKind;
        let waveSub = '';
        let waveTitle = showCard ? `WAVE ${g.wave}` : '';
        if (showCard) {
          if (kind) {
            // The wave is what the player needs to place themselves; the new
            // threat is the news inside it. The card used to headline "NEW
            // THREAT" with no wave number anywhere, so a player could not tell
            // whether they were on wave 4 or 14. The art already names the
            // threat, so the subtitle only has to confirm it.
            const key = `drone${kind[0].toUpperCase()}${kind.slice(1)}`;
            waveTitle = `WAVE ${g.wave}`;
            waveSub = `${tx.newThreat} · ${(tx as unknown as Record<string, string>)[key] || kind}`;
          } else if (g.wave === 1) {
            waveSub = tx.tapDroneToSaveCity;
          } else if (g.wave === 2) {
            // The first all-clear gag, right after the intro wave.
            waveSub = tx.jokeAllClear;
          } else if (g.wave === 14) {
            // The truck gets its plates this wave; that is the repair story.
            waveSub = tx.armourFitted;
          } else {
            waveSub = (tx.waveWarnings[Math.min(g.wave, MAX_WAVE) - 1] || '').toUpperCase();
          }
        }

        eng.sync({
          now,
          // The sky's own fade (an outage easing in or out) keeps running while
          // paused; everything that belongs to the fight is gated on `paused`
          // inside the engine. A zero dt here froze a portal mid-fade if the
          // player paused as it opened.
          dt: frameDtRef.current,
          // On the menu the sky answers to the wave rail: picking wave 14
          // shows wave 14's sky behind the card, so the ramp is visible
          // before the first shot.
          wave: gameStateRef.current === 'menu' ? previewWaveRef.current : g.wave,
          hud: {
            wave: g.wave,
            score: g.score,
            ammo: g.ammo,
            health: g.health,
            mode: g.mode,
            waveKills: g.waveKills,
            waveTargets: g.waveTargets,
            waveFlash: showCard ? Math.min(1, g.waveFlashTimer / 600) : 0,
            waveTitle,
            waveSub,
            hint,
            threatKind: kind,
            lowAmmo: g.lowAmmoTimer > 0,
            outOfAmmo: g.ammo <= 0,
            adminTier: adminUnlockedRef.current ? tierRef.current : 0,
            tierSpeed: tierSpeed(tierRef.current),
            migBanner: g.migFlash > 250,
            migFlash: g.migFlash,
          },
          truck: { x: g.truckX, spin: g.truckSpin, visible: true, pitch: g.truckPitch, face: g.truckFace },
          alert: !!(airAlertRef.current?.active),
          groundHits: g.groundHits,
          enemies: enemyViews, missiles: missileViews, particles: particleViews,
          blasts: blastViews, texts: textViews,
          aim: gameStateRef.current === 'playing' && !isPaused && pointerRef.current.active
            ? { x: clamp(pointerRef.current.x + aimOffsetRef.current.x, 0, w),
                y: clamp(pointerRef.current.y + aimOffsetRef.current.y, 0, h),
                active: true }
            : null,
          mouse: mouseModeRef.current,
          quiet: !!skyCardRef.current,
          helper: g.helperCircle ? { x: g.helperCircle.x, y: g.helperCircle.y } : null,
          screenShake: isPaused ? 0 : g.screenShake,
          flashRed: g.flashRed,
          blackout: g.blackoutEase,
          migFlash: g.migFlash,
          event: (g.disruptKind as 'starlink' | 'blackout' | null) ?? null,
          banner: powerWarnRef.current > 0,
          // The portal sways on the same clock as the spawn override above, so
          // the hole and the threats leaving it never drift apart.
          // The portal sways on the wall clock so it keeps turning on the pause
          // card, where the game clock is stopped. Wider than before: at ±2% it
          // barely moved, and a lens that is not visibly moving cannot be seen
          // to bend anything.
          portalPos: g.disruptKind === 'starlink'
            ? { x: w / 2 + Math.sin(performance.now() / 1100) * w * 0.07, y: h * 0.40 }
            : null,
          spawnPulses: pulseViews,
          paused: isPaused,
          skyTurn: skyTurnRef.current,
        });
      };

      const loop = () => {
        if (isDestroyed) return;
        raf = requestAnimationFrame(loop);
        const now = performance.now();
        const realDt = Math.min(100, Math.max(0, now - lastNow));
        lastNow = now;
        frameDtRef.current = realDt || 16.7;
        // The sky turns on its own clock. Peeking is the one moment the player
        // is doing nothing but looking, so the turn is turned up: the same
        // rate, twenty times, which is a drift they can actually see.
        skyTurnRef.current += realDt * (pausedRef.current && peekRef.current ? 20 : 1);
        try {
          engineW = Math.max(1, parent.clientWidth);
          engineH = Math.max(1, parent.clientHeight);
          if (!pausedRef.current && !airPausedRef.current && !alertCardRef.current) {
            const g = game.current;
            // The ramp: smoothstep from 0 to 1 over the chosen window, so the
            // whole world — enemies, puffs, timers — eases in together.
            let ramp = 1;
            if (resumeRampAtRef.current > 0) {
              const ms = RESUME_RAMP_MS;
              const t = ms <= 0 ? 1 : (now - resumeRampAtRef.current) / ms;
              if (t >= 1) resumeRampAtRef.current = 0;
              else ramp = t * t * (3 - 2 * t);
            }
            const scale = (g.slowMoRemaining > 0 ? 0.25 : 1) * ramp;
            g.slowMoRemaining = Math.max(0, g.slowMoRemaining - realDt);
            gameClockRef.current += realDt * scale;
            updatePhysics(gameNow());
          }
          const eng = engineRef.current;
          if (eng) {
            if (game.current.wave !== lastWave) {
              lastWave = game.current.wave;
              eng.prebakeSky();
              // Every wave opens with a dry bar, so the truck's pipe refills it
              // in view instead of the gas being a first-run-only event.
              eng.resetBar();
            }
            // The sky is drawn every frame, paused or not: it is already being
            // computed and the frame keeps the drift, the shimmer and the
            // portal's sway. Only the game's clock is stopped, so nothing in
            // the fight moves. Freezing the whole frame made the pause screen a
            // still of a sky that was alive a second earlier.
            // The sky card is a still life: the engine is told to leave out
            // fire, bullets and smoke so the object under the spotlight is the
            // only thing in the hole.
            syncVisuals();
          }

          // A satellite is the one thing up there that is not the engine's: it
          // is a CSS animation, so it goes on crossing the sky while the pause
          // card is open. The spotlight was pinned where the press landed and
          // the craft slid out of its ring; re-aim it at the live glyph.
          const card = skyCardRef.current;
          if (card && card.kind === 'sat' && skySpotRef.current && skyRingRef.current) {
            const host = containerRef.current;
            let glyph: Element | null = null;
            for (const el of Array.from(document.querySelectorAll<HTMLElement>('[data-sat]'))) {
              if (el.dataset.sat === card.name) {
                glyph = el.querySelector('svg') ?? el;
                break;
              }
            }
            if (host && glyph) {
              const b = glyph.getBoundingClientRect();
              const hb = host.getBoundingClientRect();
              const x = b.left + b.width / 2 - hb.left;
              const y = b.top + b.height / 2 - hb.top;
              const r = Math.max(b.width, b.height) / 2;
              skySpotRef.current.style.background = skySpot(x, y, r);
              const ring = skyRingRef.current.style;
              ring.left = `${x - r - 12}px`;
              ring.top = `${y - r - 12}px`;
              ring.width = `${(r + 12) * 2}px`;
              ring.height = `${(r + 12) * 2}px`;
            }
          }

          // MiG engine: audible only while a jet is actually in the sky. The
          // ramp is per frame so the pass fades in and out instead of clicking.
          const migEl = migEngineRef.current;
          if (migEl) {
            const g = game.current;
            const flying = gameStateRef.current === 'playing'
              && !pausedRef.current && !airPausedRef.current && !alertCardRef.current
              && !g.muted && _soundEnabled
              && g.enemies.some(e => e.kind === 'aviation');
            migOnRef.current = flying;
            const target = flying ? 0.3 : 0;
            migEl.volume = Math.max(0, Math.min(1, migEl.volume + (target - migEl.volume) * 0.16));
            if (flying && migEl.paused) migEl.play().catch(() => {});
            else if (!flying && !migEl.paused && migEl.volume < 0.01) {
              migEl.pause();
              migEl.currentTime = 0;
            }
          }
        } catch (err) {
          if (!crashReported) {
            crashReported = true;
            logHost(`ticker error: ${String(err)}`);
            window.dispatchEvent(new CustomEvent('odesa:gpu-crash'));
          }
        }
        clockAnchorRef.current = now;
      };
      lastNow = performance.now();
      clockAnchorRef.current = lastNow;
      game.current.lastTime = gameNow();
      raf = requestAnimationFrame(loop);

      if (recoveringRef.current) {
        recoveringRef.current = false;
        setRecovering(false);
      }

    return () => {
      isDestroyed = true;
      if (announceTimerRef.current) clearTimeout(announceTimerRef.current);
      if (strikeOverTimerRef.current) clearTimeout(strikeOverTimerRef.current);
      if (fakeOutTimerRef.current) clearTimeout(fakeOutTimerRef.current);
      if (raf) cancelAnimationFrame(raf);
      removeInput?.();
      removeInput = null;
      engineRef.current?.destroy();
      engineRef.current = null;
      recoveringRef.current = false;
      setRecovering(false);
    };
  }, [gameState, engineVersion]);

  // The intro is a room with music, not a form. It loops until they commit.
  useEffect(() => {
    if (gameState === 'menu') requestMusic('nich', true);
  }, [gameState]);

  // Nobody pressed "deploy again" straight away. Give them a beat: the menu's
  // song returns and the button starts asking for the tap.
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (idleTimerRef.current) { clearTimeout(idleTimerRef.current); idleTimerRef.current = null; }
    if (gameState !== 'gameover' && gameState !== 'win') { setIdleCta(false); return; }
    idleTimerRef.current = setTimeout(() => {
      idleTimerRef.current = null;
      setIdleCta(true);
      // A win keeps its anthem; a loss is a place to land, so the sky song
      // comes back under the card.
      if (gameState === 'gameover') requestMusic('nich', true);
    }, 9000);
    return () => {
      if (idleTimerRef.current) { clearTimeout(idleTimerRef.current); idleTimerRef.current = null; }
    };
  }, [gameState]);

  // The same stats card is used on the intro and the end screen; only the
  // header and the CTA around it change.
  const threatLabels = Object.fromEntries((Object.keys(DRONES) as DroneKind[]).map(k => {
    const key = `drone${k[0].toUpperCase()}${k.slice(1)}`;
    return [k, (t as unknown as Record<string, string>)[key] || k];
  }));
  const lastRun = runs[runs.length - 1];
  const statsPreview = endStats ?? (lastRun ? {
    wave: lastRun.wave, kills: lastRun.kills, shots: lastRun.shots,
    hits: lastRun.hits, leaks: lastRun.leaks, combo: 0,
    accuracy: lastRun.accuracy, seconds: lastRun.seconds,
    counted: lastRun.counted, runNumber: runs.length,
    handicap: lastRun.handicap ?? 0, byKind: {},
  } : null);

  return (
    <div className={`absolute inset-0 flex justify-center bg-black touch-none select-none ${FINE_POINTER && gameState === 'playing' ? 'cursor-none' : ''}`}>
      {!isReady && <LoadingTrident className="absolute inset-0 bg-slate-900" />}
      {isReady && (
        <div ref={containerRef} className="relative w-full max-w-[430px] h-full overflow-hidden bg-slate-900 shadow-2xl">
          <AnimatePresence initial={false}>
            {gameState === 'menu' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 overflow-y-auto overscroll-contain bg-slate-900/45 z-10 px-4 py-4">
                {/* The card is centred by a min-height wrapper, not my-auto: a
                    tall card with my-auto in a flex scroller clips its own top
                    and the Begin button below the fold could not be reached. */}
                <div className="flex min-h-full items-center justify-center">
                <div className="bg-slate-800 border-2 border-blue-500 rounded-2xl p-6 max-w-sm w-full text-center shadow-[0_0_40px_rgba(59,130,246,0.3)]">
                {setupOpen && (
                  <button onClick={() => setSetupOpen(false)}
                    className="mb-2 block font-mono text-[10px] font-black uppercase tracking-widest text-slate-400 hover:text-cyan-300">
                    ‹ {t.back}
                  </button>
                )}
                <h1 className="text-4xl font-extrabold tracking-tight uppercase mb-1 flex items-baseline justify-center gap-2">
                  <span className="retro-glow">{lang === 'uk' ? 'РЕТРО' : 'RETRO'}</span>
                  <span className="text-red-500 drop-shadow-[0_0_10px_rgba(239,68,68,0.8)]">РУС</span>
                </h1>
                {/* Say what it is and how long it takes before asking for a
                    run. Nobody minds a slow ramp if they were told about it. */}
                {!setupOpen && (
                  <div className="mt-3 text-left">
                    {/* One centred hook, two numbered steps. The P mark used to
                        sit here as a "speaker"; it read as a third brand and
                        pulled the question off centre. */}
                    <p className="text-center text-[15px] font-semibold leading-snug text-slate-100">{t.briefHook}</p>
                    <ol className="mt-3.5 space-y-3">
                      {[
                        { n: 1, title: t.briefStep1, body: t.briefStep1Body },
                        { n: 2, title: t.briefStep2, body: t.briefStep2Body, body2: t.briefStep2Body2 },
                      ].map(({ n, title, body, body2 }) => (
                        <li key={n} className="flex gap-2.5">
                          <span className="mt-px flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border border-cyan-400/55 font-mono text-[9px] font-black text-cyan-300">
                            {n}
                          </span>
                          <div className="min-w-0">
                            <p className="text-[12.5px] font-semibold leading-snug text-slate-200">{title}</p>
                            <p className="mt-0.5 text-[11.5px] leading-snug text-slate-400">{body}</p>
                            {body2 && <p className="mt-0.5 text-[11.5px] leading-snug text-slate-400">{body2}</p>}
                          </div>
                        </li>
                      ))}
                    </ol>
                    <p className="mt-3 border-t border-slate-700/70 pt-2 text-right text-[11px] leading-snug text-slate-400">
                      {t.briefSecret}
                    </p>
                  </div>
                )}
                {reminderDue(reminderPending) && (
                  <div className="mt-3 rounded-lg border border-yellow-400/60 bg-yellow-500/10 px-3 py-2 text-left">
                    <div className="font-mono text-[9px] font-black uppercase tracking-widest text-yellow-300">{t.reminderDue}</div>
                    <div className="mt-1.5 flex gap-2">
                      <button onClick={() => { clearReminder(); setReminderPending(null); startGame(); }}
                        className="flex-1 rounded-md bg-yellow-400 px-2 py-1 font-mono text-[10px] font-black uppercase tracking-widest text-slate-900 active:scale-95">
                        {t.reminderPlay}
                      </button>
                      <button onClick={() => { clearReminder(); setReminderPending(null); }}
                        className="rounded-md border border-slate-600 px-2 py-1 font-mono text-[10px] font-bold uppercase tracking-widest text-slate-400 active:scale-95">
                        {t.reminderDismiss}
                      </button>
                    </div>
                  </div>
                )}
                {/* Threat art is chosen on the end screen after a few runs,
                    never on the way in. */}
                {challenge && (
                  <div className="mb-2 w-full rounded-lg border border-cyan-400/40 bg-cyan-950/40 px-3 py-1.5 text-center font-mono text-[10px] font-bold tracking-wide text-cyan-200">
                    {lang === 'uk'
                      ? `Бий рекорд ${challenge.by}: ${challenge.score} · хвиля ${challenge.wave}`
                      : `Beat ${challenge.by}'s ${challenge.score} · wave ${challenge.wave}`}
                  </div>
                )}
                {setupOpen && (
                  <DifficultySettings className="mt-4" t={t} stress={stress} skill={skill} onStress={setStress} onSkill={setSkill} />
                )}
                {setupOpen && (
                <div className="w-full mb-5 mt-4">
                  {/* Wave selector: an actual slider with a numbered handle. */}
                  {/* Admin only. Starting at 21 was a test tool, and a player
                      who opens the game at the last wave skips the whole story
                      the waves are told in. */}
                  {adminUnlocked && (
                  <>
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
                      {Array.from({ length: MAX_WAVE }, (_, i) => i + 1).map(n => (
                        <div key={n} className={`h-2 flex-1 rounded-sm ${
                          n <= selectedLevel ? 'bg-yellow-400/90'
                            : n <= maxLevel ? 'bg-slate-500'
                            : 'bg-slate-700/60'
                        }`} />
                      ))}
                    </div>
                    <div className="rail-thumb pointer-events-none absolute top-1/2"
                      style={{
                        left: `calc(0.5rem + (100% - 1rem) * ${(selectedLevel - 0.5) / MAX_WAVE})`,
                        animation: maxLevel > 1 ? undefined : 'none',
                      }}>
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg border-2 border-cyan-300 bg-slate-950 font-mono text-sm font-black text-cyan-200 shadow-[0_0_14px_rgba(34,211,238,0.7)]">
                        {selectedLevel}
                      </div>
                    </div>
                  </div>
                  <div className="mt-1 flex justify-between font-mono text-[8px] text-slate-500">
                    <span>1</span><span>5</span><span>10</span><span>15</span><span>{MAX_WAVE}</span>
                  </div>
                  <div className="mt-3 flex items-center justify-between rounded-lg border border-slate-700/70 bg-slate-900/50 px-3 py-1.5">
                    <span className="font-mono text-sm font-black text-cyan-300">WAVE {selectedLevel}</span>
                    <span className="flex items-baseline gap-1.5">
                      <span className="text-[8px] font-bold uppercase tracking-widest text-slate-500">Best</span>
                      <span className="font-mono text-xl font-black leading-none text-yellow-300">{bestByLevel[selectedLevel] || 0}</span>
                    </span>
                  </div>
                  </>
                  )}
                  {/* The press comes before the roster: choose the wave, start,
                      then read what the wave can send. */}
                  <div className="mt-3 flex items-stretch gap-2">
                    <button
                      onClick={setupOpen ? startGame : () => setSetupOpen(true)}
                      disabled={starting}
                      aria-busy={starting}
                      className="group relative flex flex-1 items-center justify-center overflow-hidden rounded-xl font-black py-3 px-6 text-xl hover:scale-[1.02] active:scale-95 disabled:cursor-wait disabled:hover:scale-100 transition-transform shadow-lg border-2 border-slate-700 hover:border-slate-500">
                      <div className="absolute inset-0 flex flex-col z-0"><div className="flex-1 bg-[#0057b7]"></div><div className="flex-1 bg-[#FFDD00]"></div></div>
                      <div className="relative z-10 flex items-center justify-center gap-3 text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)]">
                        {starting
                          ? <Loader2 className="w-6 h-6 animate-spin" />
                          : <Play className="w-6 h-6 fill-current" />}
                        <span>{setupOpen ? t.deploy : t.engage}</span>
                      </div>
                    </button>
                  </div>
                  {/* The roster as square cards: name on top, art in the
                      middle, the threat's own line underneath. Everything the
                      chosen wave cannot contain is dimmed, not hidden. */}
                    <div className="mt-2.5 space-y-1.5 text-left">
                      {THREAT_GROUPS.map(group => (
                        <div key={group.key}>
                          <div className="mb-1 font-mono text-[8px] font-black uppercase tracking-widest text-slate-500">
                            {group.key === 'scout' ? t.groupScout : group.key === 'strike' ? t.groupStrike : t.groupHeavy}
                          </div>
                          <div className="grid grid-cols-3 gap-1">
                            {group.kinds.map(kind => {
                              const spec = DRONES[kind];
                              const unlocked = spec.minWave <= selectedLevel;
                              const raw = (t as unknown as Record<string, string>)[`drone${kind[0].toUpperCase()}${kind.slice(1)}`] || kind;
                              const [name, ...rest] = raw.split('·');
                              const sub = rest.join('·').trim();
                              const tint = `#${spec.tint.toString(16).padStart(6, '0')}`;
                              return <div key={kind}
                                className={`relative flex aspect-square flex-col justify-between overflow-hidden rounded-lg border ${
                                  unlocked ? 'border-slate-700 bg-slate-900/70' : 'border-slate-800 bg-slate-900/25'
                                }`}
                                style={{ opacity: unlocked ? 1 : 0.1, filter: unlocked ? undefined : 'grayscale(1)' }}>
                                {/* The threat fills the card; the label sits on the art. */}
                                <img src={threatArtUrl(kind, iconPack)} alt=""
                                  className="absolute inset-0 h-full w-full object-contain p-0.5" />
                                <span aria-hidden="true"
                                  className="pointer-events-none absolute inset-x-0 top-0 z-[5] h-5 bg-gradient-to-b from-slate-950/90 to-transparent" />
                                <span aria-hidden="true"
                                  className="pointer-events-none absolute inset-x-0 bottom-0 z-[5] h-5 bg-gradient-to-t from-slate-950/90 to-transparent" />
                                <span className="relative z-10 w-full truncate px-1 pt-1 text-center font-mono text-[8px] font-black uppercase tracking-wider drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]"
                                  style={{ color: unlocked ? tint : '#94a3b8' }}>{name.trim()}</span>
                                <span className="relative z-10 w-full truncate px-1 pb-1 text-center font-mono text-[7px] uppercase leading-none tracking-wider text-slate-300 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
                                  {sub || t.waveShort}
                                </span>
                              </div>;
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                </div>
                )}
                {/* The intro keeps its own primary action: on the setup screen
                    the button moved above the roster, but the first screen is
                    what opens the setup. */}
                {!setupOpen && (
                  <div className="mt-3 flex items-stretch gap-2">
                    <button
                      onClick={() => setSetupOpen(true)}
                      disabled={starting}
                      aria-busy={starting}
                      className="group relative flex flex-1 items-center justify-center overflow-hidden rounded-xl font-black py-3 px-6 text-xl hover:scale-[1.02] active:scale-95 disabled:cursor-wait disabled:hover:scale-100 transition-transform shadow-lg border-2 border-slate-700 hover:border-slate-500">
                      <div className="absolute inset-0 flex flex-col z-0"><div className="flex-1 bg-[#0057b7]"></div><div className="flex-1 bg-[#FFDD00]"></div></div>
                      <div className="relative z-10 flex items-center justify-center gap-3 text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)]">
                        {starting
                          ? <Loader2 className="w-6 h-6 animate-spin" />
                          : <Play className="w-6 h-6 fill-current" />}
                        <span>{t.engage}</span>
                      </div>
                    </button>
                  </div>
                )}
                {!setupOpen && <InstallHint lang={lang} />}
                {setupOpen && (
                <button onClick={() => setStatsOpen(true)}
                  className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-600 bg-slate-800/70 py-2 font-mono text-[10px] font-black uppercase tracking-widest text-cyan-300 transition-colors hover:border-cyan-400 hover:text-cyan-200 active:scale-[0.99]">
                  <BarChart3 className="h-4 w-4" /> {t.myStats}
                </button>
                )}
                {statsOpen && (
                  <div className="fixed inset-0 z-[95] flex justify-center overflow-y-auto bg-slate-950/95 p-4 [scrollbar-gutter:stable_both-edges]"
                    onClick={() => setStatsOpen(false)}>
                    <div className="w-full max-w-sm" onClick={e => e.stopPropagation()}>
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <h3 className="font-mono text-xs font-black uppercase tracking-widest text-cyan-300">{t.myStats}</h3>
                        <button onClick={() => setStatsOpen(false)} aria-label={t.close}
                          className="-mr-1 flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100 active:scale-95">
                          <X className="h-5 w-5" />
                        </button>
                      </div>
                      {statsPreview ? (
                        <EndStats
                          stats={statsPreview}
                          runs={runs}
                          recent={recentRuns(runs)}
                          artUrl={threatArtUrl}
                          pack={iconPack}
                          labels={threatLabels}
                          rank={globalRank}
                          t={t as unknown as Record<string, string>}
                          selectedLevel={selectedLevel}
                          maxLevel={maxLevel}
                          onSelectLevel={setSelectedLevel}
                          mode="history"
                        />
                      ) : (
                        <div className="rounded-lg border border-slate-700 bg-slate-900/60 p-4 text-center font-mono text-[10px] uppercase tracking-widest text-slate-400">
                          {t.noRunsYet}
                        </div>
                      )}
                    </div>
                  </div>
                )}
                {okoInfo && (
                  <div className="fixed inset-0 z-[96] flex items-center justify-center bg-slate-950/85 p-5"
                    onClick={() => setOkoInfo(false)}>
                    <div className="w-full max-w-[300px] rounded-xl border border-slate-600 bg-slate-900 p-4 text-left shadow-2xl"
                      onClick={e => e.stopPropagation()}>
                      <div className="flex items-center gap-2">
                        <img src="/images/oko-icon.png" alt="" className="h-5 w-5 shrink-0 rounded" />
                        <span className="font-mono text-[11px] font-black uppercase tracking-widest text-slate-100">{t.okoName}</span>
                        <button onClick={() => setOkoInfo(false)} aria-label={t.close}
                          className="ml-auto -mr-1 flex h-7 w-7 items-center justify-center rounded-md text-slate-400 active:scale-95">
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                      <p className="mt-2 text-[12px] leading-snug text-slate-300">{t.okoInfoBody}</p>
                      <a href="https://odesaplay.com.ua/oko/" target="_blank" rel="noopener noreferrer"
                        className="mt-3 block text-right font-mono text-[10px] font-black uppercase tracking-widest text-sky-300 active:opacity-70">
                        {t.okoOpen}
                      </a>
                    </div>
                  </div>
                )}
                {setupOpen && splashItems.length > 0 && (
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
                <div className="mt-4 flex w-full items-center justify-between gap-2 border-t border-slate-700/50 pt-2">
                  <div className="flex items-baseline gap-1.5">
                    <a href="https://odesaplay.com.ua/other_apps/portfolio/" target="_blank" rel="noopener noreferrer"
                      title="Made by Presaince"
                      aria-label="Made by Presaince — open portfolio"
                      className="flex items-baseline gap-1 whitespace-nowrap">
                      <span className="font-mono text-[8px] font-bold uppercase tracking-widest text-slate-500">Made by</span>
                      <span className="brand-gradient brand-glow text-sm font-extrabold tracking-tight">Presaince</span>
                    </a>
                    {updateTo ? (
                      <button onClick={() => setUpdateTapped(true)} aria-label="update available"
                        className="flex items-center gap-1 rounded-md border border-cyan-400/60 bg-cyan-500/10 px-1.5 py-0.5 active:scale-95">
                        <motion.span
                          animate={{ opacity: [1, 0.35, 1] }}
                          transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
                          className="font-mono text-[8px] font-black uppercase tracking-widest text-cyan-300">
                          new
                        </motion.span>
                        <span className="font-mono text-[10px] font-bold tabular-nums text-cyan-100">
                          {versionRoll === null ? APP_VERSION : APP_VERSION.replace(/\d+$/, String(versionRoll))}
                        </span>
                      </button>
                    ) : (
                      // The owner switch, in plain sight. It only unlocks the
                      // tuning panel; nothing a player would meet by accident.
                      <button
                        onClick={() => {
                          const on = !adminUnlocked;
                          setAdminUnlocked(on);
                          adminUnlockedRef.current = on;
                          try { localStorage.setItem('drones_admin', on ? '1' : '0'); } catch {}
                        }}
                        className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-black uppercase tracking-widest ${
                          adminUnlocked
                            ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-200'
                            : 'border-slate-700 bg-slate-900/60 text-slate-400'
                        }`}>
                        {APP_VERSION} · admin
                      </button>
                    )}
                  </div>
                  {alertSeen >= 2 && (
                    <span className="flex shrink-0 items-center gap-1">
                      <button onClick={() => setOkoInfo(true)} aria-label={t.okoInfoTitle}
                        className="flex h-5 w-5 items-center justify-center rounded-full border border-slate-600 bg-slate-900/70 font-mono text-[9px] font-black leading-none text-slate-300 active:scale-95">
                        i
                      </button>
                      <button onClick={toggleAlertPref} aria-pressed={alertPref}
                        className={`flex shrink-0 items-center gap-1.5 rounded-lg border px-1.5 py-1 transition-colors active:scale-95 ${
                          alertPref ? 'border-red-500/45 bg-red-950/30' : 'border-slate-700 bg-slate-900/60'
                        }`}>
                        <img src="/images/oko-icon.png" alt="" className="h-5 w-5 shrink-0 rounded" />
                        <span className="font-mono text-[8px] font-black uppercase tracking-widest text-slate-200">{t.okoName}</span>
                        <span className={`flex h-4 w-7 shrink-0 items-center rounded-full px-0.5 transition-colors ${
                          alertPref ? 'bg-emerald-500/80' : 'bg-slate-700'
                        }`}>
                          <span className={`h-3 w-3 rounded-full bg-white transition-transform ${
                            alertPref ? 'translate-x-3' : 'translate-x-0'
                          }`} />
                        </span>
                      </button>
                    </span>
                  )}
                </div>
              </div>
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
            <div aria-hidden="true"
              className="pointer-events-none absolute bottom-1 right-2 z-50 flex w-[70px] flex-col items-end">
              <span className={`font-black leading-none tracking-[0.2em] transition-colors duration-75 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] ${
                footerHold ? 'text-cyan-200' : 'text-slate-400/55'
              } text-[12px]`}>
                II
              </span>
            </div>
          )}
          {breathOn && gameState === 'playing' && (
            <BreathBreak inhale={t.breathIn} inhaleSub={t.breathInSub}
              exhale={t.breathOut} exhaleSub={t.breathOutSub} onDone={endBreath} />
          )}
          {paused && skyCard && (
            <div
              onPointerDown={e => e.preventDefault()}
              onPointerUp={e => {
                // Releasing the long press that opened the card must not close it.
                if (holdPausedIdRef.current !== null && e.pointerId === holdPausedIdRef.current) {
                  holdPausedIdRef.current = null;
                  return;
                }
                setSkyCard(null);
                resumeGame();
              }}
              onPointerCancel={() => { holdPausedIdRef.current = null; }}
              className="absolute inset-0 z-[80]"
              ref={skySpotRef}
              style={{
                // The rest of the sky goes almost black so the figure is the
                // only thing lit; a thin ring marks the edge of the spot.
                background: skySpot(skyCard.x, skyCard.y, skyCard.r),
              }}>
              <div
                aria-hidden
                ref={skyRingRef}
                className="absolute rounded-full border border-cyan-300/25"
                style={{
                  left: skyCard.x - skyCard.r - 12,
                  top: skyCard.y - skyCard.r - 12,
                  width: (skyCard.r + 12) * 2,
                  height: (skyCard.r + 12) * 2,
                }}
              />
              <div className="absolute w-[min(78vw,250px)] rounded-xl border border-cyan-400/45 bg-slate-950/95 px-4 py-3 text-left shadow-[0_0_30px_rgba(34,211,238,0.2)]"
                style={(() => {
                  const W = containerRef.current?.clientWidth ?? 430;
                  const H = containerRef.current?.clientHeight ?? 800;
                  const gap = skyCard.r + 26;
                  const below = skyCard.y + gap + 130 < H;
                  const top = below ? skyCard.y + gap : Math.max(8, skyCard.y - gap - 130);
                  const left = Math.min(W - 250 - 8, Math.max(8, skyCard.x - 125));
                  return { top, left };
                })()}>

                <div className="font-mono text-[10px] font-black uppercase tracking-[0.22em] text-cyan-300">
                  {skyCard.kind === 'moon' ? t.moonTitle
                    : skyCard.kind === 'sat' ? skyCard.name
                      : skyCard.kind === 'place' ? skyCard.name
                      : skyCard.kind === 'planet' ? (lang === 'uk' ? PLANET_NAMES[skyCard.key].uk : PLANET_NAMES[skyCard.key].en)
                        : (lang === 'uk' ? skyCard.names.uk : skyCard.names.en)}
                </div>
                {skyCard.kind === 'moon' ? (
                  <>
                    <div className="mt-1.5 font-mono text-[12px] text-slate-200">
                      {Math.round(skyCard.illum * 100)}% {t.moonLit} · {skyCard.waxing ? t.moonWaxing : t.moonWaning}
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                      {t.moonAlt} {Math.round(skyCard.alt)}° · {t.moonAz} {Math.round(skyCard.az)}°
                    </div>
                    <div className="mt-1 font-mono text-[9px] uppercase tracking-wider text-slate-500">{t.moonReal}</div>
                  </>
                ) : skyCard.kind === 'sat' ? (
                  <>
                    <div className="mt-1.5 font-mono text-[11px] text-slate-200">{t.satReal}</div>
                    <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                      {skyCard.altKm > 0
                        ? `${Math.round(skyCard.altKm)} km · ${Math.round(skyCard.periodMin)} min · ${skyCard.incDeg.toFixed(1)}°`
                        : t.satOrbit}
                    </div>
                  </>
                ) : skyCard.kind === 'planet' ? (
                  <>
                    <div className="mt-1.5 font-mono text-[10px] text-slate-400">
                      {t.moonAlt} {Math.round(skyCard.alt)}° · {t.moonAz} {Math.round(skyCard.az)}°
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                      {skyCard.dist.toFixed(2)} {t.planetAu} {t.planetFromEarth}
                    </div>
                    <div className="mt-1 font-mono text-[9px] uppercase tracking-wider text-slate-500">{t.planetNaked}</div>
                  </>
                ) : skyCard.kind === 'place' ? (
                  <>
                    <div className="mt-1.5 font-mono text-[11px] text-slate-200">{t.placeReal}</div>
                    <div className="mt-1 font-mono text-[9px] uppercase tracking-wider text-slate-500">{t.placeHint}</div>
                  </>
                ) : (
                  <div className="mt-1.5 font-mono text-[11px] text-slate-200">{t.constReal}</div>
                )}
                </div>
              </div>
          )}
          {paused && !skyCard && (
            <div
              onPointerDown={peekDown}
              onPointerUp={e => {
                // The release of the hold that paused is not a resume tap.
                if (holdPausedIdRef.current !== null && e.pointerId === holdPausedIdRef.current) {
                  holdPausedIdRef.current = null;
                  e.preventDefault();
                  return;
                }
                if (performance.now() < pauseGuardRef.current) { e.preventDefault(); return; }
                if (!peekUp()) resumeByTap(); else e.preventDefault();
              }}
              onPointerCancel={() => { holdPausedIdRef.current = null; peekUp(); }}
              onContextMenu={e => e.preventDefault()}
              className={`absolute inset-0 z-[60] flex items-center justify-center pointer-events-auto cursor-pointer select-none touch-none transition-opacity duration-200 ${
                peeking
                  ? 'bg-transparent opacity-0 backdrop-blur-0'
                  // A live portal is the one thing worth looking at from the
                  // pause screen: the accretion ring is bright, but its
                  // gravitational lensing is a warp of a very dark sky and the
                  // usual scrim swallowed it. Lighter, unblurred, only then.
                  : disruption === 'starlink'
                    ? 'bg-black/20 backdrop-blur-0'
                    : 'bg-black/55 backdrop-blur-[1px]'
              } ${pauseFading ? 'pause-fade-out' : ''}`}>
              <div className="flex flex-col items-center gap-2 text-center">
                {disruption === 'starlink' && !peeking ? (
                  // The Easter egg: pause on a live portal and the word is laid
                  // along an arc that bows toward it. Nothing announces it; it
                  // is only there if you stopped to look at the hole.
                  <svg viewBox="0 0 340 96" className="w-[280px] select-none sm:w-[360px]"
                    role="img" aria-label={t.ceasefire}>
                    <defs>
                      <path id="ceasefire-arc" d="M 8 86 Q 170 6 332 86" fill="none" />
                    </defs>
                    <text className="font-black" fill="#fff" fontSize="46" letterSpacing="1">
                      <textPath href="#ceasefire-arc" startOffset="50%" textAnchor="middle">
                        {t.ceasefire}
                      </textPath>
                    </text>
                  </svg>
                ) : (
                  <div className="text-white text-4xl sm:text-5xl font-black tracking-wide drop-shadow-lg select-none">
                    {t.ceasefire}
                  </div>
                )}
                <div className="font-mono text-xs sm:text-sm font-bold uppercase tracking-[0.25em]"
                  style={{
                    backgroundImage: 'linear-gradient(90deg,#0057b7 0%,#4a86d6 45%,#ffd700 100%)',
                    WebkitBackgroundClip: 'text',
                    backgroundClip: 'text',
                    color: 'transparent',
                  }}>
                  {t.peaceTalks}
                </div>
                {FINE_POINTER && (
                  <div className="font-mono text-[9px] uppercase tracking-widest text-slate-400/70">
                    {t.pauseHint}
                  </div>
                )}
                <div className="mt-3 font-mono text-[9px] font-bold uppercase tracking-widest text-slate-500/80">
                  {t.peekHold}
                </div>
                {adminUnlocked && (
                  // The test events, in the pause card: reachable on a phone,
                  // and never sitting over the sky during a run.
                  <div className="pointer-events-auto mt-4 flex gap-1.5"
                    onPointerDown={e => e.stopPropagation()}
                    onPointerUp={e => e.stopPropagation()}>
                    {([['e', '⚡', 'power off'], ['s', '✳', 'starlink'], ['m', '✈', 'mig']] as const).map(([k, icon, label]) => (
                      // On the way down, not on click. The release used to bubble
                      // to the card's "any tap resumes" handler, which unmounted
                      // the button before its click ever fired: the test events
                      // looked dead while paused.
                      <button key={k}
                        onPointerDown={(e) => { e.stopPropagation(); e.preventDefault(); devAction(k); }}
                        onPointerUp={e => e.stopPropagation()}
                        aria-label={label}
                        className="flex h-8 w-8 items-center justify-center rounded-md border border-cyan-500/50 bg-slate-950/80 font-mono text-[13px] text-cyan-200 active:scale-95">
                        {icon}
                      </button>
                    ))}
                  </div>
                )}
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
          {/* Real-world alert. The run is held, not paused: no ceasefire card,
              and the strip is the way into Oko. */}
          {airPaused && gameState === 'playing' && (
            <div className="absolute inset-x-0 bottom-[52px] z-[68] px-2">
              <div className="flex w-full items-center gap-2 rounded-lg border px-2 py-1.5"
                style={{ borderColor: alertColour, background: 'rgba(14,10,16,0.95)' }}>
                <img src="/images/oko-icon.png" alt=""
                  className="h-6 w-6 shrink-0 rounded-[3px] object-cover" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-mono text-[10px] font-black uppercase tracking-widest"
                    style={{ color: alertColour }}>
                    {t.airAlert}
                  </span>
                  <span className="block truncate font-mono text-[9px] font-bold uppercase tracking-widest text-slate-300">
                    {airAlert?.zones.length
                      ? airAlert.zones.map(raw => zoneLabel(zoneParts(raw).name, lang)).join(' · ')
                      : t.airZones}
                  </span>
                </span>
                <a href="https://odesaplay.com.ua/oko/" target="_blank" rel="noopener noreferrer"
                  className="shrink-0 rounded border px-1.5 py-1 font-mono text-[9px] font-black uppercase tracking-widest"
                  style={{ borderColor: `${alertColour}88`, color: alertColour }}>
                  Oko
                </a>
                <button onClick={resumeFromAlert}
                  className="shrink-0 rounded px-2 py-1 font-mono text-[10px] font-black uppercase tracking-widest"
                  style={{ background: alertColour, color: '#120c10' }}>
                  {t.airResume}
                </button>
              </div>
              <button onClick={toggleAlertPref} aria-pressed={alertPref}
                className="mt-1 flex w-full items-center justify-end gap-1.5 pr-1 font-mono text-[8px] font-bold uppercase tracking-widest text-slate-400">
                <span className={`flex h-3 w-5 items-center rounded-full px-0.5 ${alertPref ? 'bg-emerald-500/80 justify-end' : 'bg-slate-700 justify-start'}`}>
                  <span className="h-2 w-2 rounded-full bg-white" />
                </span>
                {t.okoName}
              </button>
            </div>
          )}
          {/* Live raid: the enemy flag behind the Oko mark, quiet enough not to shout. */}
          {airAlert?.active && gameState === 'playing' && !airPaused && (
            <button onClick={() => setAlertOpen(v => !v)}
              aria-expanded={alertOpen}
              aria-label={t.airAlert}
              className="absolute left-3 top-[14px] z-[66] flex flex-col items-center gap-0.5">
              <span className="relative block h-[26px] w-[36px] overflow-hidden rounded-[5px] border"
                style={{ borderColor: `${alertColour}99` }}>
                <span className="absolute inset-0 flex flex-col">
                  <span className="h-1/3 w-full bg-white/90" />
                  <span className="h-1/3 w-full bg-[#0039a6]" />
                  <span className="h-1/3 w-full bg-[#d52b1e]" />
                </span>
                <span className="absolute inset-0 flex items-center justify-center">
                  <img src="/images/oko-icon.png" alt=""
                    className="h-[18px] w-[18px] rounded-[3px] object-cover shadow-[0_1px_3px_rgba(0,0,0,0.8)]" />
                </span>
              </span>
              <span className="font-mono text-[8px] font-black uppercase tracking-[0.2em] drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]"
                style={{ color: alertColour }}>
                LIVE
              </span>
            </button>
          )}
          {alertOpen && gameState === 'playing' && airAlert?.active && (
            <>
              {/* The card owns the screen while it is open: any tap resumes. */}
              <div className="absolute inset-0 z-[69]" onPointerDown={() => setAlertOpen(false)} />
              <div className="absolute left-3 top-[64px] z-[70] w-[264px] rounded-2xl border border-slate-700/80 bg-slate-950/96 p-4 shadow-[0_16px_48px_rgba(0,0,0,0.55)]">
                <div className="flex items-center gap-2">
                  <img src="/images/oko-icon.png" alt="" className="h-5 w-5 rounded-[4px] object-cover" />
                  <span className="font-mono text-[10px] font-black uppercase tracking-[0.2em] text-slate-300">{t.airAlert}</span>
                </div>
                <div className="mt-4 flex items-baseline gap-2">
                  <span className="font-mono text-4xl font-black leading-none tabular-nums" style={{ color: alertColour }}>
                    {airAlert.zones.length}
                  </span>
                  <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-300">
                    {airAlert.zones.length === 1 ? t.okoCountOne : t.okoCount}
                  </span>
                </div>
                {airAlert.zones.length > 0 && (
                  <ul className="mt-4 space-y-2 border-t border-slate-800 pt-3">
                    {airAlert.zones.map(raw => {
                      const z = zoneParts(raw);
                      const c = ALERT_LEVEL_COLOUR[z.level] ?? '#cbd5e1';
                      return (
                        <li key={raw} className="flex items-center gap-2 text-[13px] text-slate-100">
                          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: c }} />
                          <span className="min-w-0 flex-1 truncate">{zoneLabel(z.name, lang)}</span>
                          {z.level && (
                            <span className="font-mono text-[9px] font-bold uppercase tracking-widest" style={{ color: c }}>
                              {z.level}
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
                <a href="https://odesaplay.com.ua/oko/" target="_blank" rel="noopener noreferrer"
                  className="mt-4 block font-mono text-[10px] font-black uppercase tracking-widest text-sky-300">
                  {t.okoOpen}
                </a>
              </div>
            </>
          )}
          {starTrain > 0 && !starlinkOut && gameState === 'playing' && (
            <motion.div
              key={`star-${starTrain}`}
              data-sat={starTrain > 1 ? `STARLINK ×${starTrain}` : 'STARLINK'}
              initial={{ left: '12%' }}
              animate={{ left: '104%' }}
              transition={{ duration: 51, ease: 'linear' }}
              className="pointer-events-none absolute top-[21%] z-[17] will-change-[left]"
            >
              {/* A short trail reads as motion; one object alone could be a star. */}
              <span className="absolute -left-10 top-1/2 h-px w-10 -translate-y-1/2 bg-gradient-to-r from-transparent to-slate-200/50" />
              <motion.span className="block" animate={{ opacity: [1, 0.62, 1] }}
                transition={{ duration: 5.2, repeat: Infinity, ease: 'easeInOut' }}>
                <SatGlyph width={36} />
              </motion.span>
              <span className="absolute -left-8 bottom-full mb-1 flex w-[104px] flex-col items-stretch">
                {/* The × is a roof over the words, the way the mark it comes
                    from is: wide, thin, and quieter than the label. */}
                <svg viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden="true"
                  className="mb-[2px] block h-[9px] w-full text-slate-200/35">
                  <path d="M2 10 L98 2 M2 2 L98 10" stroke="currentColor" strokeWidth="1.6"
                    vectorEffect="non-scaling-stroke" />
                </svg>
                <span className="flex items-center justify-center gap-1 whitespace-nowrap font-mono text-[8px] font-bold uppercase tracking-[0.16em] text-slate-300/80">
                  <UaFlag />
                  STARLINK{starTrain > 1 ? ` ×${starTrain}` : ''}
                </span>
              </span>
            </motion.div>
          )}
          {starReturn && gameState === 'playing' && (
            <motion.div
              key={`star-back-${Math.random()}`}
              initial={{ left: '88%', opacity: 0 }}
              animate={{ left: '108%', opacity: [0, 1, 0.4, 0.95, 0.15, 0] }}
              transition={{ left: { duration: 3.4, ease: 'linear' }, opacity: { duration: 3.4, times: [0, 0.18, 0.46, 0.64, 0.86, 1] } }}
              className="pointer-events-none absolute top-[21%] z-[17] will-change-[left]"
            >
              <SatGlyph width={36} />
            </motion.div>
          )}
          {satPass && gameState === 'playing' && (
            <motion.div
              key={satPass}
              data-sat={satPass}
              initial={{ left: '-6%' }}
              animate={{ left: '104%' }}
              transition={{ duration: 52, ease: 'linear' }}
              className="pointer-events-none absolute top-[34%] z-[18] will-change-[left]"
            >
              <span className="absolute -left-10 top-1/2 h-px w-10 -translate-y-1/2 bg-gradient-to-r from-transparent to-slate-200/45" />
              <motion.span className="block"
                animate={{ opacity: [1, 0.42, 1, 0.8, 1] }}
                transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut' }}>
                <SatGlyph width={40} tint="#fef3c7" />
              </motion.span>
              <span className="absolute left-1 top-full mt-1 flex items-center gap-1 whitespace-nowrap font-mono text-[8px] font-bold uppercase tracking-[0.16em] text-slate-300/80">
                <UaFlag />
                {satPass}
              </span>
            </motion.div>
          )}
          {powerWarn > 0 && gameState === 'playing' && !paused && !disruption && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[45] flex justify-center">
              <div className="flex h-[52px] w-full items-center justify-between gap-3 border-t-2 border-red-500/70 bg-slate-950/90 px-2 text-red-200">
                <BoltLine className="h-3.5 w-10 shrink-0" />
                <span className="min-w-0 flex-1 truncate text-center font-mono text-sm font-black uppercase tracking-wide">
                  {t.powerWarn}
                </span>
                <span className="shrink-0 font-mono text-2xl font-black leading-none tabular-nums text-red-300">
                  {powerWarn}
                </span>
              </div>
            </div>
          )}
          {devFlash && gameState === 'playing' && !paused && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[46] flex justify-center">
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16, ease: 'easeOut' }}
                className="mb-[max(0.5rem,env(safe-area-inset-bottom))] rounded-md border border-emerald-400/50 bg-slate-950/92 px-2 py-1 font-mono text-[10px] font-black uppercase tracking-[0.28em] text-emerald-300"
              >
                {devFlash}
              </motion.div>
            </div>
          )}
          {disruption && gameState === 'playing' && !paused && (
            <>
              {/* Edge glow for the first seconds: attention without covering play. */}
              {disruptAnnounce && (
                <div className="pointer-events-none absolute inset-0 z-[65]" style={{
                  boxShadow: disruption === 'blackout'
                    ? 'inset 0 0 110px rgba(245,158,11,0.45)'
                    : 'inset 0 0 110px rgba(34,211,238,0.4)',
                }} />
              )}
              <motion.div
                key={`${disruption}`}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.28, ease: 'easeOut' }}
                className="pointer-events-none absolute inset-x-0 bottom-0 z-[45] flex justify-center"
              >
                <div className={`flex w-full items-center justify-between gap-2 border-t-2 py-1.5 pl-3 pr-14 pb-[max(0.5rem,env(safe-area-inset-bottom))] ${
                  disruption === 'starlink'
                    ? 'border-cyan-400/60 bg-slate-950/90 text-cyan-200'
                    : 'border-amber-400/60 bg-slate-950/90 text-amber-200'
                }`}>
                  {disruption === 'starlink' ? (
                    <>
                      <span className="flex min-w-0 items-center gap-2">
                        <StarlinkMark className="h-4 w-auto shrink-0" />
                        <span className="truncate font-mono text-sm font-black uppercase tracking-widest">
                          STARLINK
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-[10px] font-black uppercase tracking-widest opacity-70">
                        {t.starlinkDown}
                      </span>
                    </>
                  ) : (
                    // A current running the width of the bar behind the words:
                    // the grid is under load, and the load is what you see.
                    <>
                      <PowerCurrent wave={game.current.wave} />
                      <span className="shrink-0 whitespace-nowrap px-2 font-mono text-sm font-black uppercase tracking-widest">
                        {t.blackout}
                      </span>
                      <PowerCurrent wave={game.current.wave} />
                    </>
                  )}
                </div>
              </motion.div>
            </>
          )}
          {satFall > 0 && gameState === 'playing' && (
            <SatFall lines={t.satFallLines} elapsed={fallElapsed} />
          )}
          {strikeOver === 'blackout' && gameState === 'playing' && !paused && !disruption && (
            <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}
              className="pointer-events-none absolute bottom-[56px] left-1/2 z-[65] -translate-x-1/2">
              <div className="flex items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-slate-950/90 px-2.5 py-1 font-mono text-[10px] font-black uppercase tracking-widest text-emerald-200">
                <BoltLine className="h-3 w-7 shrink-0" />
                {t.lightsBack.replace('{city}', city)}
              </div>
            </motion.div>
          )}
          {fakeOut && gameState === 'playing' && !paused && !disruption && (
            <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
              className="pointer-events-none absolute left-1/2 top-[34%] z-[65] -translate-x-1/2 whitespace-nowrap rounded-lg border border-red-400/50 bg-slate-950/92 px-3 py-1 font-mono text-sm font-black uppercase tracking-[0.25em] text-red-300 shadow-lg">
              {t.orNot}
            </motion.div>
          )}
          {(gameState === 'gameover' || gameState === 'win') && (
            <div className="contents" onPointerDown={() => setIdleCta(false)}>
            <GameEndScreen
              won={gameState === 'win'}
              flashCta={idleCta}
              flagCta
              busy={starting}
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
              title={{ win: t.winTitle, lose: '' }}
              subtitle={gameState === 'win' ? t.winSub : undefined}
              onPlayAgain={startGame}
              t={{ playAgain: t.deployAgain, tryAgain: t.deployAgain, quit: t.quit }}
              brandInHeader
              wideFooter
              details={endStats && (
                <>
                  <EndStats
                    stats={endStats}
                    runs={runs}
                    recent={recentRuns(runs)}
                    artUrl={threatArtUrl}
                    pack={iconPack}
                    labels={threatLabels}
                    rank={globalRank}
                    t={t as unknown as Record<string, string>}
                    selectedLevel={selectedLevel}
                    maxLevel={maxLevel}
                    onSelectLevel={setSelectedLevel}
                  />
                </>
              )}
              footer={undefined}
            >
              <div className="mt-2 flex w-[min(86vw,340px)] flex-col items-center gap-3">
                <DifficultySettings t={t} stress={stress} skill={skill} onStress={setStress} onSkill={setSkill} />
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
              </div>
            </GameEndScreen>
            </div>
          )}
        </div>
      )}
      {/* Between the press and the first frame: the renderer is being built on
          the main thread, so the screen has to say so instead of going dark. */}
      {starting && (
        <div className="absolute inset-0 z-[110] bg-slate-950">
          <LoadingSky lang={lang} />
        </div>
      )}
      {recovering && slowRecovery && (
        <div className="absolute inset-0 z-50 bg-slate-900">
          <LoadingTrident text="Restoring..." />
        </div>
      )}
      {renderError && (
        <div className="absolute inset-0 z-[80] flex items-center justify-center bg-slate-950 p-6 text-center">
          <div className="max-w-sm">
            <div className="mb-2 font-mono text-xs font-black uppercase tracking-widest text-red-300">Renderer unavailable</div>
            <div className="font-mono text-[10px] leading-relaxed text-slate-400">{renderError}</div>
            <button onClick={() => setGameState('menu')} className="mt-4 rounded-lg border border-slate-600 px-3 py-2 font-mono text-[10px] font-black uppercase tracking-widest text-slate-300">
              Back to menu
            </button>
          </div>
        </div>
      )}
    </div>
  );
}


