/**
 * Add to Home Screen, both platforms, without a library.
 *
 * Android/Chrome fires `beforeinstallprompt`; the event has to be captured
 * before React mounts or it is gone, so `initInstallCapture()` runs from main.
 * iOS Safari has no such event — the only way is Share → Add to Home Screen,
 * so that platform gets the instruction instead of a button.
 */

type PromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

let deferred: PromptEvent | null = null;
const listeners = new Set<() => void>();

export function initInstallCapture() {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', (e: Event) => {
    // Keep the event: Chrome would otherwise show its own mini-infobar, and we
    // want the one button, in the game's own language.
    e.preventDefault();
    deferred = e as PromptEvent;
    listeners.forEach(fn => fn());
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    listeners.forEach(fn => fn());
  });
}

export function onInstallAvailable(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function canInstallFromPrompt() {
  return !!deferred;
}

export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false;
  const ev = deferred;
  deferred = null;
  await ev.prompt();
  const choice = await ev.userChoice.catch(() => ({ outcome: 'dismissed' as const }));
  listeners.forEach(fn => fn());
  return choice.outcome === 'accepted';
}

export function isStandalone() {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(display-mode: standalone)').matches
    || (navigator as unknown as { standalone?: boolean }).standalone === true;
}

/** iOS and iPadOS Safari in a tab: the only install path is the share sheet. */
export function isIosSafari() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  const ios = /iPad|iPhone|iPod/.test(ua)
    // iPadOS reports itself as a Mac; the touch points give it away.
    || (navigator.platform === 'MacIntel' && (navigator as unknown as { maxTouchPoints?: number }).maxTouchPoints! > 1);
  const safari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  return ios && safari;
}

const DISMISS_KEY = 'install_hint_until';

export function installHintDismissed() {
  try {
    const until = Number(localStorage.getItem(DISMISS_KEY) || '0');
    return Number.isFinite(until) && Date.now() < until;
  } catch {
    return false;
  }
}

/** Two weeks: long enough not to nag, short enough to ask again. */
export function dismissInstallHint() {
  try {
    localStorage.setItem(DISMISS_KEY, String(Date.now() + 14 * 86400000));
  } catch {}
}
