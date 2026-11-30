const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY || 'BLyc2whirsM8cpIJX_WI82BUZrs2amyDNC9VtQpqZiaZPA5uyeHDtYUp5DDIUkRE1TlJewNkocVH4RaLf1FNtiI';

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export function isIOSPwa(): boolean {
  return (
    // Running as standalone PWA on iOS
    (window.navigator as any).standalone === true ||
    // Or Safari on iPhone/iPad (even if not yet in PWA mode)
    /iPad|iPhone|iPod/.test(navigator.userAgent)
  );
}

export async function requestWebPushSubscription(): Promise<PushSubscriptionJSON | null> {
  try {
    if (typeof Notification === 'undefined') return null;
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return null;

    const registration = await navigator.serviceWorker.ready;
    const sub = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    });
    return sub.toJSON();
  } catch (e) {
    console.error('[WebPush] subscribe failed:', e);
    return null;
  }
}

export async function syncWebPushSubscriptions(
  subscription: PushSubscriptionJSON,
  userId: string,
  subscribe: string[],
  unsubscribe: string[],
): Promise<void> {
  try {
    const res = await fetch('/api/webpush/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscription, userId, subscribe, unsubscribe }),
    });
    if (!res.ok) console.error('[WebPush] sync failed:', await res.text());
  } catch (e) {
    console.error('[WebPush] sync error:', e);
  }
}

export async function unregisterWebPushSubscription(userId: string): Promise<void> {
  try {
    await fetch('/api/webpush/unregister', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId }),
    });
  } catch (e) {
    console.error('[WebPush] unregister error:', e);
  }
}
