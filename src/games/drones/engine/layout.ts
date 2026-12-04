// The bottom strip's geometry, in one place, because three draw paths, the
// puff landing test and the skyline all have to agree on where the kerb is.
// They did not: the score row sat on the kerb, under the truck's wheels, and
// the city line was drawn inside the band.
//
// The numbers sit on the same two rows as the cells — score in the left dead
// end, bullets in the right, the wave on a plate between two banks of ten — so
// there is no separate text row and the strip is as short as its cells.
// The bottom strip. One place for the geometry: the dark band, the kerb the
// rig stands on, the text row and the two rows of gas cells. These numbers were
// scattered across three draw paths and a puff landing test, which is how the
// text row ended up sitting on the kerb with the score under the wheels.
export const HUD_STRIP = 52;   // band height, measured up from the bottom edge
export const HUD_KERB = 44;    // the yellow bar, and where the truck's wheels are
export const HUD_ROW_DY = 10;  // the two cell rows sit either side of the band's centre
export const HUD_CELL_H = 16;
const HUD_SIDE = 60;    // dead ends of the band: flag + score, bullets
const HUD_WAVE_W = 52;  // the wave plate between the two banks of cells
// The gas bar is a centred panel, not a full-bleed strip: twenty boxes across a
// phone screen read as a gauge across the whole city, and the HUD is not the
// game. The kerb stays full width because the truck drives along it.
const HUD_BAR_MAX = 400;
const hudBarW = (w: number) => Math.min(w * 0.94, HUD_BAR_MAX);
const hudBarLeft = (w: number) => (w - hudBarW(w)) / 2;

// One geometry for the whole strip. The numbers sit on the same two rows as
// the cells — the score in the left dead end, the bullets in the right, the
// wave on a plate between two banks of ten — so there is no separate text row
// and the whole thing sits 24 px lower than a stack.
export const hudGeo = (w: number, h: number) => {
  const barW = hudBarW(w);
  const barL = hudBarLeft(w);
  const barR = barL + barW;
  const stripTop = h - HUD_STRIP;
  const midY = stripTop + HUD_STRIP / 2;
  const gap = 2;
  const waveL = w / 2 - HUD_WAVE_W / 2;
  const waveR = w / 2 + HUD_WAVE_W / 2;
  const c0L = barL + HUD_SIDE;
  const c0R = waveL - 2;
  const c1L = waveR + 2;
  const c1R = barR - HUD_SIDE;
  const per = 10;
  // Both banks carry the same cell width, or the two halves of an even bar
  // would not line up.
  const cw = Math.max(4, Math.min(
    (c0R - c0L - gap * (per - 1)) / per,
    (c1R - c1L - gap * (per - 1)) / per,
  ));
  return {
    barL, barR, barW, stripTop, midY, gap, waveL, waveR, c0L, c0R, c1L, c1R, cw, per,
    row0: midY - HUD_ROW_DY,
    row1: midY + HUD_ROW_DY,
  };
};

export const hudCellX = (g: ReturnType<typeof hudGeo>, i: number) => (
  i < g.per
    ? g.c0L + i * (g.cw + g.gap) + g.cw / 2
    : g.c1L + (i - g.per) * (g.cw + g.gap) + g.cw / 2
);

/** The cell a puff at `x` lands in: 0-9 on the left bank, 10-19 on the right. */
export const hudCellAt = (g: ReturnType<typeof hudGeo>, x: number) => (
  x < g.waveL
    ? Math.max(0, Math.min(g.per - 1, Math.floor((x - g.c0L) / (g.cw + g.gap))))
    : Math.max(0, Math.min(g.per - 1, Math.floor((x - g.c1L) / (g.cw + g.gap)))) + g.per
);
