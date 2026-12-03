export const EXPLOSION_COLS = 4;
export const EXPLOSION_ROWS = 4;
export const EXPLOSION_FRAMES = EXPLOSION_COLS * EXPLOSION_ROWS;

/** Soft additive glow sprite: white-hot core, warm falloff, hard edge at the rim. */
export function bakeGlow(size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,235,180,0.8)');
  g.addColorStop(0.45, 'rgba(255,140,40,0.35)');
  g.addColorStop(1, 'rgba(255,80,20,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}
