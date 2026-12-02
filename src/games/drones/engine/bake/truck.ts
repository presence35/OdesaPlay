// Truck finishes. The same body is used at three points in the campaign:
// a dusty, pixelated start, the clean modern truck, then a plated late-game
// version. Baking them once keeps the draw call identical.

const canvasOf = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};

/** Generic 8-bit pass: chunky pixels and a coarse palette, alpha kept sharp. */
export function bakePixel(src: HTMLImageElement | HTMLCanvasElement, factor = 4): HTMLCanvasElement {
  const sw = src instanceof HTMLImageElement ? src.naturalWidth : src.width;
  const sh = src instanceof HTMLImageElement ? src.naturalHeight : src.height;
  const small = canvasOf(Math.max(1, Math.round(sw / factor)), Math.max(1, Math.round(sh / factor)));
  const sctx = small.getContext('2d')!;
  sctx.imageSmoothingEnabled = true;
  sctx.drawImage(src, 0, 0, small.width, small.height);

  const img = sctx.getImageData(0, 0, small.width, small.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 60) { d[i + 3] = 0; continue; }
    d[i] = Math.round(d[i] / 51) * 51;
    d[i + 1] = Math.round(d[i + 1] / 51) * 51;
    d[i + 2] = Math.round(d[i + 2] / 51) * 51;
    d[i + 3] = 255;
  }
  sctx.putImageData(img, 0, 0);

  const out = canvasOf(sw, sh);
  const ctx = out.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small, 0, 0, sw, sh);
  return out;
}

/** Retro: heavy pixelation with a warm dust wash. */
export function bakeTruckRetro(img: HTMLImageElement): HTMLCanvasElement {
  const w = img.naturalWidth, h = img.naturalHeight;
  const out = canvasOf(w, h);
  const ctx = out.getContext('2d')!;
  const small = canvasOf(Math.max(1, Math.round(w / 7)), Math.max(1, Math.round(h / 7)));
  const sctx = small.getContext('2d')!;
  sctx.imageSmoothingEnabled = false;
  sctx.drawImage(img, 0, 0, small.width, small.height);

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small, 0, 0, w, h);

  // Dust, sun-fade and rust, clipped to the truck itself.
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = 'rgba(150,138,112,0.16)';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 18; i++) {
    const x = (i * 97) % w;
    const y = h * (0.6 + ((i * 37) % 24) / 100);
    const r = 10 + ((i * 53) % 18);
    ctx.fillStyle = `rgba(112,72,34,${0.08 + (i % 3) * 0.04})`;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 0.55, 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  return out;
}

/** Late game: bolted steel plates over the bed and doors. */
export function bakeTruckArmor(img: HTMLImageElement): HTMLCanvasElement {
  const w = img.naturalWidth, h = img.naturalHeight;
  const out = canvasOf(w, h);
  const ctx = out.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  ctx.globalCompositeOperation = 'source-atop';

  const plate = (x: number, y: number, pw: number, ph: number) => {
    ctx.fillStyle = '#3c4854';
    ctx.strokeStyle = '#18212b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, y, pw, ph, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#586674';
    ctx.fillRect(x + 3, y + 3, pw - 6, 3);
    ctx.fillStyle = '#212b35';
    for (const rx of [x + 7, x + pw - 9]) {
      for (const ry of [y + 9, y + ph - 10]) {
        ctx.beginPath();
        ctx.arc(rx, ry, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };

  plate(30, 108, 118, 42);
  plate(238, 118, 58, 74);
  ctx.globalCompositeOperation = 'source-over';
  return out;
}

/** The driver, drawn behind the body so it shows through the cab window. */
export function bakeDriver(): HTMLCanvasElement {
  const c = canvasOf(96, 112);
  const ctx = c.getContext('2d')!;
  ctx.lineJoin = 'round';
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#0b0f12';

  // Seat.
  ctx.fillStyle = '#2a2f36';
  ctx.beginPath();
  ctx.roundRect(12, 30, 24, 78, 8);
  ctx.fill();
  ctx.stroke();

  // Torso in an olive vest.
  ctx.fillStyle = '#4d5a35';
  ctx.beginPath();
  ctx.roundRect(24, 58, 46, 54, 12);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(28,36,20,0.55)';
  ctx.fillRect(30, 74, 34, 8);

  // Arm reaching for the wheel.
  ctx.fillStyle = '#4d5a35';
  ctx.beginPath();
  ctx.roundRect(56, 68, 30, 13, 7);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#c98a5b';
  ctx.beginPath();
  ctx.arc(83, 76, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Head, then helmet over the top half.
  ctx.fillStyle = '#c98a5b';
  ctx.beginPath();
  ctx.arc(48, 40, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#39472a';
  ctx.beginPath();
  ctx.arc(48, 36, 17, Math.PI, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#39472a';
  ctx.beginPath();
  ctx.roundRect(30, 33, 36, 6, 3);
  ctx.fill();
  ctx.stroke();

  // Steering wheel.
  ctx.strokeStyle = '#15191d';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(88, 84, 15, Math.PI * 0.62, Math.PI * 1.62);
  ctx.stroke();
  return c;
}
