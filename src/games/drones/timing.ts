// How long a run took, wave by wave, with pauses removed. Pure: the caller
// passes the clock in, so this can be tested without a browser and the game
// needs no new state beyond one object.
//
// The question this exists to answer is "where does the story break": how long
// a player spends on each wave and which wave they stop on. A total alone says
// nothing, and a win is rare enough to be a rounding error.

export interface RunClock {
  startedAt: number;
  /** When the current wave began counting. Pauses move this forward. */
  lastMark: number;
  /** Wall clock at the start of the current pause, 0 when running. */
  pausedAt: number;
  pausedMs: number;
  splits: number[];
}

export interface RunTiming {
  seconds: number;
  /** One entry per wave reached, in seconds. */
  splits: number[];
  wave: number;
  won: boolean;
}

export const beginTiming = (now: number): RunClock => ({
  startedAt: now, lastMark: now, pausedAt: 0, pausedMs: 0, splits: [],
});

export const pauseTiming = (c: RunClock | null, now: number) => {
  if (c && !c.pausedAt) c.pausedAt = now;
};

export const resumeTiming = (c: RunClock | null, now: number) => {
  if (!c || !c.pausedAt) return;
  const gap = now - c.pausedAt;
  c.pausedMs += gap;
  c.lastMark += gap;
  c.pausedAt = 0;
};

/** Close the wave that just ended. Time spent paused is not the player's. */
export const markWave = (c: RunClock | null, now: number, wave: number) => {
  if (!c || c.pausedAt) return;
  c.splits[wave - 1] = (c.splits[wave - 1] || 0) + Math.max(0, now - c.lastMark);
  c.lastMark = now;
};

export const finishTiming = (
  c: RunClock | null, now: number, wave: number, won: boolean,
): RunTiming => {
  if (!c) return { seconds: 0, splits: [], wave, won };
  const openPause = c.pausedAt ? now - c.pausedAt : 0;
  const total = Math.max(0, now - c.startedAt - c.pausedMs - openPause);
  const splits: number[] = [];
  const n = Math.min(21, c.splits.length);
  for (let i = 0; i < n; i++) splits.push(Math.round((c.splits[i] || 0) / 1000));
  return { seconds: Math.round(total / 1000), splits, wave, won };
};
