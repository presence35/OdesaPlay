// The admin command surface: one route per verb, an exact allowlist, no shell.
//
// Passenger restarts a Node app by watching its child process die, so "reboot" is
// process.exit(0) and nothing else. There is no command string to parse and no shell to reach:
// adding a verb means adding a route, reviewed like any other code.
//
// The token comes from the environment, never from a file on disk. The OdesaPlay document root
// serves stray files (a stale server.js answered at /server.js), so a token file uploaded next to
// this app could become downloadable. With no ADMIN_TOKEN set the route answers 404 like any
// unclaimed path, which means an unconfigured deploy is inert rather than open.

const { timingSafeEqual } = require('crypto');

/**
 * Constant-time comparison of the header against the configured token.
 *
 * Length is checked first because timingSafeEqual throws on unequal buffers; a length difference
 * leaks only the token's length, which is fixed and public by construction.
 */
function tokenMatches(given, want) {
  if (typeof given !== 'string' || typeof want !== 'string') return false;
  if (want.length === 0) return false;
  const a = Buffer.from(given, 'utf8');
  const b = Buffer.from(want, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Installs the admin routes on an Express app.
 *
 * @param app  the Express app
 * @param token  the expected x-admin-token value; defaults to ADMIN_TOKEN
 * @param onRestart  what to do when a restart is requested; defaults to exiting the process
 * @returns {{enabled: boolean}} whether the route will ever do anything
 */
function install(app, { token = process.env.ADMIN_TOKEN, onRestart } = {}) {
  const enabled = Boolean(token);

  app.post('/api/admin/restart', (req, res) => {
    // 404 rather than 401: an unauthenticated caller learns nothing about what exists here.
    if (!enabled || !tokenMatches(req.get('x-admin-token'), token)) {
      return res.status(404).end();
    }
    console.log(`[ADMIN] restart requested from ${req.ip}`);
    res.json({ ok: true, pid: process.pid, uptime: process.uptime() });
    // The response has to flush before the process goes away, or the caller sees a dropped socket
    // and cannot tell a refused restart from a successful one.
    setTimeout(onRestart || (() => process.exit(0)), 250);
  });

  return { enabled };
}

module.exports = { install, tokenMatches };
