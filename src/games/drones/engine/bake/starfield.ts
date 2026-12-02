export function bakeStarfield(width: number, height: number, seed: number, wave: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const t = Math.min(1, Math.max(0, (wave - 1) / 20));

  const bg = ctx.createLinearGradient(0, 0, 0, height);
  bg.addColorStop(0, '#050914');
  bg.addColorStop(0.65, '#070d1c');
  bg.addColorStop(1, '#0a1224');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  let st = (seed * 2654435761 + wave * 97) >>> 0;
  const rnd = () => {
    st = (st * 1664525 + 1013904223) >>> 0;
    return st / 4294967296;
  };

  // A faint band from the first wave; the wow nebula is reserved for events.
  ctx.save();
  ctx.globalAlpha = 0.03 + t * 0.13;
  ctx.translate(width * 0.5, height * 0.27);
  ctx.rotate(-0.35);
  const band = ctx.createLinearGradient(0, -height * 0.16, 0, height * 0.16);
  band.addColorStop(0, 'rgba(40,70,140,0)');
  band.addColorStop(0.45, 'rgba(78,124,210,0.55)');
  band.addColorStop(0.58, 'rgba(150,120,200,0.35)');
  band.addColorStop(1, 'rgba(40,70,140,0)');
  ctx.fillStyle = band;
  ctx.fillRect(-width, -height * 0.16, width * 2, height * 0.32);
  ctx.restore();

  // Distant dust clouds. Two at the start, eight by the last waves, each in a
  // different colour so the deep sky gains depth as the campaign goes on.
  const clouds = 2 + Math.round(t * 6);
  const tints = ['60,110,210', '150,90,205', '45,170,185', '215,140,80', '90,120,240', '120,70,160'];
  for (let i = 0; i < clouds; i++) {
    const cxp = rnd() * width;
    const cyp = height * (0.08 + rnd() * 0.55);
    const r = (40 + rnd() * 80) * (0.9 + t * 0.7);
    const tint = tints[i % tints.length];
    const g = ctx.createRadialGradient(cxp, cyp, 0, cxp, cyp, r);
    g.addColorStop(0, `rgba(${tint},${(0.05 + t * 0.11).toFixed(3)})`);
    g.addColorStop(0.6, `rgba(${tint},${(0.02 + t * 0.05).toFixed(3)})`);
    g.addColorStop(1, `rgba(${tint},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(cxp - r, cyp - r, r * 2, r * 2);
  }

  // Odesa rooftops: a dark parallax silhouette above the yellow horizon.
  const cityBase = height * 0.94;
  const cityTop = height * 0.84;
  ctx.fillStyle = '#060a12';
  let cx = -10;
  while (cx < width + 10) {
    const bw = 14 + rnd() * 42;
    const bh = height * (0.02 + rnd() * 0.07);
    ctx.fillRect(cx, cityBase - bh, bw, bh + height * 0.06);
    if (rnd() > 0.55) {
      ctx.fillRect(cx + bw * 0.2, cityBase - bh - height * 0.012, bw * 0.18, height * 0.012);
    }
    cx += bw + 2 + rnd() * 8;
  }
  for (let i = 0; i < width / 7; i++) {
    const wx = rnd() * width;
    const wy = cityTop + rnd() * (cityBase - cityTop);
    if (rnd() > 0.82) {
      ctx.fillStyle = `rgba(255,205,120,${(0.25 + rnd() * 0.5).toFixed(2)})`;
      ctx.fillRect(wx, wy, 1.2, 1.2);
    }
  }
  ctx.fillStyle = 'rgba(10,18,34,0.55)';
  ctx.fillRect(0, cityBase, width, height - cityBase);

  const layers = [
    { n: Math.round(width * height / 2600), size: 0.6, alpha: 0.35 },
    { n: Math.round(width * height / 5200), size: 1.0, alpha: 0.6 },
    { n: Math.round(width * height / 16000), size: 1.5, alpha: 0.85 },
  ];
  layers.forEach((l, li) => {
    for (let i = 0; i < Math.round(l.n * (0.65 + t * 0.7)); i++) {
      const x = rnd() * width;
      const y = Math.pow(rnd(), 1.2) * height * 0.86;
      const bright = rnd();
      ctx.fillStyle = `rgba(${200 + Math.round(bright * 55)},${220 + Math.round(bright * 30)},255,${(l.alpha * (0.5 + bright * 0.5)).toFixed(2)})`;
      ctx.fillRect(x, y, l.size + (bright > 0.96 ? 0.8 : 0), l.size + (bright > 0.96 ? 0.8 : 0));
      if (li === 2 && bright > 0.97) {
        ctx.strokeStyle = `rgba(190,235,255,0.55)`;
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        ctx.moveTo(x - 4, y); ctx.lineTo(x + 4, y);
        ctx.moveTo(x, y - 4); ctx.lineTo(x, y + 4);
        ctx.stroke();
      }
    }
  });
  return canvas;
}
