// The game's rules, with no DOM and no React: what a wave contains, what it
// costs, and how help is measured. Kept here so a rule can be tested directly
// (scripts/drones.test.mjs) instead of only through a 4,000-line component.

export const MAX_WAVE = 21;

// Speed/rate/size are per-kind. `heavy` kinds are withheld when the player is
// struggling — a drowning player must not also get handed heavies.
export type DroneKind =
  | 'basic' | 'swooper' | 'weaver' | 'swarm' | 'tank'
  | 'cruise' | 'fpv' | 'ballistic' | 'kab' | 'aviation' | 'diver';

export interface DroneSpec {
  kind: DroneKind;
  hp: number; speed: number; scale: number; tint: number; score: number; minWave: number; heavy: boolean;
}

export const DRONES: Record<DroneKind, DroneSpec> = {
  basic:   { kind: 'basic',   hp: 1, speed: 1.0,  scale: 1.0,  tint: 0xffffff, score: 1, minWave: 1, heavy: false },
  swooper: { kind: 'swooper', hp: 1, speed: 2.1,  scale: 0.75, tint: 0xfca5a5, score: 2, minWave: 1, heavy: false },
  weaver:  { kind: 'weaver',  hp: 1, speed: 1.0,  scale: 1.05, tint: 0xfde68a, score: 2, minWave: 3, heavy: false },
  swarm:   { kind: 'swarm',   hp: 1, speed: 1.2,  scale: 0.85, tint: 0x86efac, score: 2, minWave: 4, heavy: true },
  tank:    { kind: 'tank',    hp: 3, speed: 0.45, scale: 1.7,  tint: 0xc4b5fd, score: 4, minWave: 6, heavy: true },
  cruise:   { kind: 'cruise',   hp: 2, speed: 2.2, scale: 1.4,  tint: 0xffba63, score: 3, minWave: 3, heavy: false },
  fpv:      { kind: 'fpv',      hp: 1, speed: 2.5, scale: 0.7,  tint: 0xffe08a, score: 3, minWave: 4, heavy: false },
  ballistic:{ kind: 'ballistic',hp: 1, speed: 3.2, scale: 1.25, tint: 0xffffff, score: 4, minWave: 5, heavy: false },
  kab:      { kind: 'kab',      hp: 2, speed: 2.0, scale: 1.25, tint: 0xfdba74, score: 4, minWave: 7, heavy: true },
  aviation: { kind: 'aviation', hp: 4, speed: 0.5, scale: 3.1,  tint: 0xbfdbfe, score: 6, minWave: 8, heavy: true },
  diver:    { kind: 'diver',    hp: 1, speed: 2.6, scale: 1.2,  tint: 0xffb38a, score: 3, minWave: 10, heavy: false },
};

export type Mode = 'easy' | 'normal' | 'hard';
export const EASIEST = { pressure: 0.35, ammo: 1.3 };
export const HARDEST = { pressure: -0.15, ammo: 0.9 };
export const GRADES = 10;

export const difficultyFor = (stress: number, skill: number) => {
  // Both sliders push the same way: the run gets harder with how much you say
  // you can carry and how much you say you've got. Max on both is the storm.
  const combined = Math.max(0, Math.min(1, (stress + skill) / 200));
  const grade = Math.round(combined * GRADES) / GRADES;
  return {
    grade,
    mode: (grade >= 0.8 ? 'hard' : grade <= 0.2 ? 'easy' : 'normal') as Mode,
    pressure: EASIEST.pressure + (HARDEST.pressure - EASIEST.pressure) * grade,
    ammo: EASIEST.ammo + (HARDEST.ammo - EASIEST.ammo) * grade,
  };
};

export interface PerfEvent { t: number; kind: 'shot' | 'kill' | 'leak'; }

// Skill is sampled over a rolling time window rather than once per wave, so an
// elite player is recognised within the first seconds instead of ~9 waves.
export const SKILL_WINDOW_MS = 6000;
const SKILL_MIN_SAMPLES = 4;

const clamp = (v: number, lo: number, hi: number) => v < lo ? lo : v > hi ? hi : v;

export const skillPressure = (events: PerfEvent[], now: number): number | null => {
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
// A high-tier player is an expert by definition; never withhold heavy types.
const withholdsHeavy = (pressure: number, tier: number) => pressure > 0.5 && tier < 4;

export const buildManifest = (wave: number, pressure: number, tier = 0): DroneSpec[] => {
  const struggling = withholdsHeavy(pressure, tier);
  const pool = (Object.keys(DRONES) as DroneKind[]).filter(k => {
    const d = DRONES[k];
    if (d.minWave > wave) return false;
    if (struggling && d.heavy) return false;
    return true;
  });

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
  //
  // Volume is no longer the ramp. The old 10 + 3*wave made wave 21 a 73-drone
  // slog, and a clean run was 25-30 minutes to reach the last scene - far too
  // long for someone who is not a gamer. A wave is now 10-24 targets and the
  // depth lives in composition and speed, so the whole campaign lands near
  // five minutes from wave 1. A good player still gets the longer, denser
  // version: tier adds targets on top of the curve.
  let size = wave === 1 ? 10 : 10 + Math.floor(wave * 0.7) + tier * 2;
  // Event waves already cost ~18 s of interruption (reveal, calm, surge), so
  // they carry fewer targets — wave 5 was the first place that stacked up.
  const eventWave = wave === 2 || wave === 3 || (wave >= 5 && wave % 3 === 2);
  if (eventWave) size = Math.round(size * 0.85);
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
export const ammoForManifest = (specs: DroneSpec[], wave = 1) => {
  const totalHp = specs.reduce((s, d) => s + d.hp, 0);
  const buffer = Math.max(2.1, 3.4 - ((Math.min(wave, MAX_WAVE) - 1) / (MAX_WAVE - 1)) * 1.3);
  return Math.max(1, Math.round(totalHp * buffer));
};

// Ammo follows the wave's real HP budget. Wave 1 gives ten targets, not ten
// bullets — a missed shot must not end the lesson early. A player under help
// gets a wider buffer: running dry is never a fun way to lose.
export const ammoForWave = (specs: DroneSpec[], wave: number, ammoMult: number, anthem: boolean, pressure = 0) =>
  Math.round(ammoForManifest(specs, wave) * ammoMult * (anthem ? 1.21 : 1) * (1 + Math.max(0, pressure) * 0.4));

// A leak costs more ammo the deeper into the campaign you are.
export const leakPenalty = (wave: number) => 8 + Math.round(Math.min(wave, MAX_WAVE) * 0.8);

export const waveNewTypes = (wave: number, pressure: number, tier = 0) =>
  (Object.keys(DRONES) as DroneKind[])
    .filter(k => DRONES[k].minWave === wave && !(DRONES[k].heavy && withholdsHeavy(pressure, tier)));

/**
 * The one removal point for the enemy loop. Killing used to splice inside a
 * backwards index walk while a MiG clearance removed other indices underneath
 * it, so the outer splice landed on whatever had shifted into that slot. Dead
 * things are collected by id and dropped once, which makes the index moot.
 */
export const removeDead = <T extends { id: number }>(list: T[], dead: ReadonlySet<number>): T[] =>
  dead.size === 0 ? list : list.filter(e => !dead.has(e.id));
