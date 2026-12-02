import { createTexture } from './gl';

export interface CachedText {
  tex: WebGLTexture;
  w: number;
  h: number;
}

const FONT = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

export class TextCache {
  private map = new Map<string, CachedText>();
  private keys: string[] = [];
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d')!;

  constructor(private gl: WebGL2RenderingContext, private dpr: number) {}

  get(text: string, size: number, color: number, weight = 900): CachedText {
    const key = `${weight}|${size}|${color}|${text}`;
    const hit = this.map.get(key);
    if (hit) return hit;
    const scale = this.dpr;
    this.ctx.font = `${weight} ${Math.round(size * scale)}px ${FONT}`;
    const w = Math.max(1, Math.ceil(this.ctx.measureText(text).width) + 4);
    const h = Math.max(1, Math.ceil(size * scale * 1.35));
    this.canvas.width = w;
    this.canvas.height = h;
    const ctx = this.ctx;
    ctx.font = `${weight} ${Math.round(size * scale)}px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
    ctx.fillText(text, 2, h / 2);
    const out = { tex: createTexture(this.gl, this.canvas, false), w: w / scale, h: h / scale };
    this.map.set(key, out);
    this.keys.push(key);
    if (this.keys.length > 180) {
      const old = this.keys.shift()!;
      const dead = this.map.get(old);
      if (dead) {
        this.gl.deleteTexture(dead.tex);
        this.map.delete(old);
      }
    }
    return out;
  }

  clear() {
    for (const v of this.map.values()) this.gl.deleteTexture(v.tex);
    this.map.clear();
    this.keys.length = 0;
  }
}
