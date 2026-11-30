// Talks to the live app's admin routes. Reads the token from .env (git-ignored) so the secret
// never sits in a command line, a shell history, or this file.
//
//   node scripts/admin.mjs health
//   node scripts/admin.mjs restart
//   node scripts/admin.mjs restart --dry-run     what it would call, without the token
//
// The restart is only half of an update: upload the new files first, then restart, then wait for
// /api/health to answer with a small uptime. Passenger re-reads server.js from disk on respawn —
// that is why the process has to die for a code change to take effect.
import { readFileSync } from 'node:fs'

const BASE = process.env.ODESAPLAY_BASE || 'https://odesaplay.com.ua'

function token() {
  let text = ''
  try {
    text = readFileSync(new URL('../.env', import.meta.url), 'utf-8')
  } catch {
    return null
  }
  const line = text.split(/\r?\n/).find((row) => row.trimStart().startsWith('ADMIN_TOKEN='))
  const value = line?.slice(line.indexOf('=') + 1).trim()
  return value || null
}

async function health(timeoutMs = 8000) {
  const response = await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(timeoutMs) })
  if (!response.ok) throw new Error(`health answered HTTP ${response.status}`)
  return response.json()
}

async function restart(dryRun) {
  const secret = token()
  if (!secret) {
    console.error('ADMIN_TOKEN is not in .env — add it there and to the Plesk Node.js environment first.')
    process.exit(2)
  }
  if (dryRun) {
    console.log(`POST ${BASE}/api/admin/restart with x-admin-token: <from .env>`)
    return
  }
  const before = await health()
  console.log(`call  POST /api/admin/restart (current pid ${before.uptime?.toFixed(0)}s old)`)

  const response = await fetch(`${BASE}/api/admin/restart`, {
    method: 'POST',
    headers: { 'x-admin-token': secret },
    signal: AbortSignal.timeout(10000),
  })
  if (response.status === 404) {
    console.error('refused: the route is inert (ADMIN_TOKEN missing in Plesk) or the token is wrong.')
    process.exit(1)
  }
  if (!response.ok) {
    console.error(`failed: HTTP ${response.status}`)
    process.exit(1)
  }
  const accepted = await response.json()
  console.log(`sent  accepted by pid ${accepted.pid}`)

  // The process may take a moment to die and be respawned; poll until a fresh one answers.
  for (let attempt = 0; attempt < 30; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1000))
    try {
      const after = await health(3000)
      if (after.uptime < before.uptime) {
        console.log(`live  new process is up, uptime ${after.uptime.toFixed(1)}s`)
        return
      }
    } catch {
      // Still down; the respawn is in progress.
    }
  }
  console.error('no fresh process answered within 30s — check Plesk → Node.js → Logs.')
  process.exit(1)
}

const command = process.argv[2]
const dryRun = process.argv.includes('--dry-run')

if (command === 'health') {
  console.log(JSON.stringify(await health(), null, 2))
} else if (command === 'restart') {
  await restart(dryRun)
} else {
  console.error('usage: node scripts/admin.mjs health|restart [--dry-run]')
  process.exit(2)
}
