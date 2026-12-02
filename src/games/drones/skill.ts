// Skill memory across runs. The in-run pressure curve already adapts every six
// seconds; this only remembers how much help the player needed last time, so a
// first-time player does not have to lose twice before the game eases off.
const KEY = 'drones_comfort';
const MAX = 0.9;

const clamp = (v: number) => Math.max(0, Math.min(MAX, v));

export const loadComfort = (): number => {
  try {
    const n = parseFloat(localStorage.getItem(KEY) || '0');
    return Number.isFinite(n) ? clamp(n) : 0;
  } catch { return 0; }
};

/** Rolls the run's average assist into the stored comfort level. */
export const saveComfort = (avgHandicap: number): void => {
  try {
    const next = loadComfort() * 0.35 + clamp(avgHandicap) * 0.65;
    localStorage.setItem(KEY, next.toFixed(3));
  } catch {}
};
