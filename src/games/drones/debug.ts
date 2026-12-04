// The probes the owner checks from a console (haptics, mouse tuning, auto-pause
// inputs) used to be written on every frame in every build. They are still
// available, but only on a URL that asked for them: /drones?debug
const DEBUG = (() => {
  try {
    return new URLSearchParams(window.location.search).has('debug');
  } catch {
    return false;
  }
})();

export const isDebug = () => DEBUG;

/** Writes a probe global, but only when the page was opened with ?debug. */
export const debugProbe = (key: string, value: unknown) => {
  if (!DEBUG) return;
  (window as unknown as Record<string, unknown>)[key] = value;
};

/** Adds fields to an existing probe object (used by the mouse-tuning readout). */
export const debugPatch = (key: string, patch: Record<string, unknown>) => {
  if (!DEBUG) return;
  const w = window as unknown as Record<string, unknown>;
  w[key] = { ...(w[key] as Record<string, unknown> | undefined), ...patch };
};
