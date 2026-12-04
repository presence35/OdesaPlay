// The hub advertises the host SDK on `window.Odesa` before it renders a game.
// Declared here as well as in the hub so this game type-checks on its own
// (`tsconfig.drones.json`) instead of borrowing another game's global.
interface Window {
  Odesa: any;
}
