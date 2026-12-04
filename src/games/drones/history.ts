// Recent-run history for the end screen. Small, local, and disposable — losing
// it costs a few graphs, never a game. This module is loaded by the game route
// as well as the standalone build, and that entry does not import
// lib/safe-storage.ts, so every access here stays in try/catch.
export interface RunRecord {
  at: number;
  wave: number;
  score: number;
  kills: number;
  hits: number;
  shots: number;
  leaks: number;
  seconds: number;
  accuracy: number;
  handicap: number;
  counted: boolean;
  mode: 'easy' | 'normal' | 'hard';
  device: 'touch' | 'mouse';
  /** Per-threat totals, added later in the beta so old records simply lack it. */
  byKind?: Record<string, { shots: number; hits: number; kills: number; seen: number }>;
  /** Seconds spent on each wave, pauses removed. Also added later. */
  splits?: number[];
}

const KEY = 'drones_runs';
const MAX_RUNS = 100;

export const loadRuns = (): RunRecord[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(raw) ? raw.slice(-MAX_RUNS) : [];
  } catch { return []; }
};

export const saveRun = (run: RunRecord): RunRecord[] => {
  const runs = [...loadRuns(), run].slice(-MAX_RUNS);
  try { localStorage.setItem(KEY, JSON.stringify(runs)); } catch {}
  return runs;
};

/** 21% of played runs, rounded up: 3 -> 1, 50 -> 11, 100 -> 21. */
export const windowSize = (count: number) => Math.min(21, Math.max(1, Math.ceil(count * 0.21)));

export const recentRuns = (runs: RunRecord[]) => runs.slice(-windowSize(runs.length));

/** A run far below the player's recent floor was almost certainly a mis-tap. */
export const isOutlier = (runs: RunRecord[], score: number) => {
  const prior = runs.filter(r => r.counted).slice(-10);
  if (prior.length < 5) return false;
  const floor = Math.min(...prior.map(r => r.score));
  return score < floor * 0.3;
};
