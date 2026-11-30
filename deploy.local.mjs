// Passenger reads server.js when it spawns the process, so uploading the new file changes nothing
// until that process dies. This hook is the second half of the deploy: the bytes are verified, then
// the app is asked to reboot itself and the hook waits for a fresh process to answer /api/health.
//
// The token travels in .env -> scripts/admin.mjs and never crosses this file.
export default {
  async postDeploy(ctx) {
    ctx.log('restarting the app so Passenger reads the new files')
    ctx.run('npm run admin -- restart')
  },
}
