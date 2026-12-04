// Local "remind me later" for the drones intro. No push server: the browser
// is asked for notification permission, the due time lives in localStorage,
// and a live tab fires a real notification when it comes round. If the tab is
// gone by then, the next visit shows the reminder as a banner instead of
// pretending a notification happened.

export type Reminder = { at: number; minutes: number };

const KEY = 'drones_reminder_v1';
let timer: number | null = null;

export function readReminder(): Reminder | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const r = JSON.parse(raw) as Reminder;
    if (!r || typeof r.at !== 'number') return null;
    return r;
  } catch {
    return null;
  }
}

export function clearReminder() {
  try { localStorage.removeItem(KEY); } catch {}
  if (timer !== null) { clearTimeout(timer); timer = null; }
}

export function reminderDue(r: Reminder | null, now = Date.now()) {
  return !!r && r.at <= now;
}

async function notify(title: string, body: string) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification(title || 'RETRO РУС', {
      body,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: 'drones-reminder',
      data: { url: '/drones' },
    });
  } catch {
    // No service worker (or notifications unsupported) — the in-page banner
    // is the fallback and needs nothing here.
  }
}

const LABEL = (minutes: number) =>
  minutes >= 60 ? `${minutes / 60} h` : `${minutes} min`;

// Arms a timeout for a reminder that is still in the future. Safe to call on
// every boot; a due reminder is left to the banner, not fired silently.
export function armReminder(title: string) {
  if (timer !== null) { clearTimeout(timer); timer = null; }
  const r = readReminder();
  if (!r || reminderDue(r)) return;
  const wait = Math.min(r.at - Date.now(), 2 ** 31 - 1);
  timer = window.setTimeout(() => {
    timer = null;
    const current = readReminder();
    // Another tab may have replaced the reminder since this timer was armed.
    if (current?.at !== r.at) return;
    // setTimeout caps at ~24.8 days; re-arm instead of firing early.
    if (!reminderDue(current)) { armReminder(title); return; }
    void notify(title, `your ${LABEL(r.minutes)} is up — the sky is waiting`);
    try { localStorage.removeItem(KEY); } catch {}
  }, wait);
}

export async function scheduleReminder(
  minutes: number,
  ask: boolean,
): Promise<'set' | 'blocked'> {
  let allowed = typeof Notification !== 'undefined' && Notification.permission === 'granted';
  if (!allowed && ask && typeof Notification !== 'undefined' && Notification.permission === 'default') {
    try { allowed = (await Notification.requestPermission()) === 'granted'; } catch {}
  }
  const r: Reminder = { at: Date.now() + minutes * 60_000, minutes };
  try { localStorage.setItem(KEY, JSON.stringify(r)); } catch {}
  armReminder('');
  return allowed ? 'set' : 'blocked';
}

export function reminderClock(r: Reminder) {
  const d = new Date(r.at);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
