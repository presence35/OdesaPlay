// ── Boot dependency check: fail loudly instead of silently not starting ────
const REQUIRED_DEPS = ['express', 'web-push', 'firebase-admin'];
const MISSING_DEPS = REQUIRED_DEPS.filter((mod) => {
  try { require.resolve(mod); return false; } catch { return true; }
});
if (MISSING_DEPS.length) {
  console.error('============================================================');
  console.error('[BOOT] OdesaPlay cannot start: missing npm packages.');
  console.error(`[BOOT]   Missing: ${MISSING_DEPS.join(', ')}`);
  console.error('[BOOT]   Fix: Plesk → Node.js → "Run Node.js commands" → run:');
  console.error('[BOOT]       npm install --production');
  console.error('[BOOT]   Then restart the Node.js application.');
  console.error('============================================================');
  process.exit(1);
}

const express = require('express');
const path = require('path');
const { readFileSync, existsSync } = require('fs');

// ── Crash safety: never let a single error kill the whole server ───────────
process.on('uncaughtException', (err) => {
  console.error('[FATAL] Uncaught exception (keeping process alive):', err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[FATAL] Unhandled promise rejection (keeping process alive):', reason);
});

// ── Firebase Admin (optional — only loads if service-account.json exists) ────
let admin, adminDb;
const SA_PATH = path.join(__dirname, 'service-account.json');
if (existsSync(SA_PATH)) {
  try {
    const fbAdmin = require('firebase-admin');
    admin = fbAdmin;
    const sa = JSON.parse(readFileSync(SA_PATH, 'utf-8'));
    admin.initializeApp({ credential: admin.credential.cert(sa) });
    const { getFirestore } = require('firebase-admin/firestore');
    adminDb = getFirestore('ai-studio-2a6d6b8a-4e14-4fbf-a82e-397e0cd65800');
    console.log('[FCM] Firebase Admin initialized');
  } catch (e) {
    console.warn('[FCM] Failed to init Firebase Admin:', e.message);
  }
} else {
  console.warn('[FCM] service-account.json not found — push notifications disabled');
}

// ── VAPID / Web Push (iOS Safari PWA) ──────────────────────────────────────
let webPush;
const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY;
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY;
if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
  try {
    webPush = require('web-push');
    webPush.setVapidDetails('mailto:odesaplay@example.com', VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    console.log('[WebPush] VAPID initialized');
  } catch (e) {
    console.warn('[WebPush] Failed to init VAPID:', e.message);
  }
} else {
  console.warn('[WebPush] VAPID keys not configured — iOS push notifications disabled');
}

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

// ── Odesa air raid alert poller ────────────────────────────────────────────
let odesaAlertActive = false;
let odesaAlertData = { activeAlerts: [], regionEngName: 'Odeska region', lastUpdate: null };
const UBILLING_API = 'https://ubilling.net.ua/aerialalerts/';

// ── Web Push delivery helper ──────────────────────────────────────────────
async function sendWebPushToTopic(topic, title, body, url = '/') {
  if (!webPush || !adminDb) return;
  try {
    const snap = await adminDb
  .collection('artifacts').doc('odesa-gra-prod')
  .collection('public').doc('data')
  .collection('profiles').get();
    let sent = 0;
    for (const doc of snap.docs) {
      const prefs = doc.data().notifications;
      if (!prefs?.webPushSubscription || !prefs[topic]) continue;
      try {
        await webPush.sendNotification(prefs.webPushSubscription, JSON.stringify({ title, body, url }));
        sent++;
      } catch (e) {
        // 410 Gone — subscription expired or user uninstalled; remove it
        if (e.statusCode === 410) {
          await doc.ref.update({
            'notifications.webPushSubscription': admin.firestore.FieldValue.delete(),
          });
          console.log(`[WebPush] Removed stale subscription for ${doc.id}`);
        } else {
          console.error(`[WebPush] Send error for ${doc.id}:`, e.message);
        }
      }
    }
    if (sent > 0) console.log(`[WebPush] Sent to ${sent} subscriptions for topic "${topic}"`);
  } catch (e) {
    console.error(`[WebPush] Topic "${topic}" query error:`, e.message);
  }
}

// ── Unified broadcast: FCM + Web Push ─────────────────────────────────────
async function sendToTopic(topic, title, body, url = '/') {
  // Send via FCM (Android / Chrome)
  if (admin) {
    try {
      await admin.messaging().send({ topic, notification: { title, body }, data: { url } });
      console.log(`[FCM] Sent to topic "${topic}"`);
    } catch (e) {
      console.error(`[FCM] Topic "${topic}" error:`, e.message);
    }
  }
  // Send via Web Push (iOS Safari PWA)
  await sendWebPushToTopic(topic, title, body, url);
}

let idleCheckInterval = null;

async function checkOdesaAlerts() {
  try {
    const res = await fetch(UBILLING_API, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const odesa = data.states?.['Одеська область'] ?? {};
    const hasAirAlert = odesa.alertnow === true;
    odesaAlertData = {
      activeAlerts: hasAirAlert ? [{ type: 'AIR', lastUpdate: odesa.changed }] : [],
      regionEngName: 'Odeska region',
      lastUpdate: data.cachedat ?? null,
    };

    if (hasAirAlert && !odesaAlertActive) {
      odesaAlertActive = true;
      console.log('[ALERT] 🚨 Odesa air raid ACTIVE — pushing to topic');
      await sendToTopic(
        'odesa_alerts',
        '🚨 Air Raid — Odesa',
        'Sirens active! Defend the sky in Russian Drones.',
        '/drones?alert=1'
      );
    } else if (!hasAirAlert && odesaAlertActive) {
      odesaAlertActive = false;
      console.log('[ALERT] ✅ Odesa all clear');
      await sendToTopic(
        'odesa_alerts',
        '✅ All Clear — Odesa',
        'The danger has passed. Check the leaderboard!',
        '/'
      );
    }
  } catch (err) {
    console.error('[ALERT] Poll error:', err.message);
  }
}

// ── Idle re-engagement loop ─────────────────────────────────────────────────
async function sendIdleReminders() {
  await sendToTopic(
    'game_reminders',
    '🕹️ Miss you at OdesaPlay!',
    'Play a quick game and earn rewards.',
    '/'
  );
}

checkOdesaAlerts();
setInterval(checkOdesaAlerts, 300_000); // 5 min

// Start idle re-engagement every 72 hours after initial 72h delay
setTimeout(() => {
  sendIdleReminders();
  idleCheckInterval = setInterval(sendIdleReminders, 259_200_000); // 72h
}, 259_200_000); // 72h

// ── Tournament launch notifier ───────────────────────────────────────────────
const notifiedTournaments = new Set();

async function checkNewTournaments() {
  if (!admin) return;
  try {
    const snap = await adminDb.collectionGroup('venueTournaments')
      .where('status', '==', 'active')
      .get();
    snap.forEach(async doc => {
      const id = doc.id;
      if (notifiedTournaments.has(id)) return;
      notifiedTournaments.add(id);
      const data = doc.data();
      await sendToTopic(
        'tournament_launches',
        `🏆 New Tournament at ${data.venueName}!`,
        `Prize: ${data.prize} — Play now!`,
        `/${data.gameId || 'drones'}`
      );
    });
  } catch (e) {
    console.error('[TOURNAMENT] Poll error:', e.message);
  }
}

setInterval(checkNewTournaments, 30_000); // 30s

// ── Express server ──────────────────────────────────────────────────────────
const distPath = path.join(__dirname, 'dist');
const distExists = existsSync(distPath);
if (distExists) {
  // HTML must never be cached: hashed asset names change on every deploy, and
  // a stale index would request chunks that no longer exist.
  app.use(express.static(distPath, {
    setHeaders: function (res, filePath) {
      if (/\.html?$/i.test(filePath)) res.setHeader('Cache-Control', 'no-cache');
    },
  }));
} else {
  console.warn('[STATIC] dist/ directory not found — run "npm run build" first');
}

app.get('/api/alert-status', (_req, res) => {
  res.json({ active: odesaAlertActive, ...odesaAlertData });
});

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', uptime: process.uptime(), timestamp: new Date().toISOString() });
});

