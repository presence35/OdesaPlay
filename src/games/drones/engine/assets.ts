import { createTexture } from './gl';

export interface TextureEntry {
  tex: WebGLTexture;
  w: number;
  h: number;
}

export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'sync';
    img.onload = () => {
      const done = () => resolve(img);
      if (typeof img.decode === 'function') img.decode().then(done, done);
      else done();
    };
    img.onerror = () => reject(new Error(`image: ${url}`));
    img.src = url;
  });
}

export class TextureStore {
  private map = new Map<string, TextureEntry>();
  constructor(private gl: WebGL2RenderingContext) {}

  get(key: string): TextureEntry | null {
    return this.map.get(key) ?? null;
  }

  async load(key: string, url: string, nearest = false): Promise<TextureEntry | null> {
    const existing = this.map.get(key);
    if (existing) return existing;
    try {
      const img = await loadImage(url);
      const entry = {
        tex: createTexture(this.gl, img, !nearest, false, nearest),
        w: img.naturalWidth,
        h: img.naturalHeight,
      };
      this.map.set(key, entry);
      return entry;
    } catch {
      return null;
    }
  }

  set(key: string, source: TexImageSource, w: number, h: number, nearest = false): TextureEntry {
    const old = this.map.get(key);
    if (old) this.gl.deleteTexture(old.tex);
    const entry = {
      tex: createTexture(this.gl, source, !nearest, false, nearest),
      w,
      h,
    };
    this.map.set(key, entry);
    return entry;
  }

  delete(key: string) {
    const e = this.map.get(key);
    if (e) {
      this.gl.deleteTexture(e.tex);
      this.map.delete(key);
    }
  }

  destroy() {
    for (const e of this.map.values()) this.gl.deleteTexture(e.tex);
    this.map.clear();
  }
}
