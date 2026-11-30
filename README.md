<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/c8188cad-3059-453e-a286-8b52a449d19a

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Deploy to ukr.host Plesk

The live app is a Node/Express server (`server.js`) serving the pre-built `dist/`.

- **Server deps:** production-only, tiny — `express`, `firebase-admin`, `web-push`.
  Always run `npm install --production` on the server (Plesk → Node.js → "Run Node.js commands").
  Do **not** run plain `npm install` on the server (pulls 50+ build tools and is slow/wasteful).
- **Deploy:** rebuild `dist/` locally with `npm run build`, upload it, then restart the Node.js app.
  Restart alone does NOT install deps — if `node_modules` is missing on the server, restarting
  won't help; run `npm install --production` first.

### Restarting from a terminal

Passenger reads `server.js` when it spawns the process, so a code change needs the process to die.
`POST /api/admin/restart` does exactly that: it answers, then exits, and Passenger respawns from the
files on disk. One route, one verb, no shell — see `admin-routes.js` for the rules.

```
npm run admin -- health
npm run admin -- restart
npm run admin -- restart --dry-run
```

The token is `ADMIN_TOKEN` in `.env` (git-ignored) and in Plesk → Node.js → Environment variables.
Two copies of one value: the local one authorises the call, the Plesk one is what the app compares
against. With the Plesk copy missing the route answers 404 and nothing can be restarted from
outside. `restart` uploads nothing — put the new files in place first, then run it, and watch it
wait for a process with a smaller uptime to answer `/api/health`.

There is no deploy config for the app directory: the Plesk application root is not the FTP document
root (a stale `server.js` from August still answers at `/server.js` from the doc root). Upload
`server.js` and `admin-routes.js` to the application root shown in Plesk → Node.js.

### Next time the site is down — gather these before anything else
`server.js` prints a `[BOOT]` banner (PID, port, whether `dist/` is served, Firebase/WebPush status)
and a `[BOOT] Missing deps → run: npm install --production` error if packages are absent.
`GET /api/health` returns `{ status, uptime, timestamp }`.

Open Plesk → the domain's **Node.js** section and send me:
1. The **Logs** tab output for the app (the `[BOOT]` lines).
2. The **start command** it's configured to run (should be `npm start` → `node server.js`).
3. Whether `node_modules/` still exists on the server.