// ── Admin commands ─────────────────────────────────────────────────────────
// POST /api/admin/restart with x-admin-token: exits the process and lets Passenger respawn it.
// See admin-routes.js for why that is the whole mechanism, and why the route is inert without
// ADMIN_TOKEN in the environment.
const adminRoutes = require('./admin-routes');
const adminState = adminRoutes.install(app);
console.log(`[ADMIN] restart endpoint ${adminState.enabled ? 'enabled' : 'disabled (no ADMIN_TOKEN)'}`);

app.post('/api/update-subscriptions', async (req, res) => {
  if (!admin) return res.status(503).json({ error: 'FCM not configured' });
  const { token, userId, subscribe = [], unsubscribe = [] } = req.body;
  if (!token || !userId) return res.status(400).json({ error: 'token and userId required' });
  try {
    console.log(`[FCM] Subscription update for user ${userId}: subscribe=${JSON.stringify(subscribe)}, unsubscribe=${JSON.stringify(unsubscribe)}`);
    if (subscribe.length) {
      await admin.messaging().subscribeToTopic(token, subscribe);
    }
    if (unsubscribe.length) {
      await admin.messaging().unsubscribeFromTopic(token, unsubscribe);
    }
    res.json({ success: true });
  } catch (e) {
    console.error('[FCM] subscription error:', e.message);
    if (e.code === 'messaging/registration-token-not-registered') {
      try {
        const profileRef = adminDb
          .collection('artifacts').doc('odesa-gra-prod')
          .collection('public').doc('data')
          .collection('profiles').doc(userId);
        await profileRef.update({
          'notifications.fcmToken': admin.firestore.FieldValue.delete(),
          'notifications.fcmTokenUpdatedAt': admin.firestore.FieldValue.delete(),
        });
        console.log('[FCM] Removed invalid token for user', userId);
      } catch (cleanupErr) {
        console.error('[FCM] cleanup error:', cleanupErr);
      }
    }
    res.status(500).json({ error: e.message });
  }
});

