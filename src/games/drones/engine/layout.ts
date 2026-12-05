// The bottom strip's geometry, in one place, because three draw paths, the
// puff landing test and the skyline all have to agree on where the kerb is.
// They did not: the score row sat on the kerb, under the truck's wheels, and
// the city line was drawn inside the band.
//
// The numbers live in one dead end at the far left, stacked: the enemy flag
// over the score, the round over the ammo. Two numbers stacked left the whole
// rest of the strip to the health gauge, which is why it is one long run of
// twenty columns instead of two banks split around a centre plate.
export const HUD_STRIP = 52;   // band height, measured up from the bottom edge
export const HUD_KERB = 44;    // the yellow bar, and where the truck's wheels are
export const HUD_ROW_DY = 9;   // the two cell rows sit either side of the band's centre
export const HUD_CELL_H = 14;
// The left column: a 20 px mark and a four-digit number at 20 px.
const HUD_LEFT = 86;
// The wave alone at the right end. The campaign total used to sit behind it as
// a ghost, and two overlapping numbers read as a three-digit level.
const HUD_RIGHT = 52;
// The gas bar is a centred panel, not a full-bleed strip: twenty boxes across a
// phone screen read as a gauge across the whole city, and the HUD is not the
// game. The kerb stays full width because the truck drives along it.
const HUD_BAR_MAX = 400;
const hudBarW = (w: number) => Math.min(w * 0.94, HUD_BAR_MAX);
const hudBarLeft = (w: number) => (w - hudBarW(w)) / 2;

export const hudGeo = (w: number, h: number) => {
  const barW = hudBarW(w);
  const barL = hudBarLeft(w);
  const barR = barL + barW;
  const stripTop = h - HUD_STRIP;
  const midY = stripTop + HUD_STRIP / 2;
  const gap = 2;
  const per = 20;
  const c0L = barL + HUD_LEFT;
  const c0R = barR - HUD_RIGHT;
  const cw = Math.max(4, (c0R - c0L - gap * (per - 1)) / per);
  return {
    barL, barR, barW, stripTop, midY, gap, per, cw, c0L, c0R,
    waveX: barR - 6,
    row0: midY - HUD_ROW_DY,
    row1: midY + HUD_ROW_DY,
  };
};

export const hudCellX = (g: ReturnType<typeof hudGeo>, i: number) => (
  g.c0L + i * (g.cw + g.gap) + g.cw / 2
);

/** The cell a puff at `x` lands in: 0-19, left to right. */
export const hudCellAt = (g: ReturnType<typeof hudGeo>, x: number) => (
  Math.max(0, Math.min(g.per - 1, Math.floor((x - g.c0L) / (g.cw + g.gap))))
);
