// Deliberately small. Three signals, one decaying suspicion score, two response
// levels. Signals are hints, never proof — tune the constants here, not in the
// game loop. Nothing here bans anyone or touches the global board.
export type CheatLevel = 'none' | 'soft' | 'hard';

const SOFT_AT = 3;
const HARD_AT = 7;
const DECAY_MS = 60_000;
const COOLDOWN_MS = 3_000;

export class CheatWatch {
  private shotTimes: number[] = [];
  private suspicion = 0;
  private lastAt = 0;
  private lastFlag = 0;

  private add(now: number, points: number) {
    this.suspicion *= Math.max(0, 1 - (now - this.lastAt) / DECAY_MS);
    this.lastAt = now;
    if (now - this.lastFlag < COOLDOWN_MS) return;
    this.lastFlag = now;
    this.suspicion += points;
  }

  /** Robotic cadence: fast and almost perfectly even over a short run. */
  shot(now: number) {
    this.shotTimes = [...this.shotTimes.filter(t => now - t < 4_000), now].slice(-14);
    if (this.shotTimes.length < 12) return;
    const gaps: number[] = [];
    for (let i = 1; i < this.shotTimes.length; i++) gaps.push(this.shotTimes[i] - this.shotTimes[i - 1]);
    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    if (mean > 60) return; // under ~17 taps/s is a hand, not a machine
    const variance = gaps.reduce((a, b) => a + (b - mean) ** 2, 0) / gaps.length;
    if (Math.sqrt(variance) / mean < 0.04) this.add(now, 2);
  }

  /** Five fingers pinned at the top is a screen-covering net, not play. */
  pointers(now: number, count: number, allHigh: boolean) {
    if (count >= 5 && allHigh) this.add(now, 3);
  }

  /** Points arriving far faster than the wave's own scoring allows. */
  score(now: number, score: number, seconds: number) {
    if (score > 40 && score / Math.max(5, seconds) > 12) this.add(now, 4);
  }

  level(now: number): CheatLevel {
    const s = this.suspicion * Math.max(0, 1 - (now - this.lastAt) / DECAY_MS);
    if (s >= HARD_AT) return 'hard';
    if (s >= SOFT_AT) return 'soft';
    return 'none';
  }

  reset() {
    this.shotTimes = [];
    this.suspicion = 0;
    this.lastAt = 0;
    this.lastFlag = 0;
  }
}

export const isCheat = (watch: CheatWatch, now: number) => watch.level(now);