// ── Expose VAPID public key to client ──────────────────────────────────────
app.get('/api/vapid-public-key', (_req, res) => {
  res.json({ publicKey: VAPID_PUBLIC_KEY || null });
});

// ── Web Push register / update ─────────────────────────────────────────────
app.post('/api/webpush/register', async (req, res) => {
  const { subscription, userId, subscribe = [], unsubscribe = [] } = req.body;
  if (!subscription || !userId) return res.status(400).json({ error: 'subscription and userId required' });
  if (!adminDb) return res.status(503).json({ error: 'Firestore not configured' });
  try {
    const profileRef = adminDb
      .collection('artifacts').doc('odesa-gra-prod')
      .collection('public').doc('data')
      .collection('profiles').doc(userId);
    // Store subscription and merge topic preferences
    const updateData = { 'notifications.webPushSubscription': subscription };
    for (const topic of subscribe) updateData[`notifications.${topic}`] = true;
    for (const topic of unsubscribe) updateData[`notifications.${topic}`] = admin.firestore.FieldValue.delete();
    await profileRef.set(updateData, { merge: true });
    console.log(`[WebPush] Registered subscription for user ${userId}`);
    res.json({ success: true });
  } catch (e) {
    console.error('[WebPush] register error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

// ── Web Push unregister ────────────────────────────────────────────────────
app.post('/api/webpush/unregister', async (req, res) => {
  const { userId } = req.body;
  if (!userId) return res.status(400).json({ error: 'userId required' });
  if (!adminDb) return res.status(503).json({ error: 'Firestore not configured' });
  try {
    const profileRef = adminDb
      .collection('artifacts').doc('odesa-gra-prod')
      .collection('public').doc('data')
      .collection('profiles').doc(userId);
    await profileRef.update({
      'notifications.webPushSubscription': admin.firestore.FieldValue.delete(),
    });
    console.log(`[WebPush] Unregistered subscription for user ${userId}`);
    res.json({ success: true });
  } catch (e) {
    console.error('[WebPush] unregister error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

// ── Short share links ─────────────────────────────────────────────────────
// /glasstube and /parallax are directories in the document root holding a one-file stub with its
// own Open Graph tags. A chat drops the trailing slash, the request reaches this app, and the
// catch-all below answers with the game SPA — so the link previewed the wrong site. Serve the stub
// file itself rather than redirecting: several crawlers read only the first response's tags.
// (nginx sometimes answers the slashed URL from disk instead; either way the tags are the stub's.)
for (const name of ['glasstube', 'parallax']) {
  app.get(`/${name}`, (_req, res) => {
    const page = path.join(__dirname, name, 'index.html');
    if (existsSync(page)) return res.sendFile(page);
    res.redirect(301, `/${name}/`);
  });
}

app.get('*', (req, res) => {
  if (!distExists) {
    return res.status(503).send('Application not built. Run "npm run build" first.');
  }
  // A cached old index can ask for a hashed chunk that was pruned. Serve the
  // current entry JS instead of the SPA HTML, so the MIME type stays valid.
  if (/^\/assets\/[^/]+\.js$/.test(req.path)) {
    try {
      const html = readFileSync(path.join(distPath, 'index.html'), 'utf-8');
      const match = html.match(/<script[^>]+src="(\/assets\/index-[^"]+\.js)"/);
      if (match) {
        const entry = path.join(distPath, match[1]);
        if (existsSync(entry)) {
          res.set('Content-Type', 'application/javascript; charset=utf-8');
          return res.sendFile(entry);
        }
      }
    } catch (e) {}
  }
  res.set('Cache-Control', 'no-cache');
  res.sendFile(path.join(distPath, 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log('============================================================');
  console.log('[BOOT] OdesaPlay server started');
  console.log(`[BOOT]   Node version: ${process.version}`);
  console.log(`[BOOT]   PID: ${process.pid}`);
  console.log(`[BOOT]   Port: ${PORT}`);
  console.log(`[BOOT]   Serving dist/: ${distExists ? 'YES' : 'NO (run "npm run build" locally and upload dist/)'}`);
  console.log(`[BOOT]   Firebase Admin: ${admin ? 'enabled' : 'disabled'}`);
  console.log(`[BOOT]   Web Push: ${webPush ? 'enabled' : 'disabled'}`);
  console.log(`[BOOT]   Health check: GET /api/health`);
  console.log('============================================================');
});
