import { clientsClaim } from 'workbox-core';
import { precacheAndRoute } from 'workbox-precaching';

clientsClaim();
self.skipWaiting();

precacheAndRoute(self.__WB_MANIFEST);

// Handles both FCM notifications (via firebase-messaging-sw.js) and
// VAPID Web Push notifications (iOS Safari PWA)
self.addEventListener('push', (event) => {
  let data;
  try {
    data = event.data?.json();
  } catch {
    data = {};
  }
  const title = data.title || 'ODESA ГРА';
  const options = {
    body: data.body || '',
    icon: data.icon || '/icons/icon-192.png',
    badge: data.badge || '/icons/icon-192.png',
    data: { url: data.url || '/' },
    vibrate: [200, 100, 200],
  };
  event.waitUntil(
    self.registration.showNotification(title, options).then(async () => {
      // Notify open app windows so they can show an in-app toast (foreground)
      const allClients = await self.clients.matchAll({ type: 'window' });
      for (const client of allClients) {
        client.postMessage({ type: 'PUSH_RECEIVED', title, body, url: data.url || '/' });
      }
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || '/';
  const urlToOpen = new URL(url, self.location.origin).href;
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url === urlToOpen) return client.focus();
      }
      return clients.openWindow(urlToOpen);
    })
  );
});
