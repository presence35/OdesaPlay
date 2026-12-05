import { createProgram, createTarget, destroyTarget, fullscreenQuad, FULLSCREEN_VS, type RenderTarget } from './gl';

export interface ShockwaveState {
  x: number;
  y: number;
  r: number;
  s: number;
}

const BRIGHT_FS = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uTex;
out vec4 outColor;
void main() {
  vec3 c = texture(uTex, vUV).rgb;
  float l = max(c.r, max(c.g, c.b));
  float k = smoothstep(0.68, 1.05, l);
  float hdrBoost = 1.0 + max(0.0, l - 1.0) * 0.45;
  outColor = vec4(c * k * hdrBoost, 1.0);
}`;

const KAWASE_DOWN_FS = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uTex;
uniform vec2 uHalfPixel;
out vec4 outColor;
void main() {
  vec3 sum = texture(uTex, vUV).rgb * 4.0;
  sum += texture(uTex, vUV - uHalfPixel).rgb;
  sum += texture(uTex, vUV + uHalfPixel).rgb;
  sum += texture(uTex, vUV + vec2(uHalfPixel.x, -uHalfPixel.y)).rgb;
  sum += texture(uTex, vUV - vec2(uHalfPixel.x, -uHalfPixel.y)).rgb;
  outColor = vec4(sum * 0.125, 1.0);
}`;

const KAWASE_UP_FS = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uTex;
uniform sampler2D uBase;
uniform vec2 uHalfPixel;
out vec4 outColor;
void main() {
  vec2 hp = uHalfPixel;
  vec3 sum = texture(uTex, vUV + vec2(-hp.x * 2.0, 0.0)).rgb;
  sum += texture(uTex, vUV + vec2(-hp.x, hp.y)).rgb * 2.0;
  sum += texture(uTex, vUV + vec2(0.0, hp.y * 2.0)).rgb;
  sum += texture(uTex, vUV + vec2(hp.x, hp.y)).rgb * 2.0;
  sum += texture(uTex, vUV + vec2(hp.x * 2.0, 0.0)).rgb;
  sum += texture(uTex, vUV + vec2(hp.x, -hp.y)).rgb * 2.0;
  sum += texture(uTex, vUV + vec2(0.0, -hp.y * 2.0)).rgb;
  sum += texture(uTex, vUV + vec2(-hp.x, -hp.y)).rgb * 2.0;
  vec3 base = texture(uBase, vUV).rgb;
  outColor = vec4(base + (sum / 12.0) * 0.82, 1.0);
}`;

const COMPOSITE_FS = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform vec2 uRes;
uniform float uBloomAmount;
uniform float uScanline;
uniform float uChroma;
uniform float uTime;
uniform vec4 uShocks[4]; // xy = centre, z = radius, w = strength
uniform float uFlash;
uniform float uZoom;
uniform vec2 uLensUV;       // portal centre, screen space (y=0 top)
uniform float uLensRadius;  // normalized to height
uniform float uLensFade;
out vec4 outColor;

vec3 filmic(vec3 x) {
  vec3 a = x * (2.51 * x + 0.03);
  vec3 b = x * (2.43 * x + 0.59) + 0.14;
  return clamp(a / b, 0.0, 1.0);
}

// Interleaved gradient noise dithering breaks 8-bit OLED banding in dark night skies.
float ign(vec2 p) {
  vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
  return fract(magic.z * fract(dot(p, magic.xy)));
}

void main() {
  float aspect = uRes.x / max(uRes.y, 1.0);
  vec2 uv = (vUV - 0.5) / uZoom + 0.5;
  vec2 totalOffset = vec2(0.0);
  float totalRing = 0.0;
  for (int i = 0; i < 4; i++) {
    vec4 sh = uShocks[i];
    if (sh.w <= 0.001) continue;
    vec2 sd = (uv - sh.xy) * vec2(aspect, 1.0);
    float sdist = length(sd);
    float ring = exp(-pow((sdist - sh.z) / 0.042, 2.0)) * sh.w;
    totalOffset -= (sd / max(sdist, 0.0001)) * ring * 0.032 / vec2(aspect, 1.0);
    totalRing += ring;
  }
  uv += totalOffset;

  // The portal's lens belongs to the whole picture, not just the sky: the moon,
  // the threats and the rig are all behind that hole and have to bend with it.
  // The same point-mass map as the sky shader, applied once here so nothing is
  // bent twice; the portal's own disc is the lens, so it is left alone.
  if (uLensFade > 0.001) {
    vec2 lensUV = vec2(uLensUV.x, 1.0 - uLensUV.y);
    vec2 ld = (uv - lensUV) * vec2(aspect, 1.0);
    float lr = length(ld);
    if (lr > 0.0001) {
      float R = uLensRadius;
      float einstein = R * 2.0;
      float rr = max(lr, R * 0.70);
      float beta = rr - (einstein * einstein) / rr;
      beta = sign(beta) * max(abs(beta), R * 0.045);
      float k = clamp(mix(1.0, beta / rr, uLensFade), -2.2, 1.0);
      k = mix(1.0, k, smoothstep(R * 0.98, R * 1.12, lr));
      uv = lensUV + vec2(ld.x / aspect, ld.y) * k;
    }
  }

  vec2 c = uv - 0.5;
  float ca = uChroma * 0.002 + totalRing * 0.0055;
  vec3 col;
  col.r = texture(uScene, uv + c * ca).r;
  col.g = texture(uScene, uv).g;
  col.b = texture(uScene, uv - c * ca).b;

  if (uBloomAmount > 0.001) {
    col += texture(uBloom, uv).rgb * uBloomAmount;
  }
  col += vec3(1.0, 0.72, 0.42) * min(1.2, totalRing) * 0.24;
  col = filmic(col * 1.06);

  float vig = smoothstep(0.95, 0.35, length(c * vec2(1.0, 0.9)));
  col *= mix(0.70, 1.0, vig);

  float line = 0.5 + 0.5 * cos(gl_FragCoord.y * 2.094);
  col *= 1.0 - uScanline * (1.0 - line);
  col = mix(col, vec3(1.0), clamp(uFlash, 0.0, 1.0));
  col += (ign(gl_FragCoord.xy + fract(uTime * 13.7)) - 0.5) / 255.0;
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

export class PostFX {
  private brightProg: WebGLProgram;
  private downProg: WebGLProgram;
  private upProg: WebGLProgram;
  private compositeProg: WebGLProgram;
  private quad: { vao: WebGLVertexArrayObject; buffer: WebGLBuffer };
  private scene: RenderTarget | null = null;
  private bright: RenderTarget | null = null;
  private downTargets: RenderTarget[] = [];
  private upTargets: RenderTarget[] = [];
  private bloomLevels = 3;
  private hdr = true;

  private uBrightTex: WebGLUniformLocation | null;
  private uDownTex: WebGLUniformLocation | null;
  private uDownHalf: WebGLUniformLocation | null;
  private uUpTex: WebGLUniformLocation | null;
  private uUpBase: WebGLUniformLocation | null;
  private uUpHalf: WebGLUniformLocation | null;
  private uScene: WebGLUniformLocation | null;
  private uBloom: WebGLUniformLocation | null;
  private uRes: WebGLUniformLocation | null;
  private uBloomAmount: WebGLUniformLocation | null;
  private uScanline: WebGLUniformLocation | null;
  private uChroma: WebGLUniformLocation | null;
  private uTime: WebGLUniformLocation | null;
  private uShocks: WebGLUniformLocation | null;
  private uFlash: WebGLUniformLocation | null;
  private uZoom: WebGLUniformLocation | null;
  private uLensUV: WebGLUniformLocation | null;
  private uLensRadius: WebGLUniformLocation | null;
  private uLensFade: WebGLUniformLocation | null;
  private shockVec = new Float32Array(16);

  constructor(private gl: WebGL2RenderingContext, private w: number, private h: number, hdr = true, bloomLevels = 3) {
    this.hdr = hdr;
    this.bloomLevels = bloomLevels;
    this.brightProg = createProgram(gl, FULLSCREEN_VS, BRIGHT_FS);
    this.downProg = createProgram(gl, FULLSCREEN_VS, KAWASE_DOWN_FS);
    this.upProg = createProgram(gl, FULLSCREEN_VS, KAWASE_UP_FS);
    this.compositeProg = createProgram(gl, FULLSCREEN_VS, COMPOSITE_FS);
    this.quad = fullscreenQuad(gl);

    this.uBrightTex = gl.getUniformLocation(this.brightProg, 'uTex');
    this.uDownTex = gl.getUniformLocation(this.downProg, 'uTex');
    this.uDownHalf = gl.getUniformLocation(this.downProg, 'uHalfPixel');
    this.uUpTex = gl.getUniformLocation(this.upProg, 'uTex');
    this.uUpBase = gl.getUniformLocation(this.upProg, 'uBase');
    this.uUpHalf = gl.getUniformLocation(this.upProg, 'uHalfPixel');

    this.uScene = gl.getUniformLocation(this.compositeProg, 'uScene');
    this.uBloom = gl.getUniformLocation(this.compositeProg, 'uBloom');
    this.uRes = gl.getUniformLocation(this.compositeProg, 'uRes');
    this.uBloomAmount = gl.getUniformLocation(this.compositeProg, 'uBloomAmount');
    this.uScanline = gl.getUniformLocation(this.compositeProg, 'uScanline');
    this.uChroma = gl.getUniformLocation(this.compositeProg, 'uChroma');
    this.uTime = gl.getUniformLocation(this.compositeProg, 'uTime');
    this.uShocks = gl.getUniformLocation(this.compositeProg, 'uShocks[0]');
    this.uFlash = gl.getUniformLocation(this.compositeProg, 'uFlash');
    this.uZoom = gl.getUniformLocation(this.compositeProg, 'uZoom');
    this.uLensUV = gl.getUniformLocation(this.compositeProg, 'uLensUV');
    this.uLensRadius = gl.getUniformLocation(this.compositeProg, 'uLensRadius');
    this.uLensFade = gl.getUniformLocation(this.compositeProg, 'uLensFade');
    this.allocate();
  }

  get isHdr(): boolean { return this.scene?.hdr ?? false; }

  private allocate() {
    const gl = this.gl;
    destroyTarget(gl, this.scene);
    destroyTarget(gl, this.bright);
    for (const t of this.downTargets) destroyTarget(gl, t);
    for (const t of this.upTargets) destroyTarget(gl, t);
    this.downTargets = [];
    this.upTargets = [];

    this.scene = createTarget(gl, this.w, this.h, this.hdr);
    if (this.bloomLevels <= 0) {
      this.bright = null;
      return;
    }
    const bw = Math.max(2, Math.floor(this.w / 2));
    const bh = Math.max(2, Math.floor(this.h / 2));
    this.bright = createTarget(gl, bw, bh, this.hdr);

    let lw = bw, lh = bh;
    for (let i = 0; i < this.bloomLevels; i++) {
      lw = Math.max(2, Math.floor(lw / 2));
      lh = Math.max(2, Math.floor(lh / 2));
      this.downTargets.push(createTarget(gl, lw, lh, this.hdr));
    }
    for (let i = 0; i < this.bloomLevels - 1; i++) {
      const ref = this.downTargets[i];
      this.upTargets.push(createTarget(gl, ref.w, ref.h, this.hdr));
    }
  }

  configure(w: number, h: number, hdr: boolean, bloomLevels: number) {
    if (w === this.w && h === this.h && hdr === this.hdr && bloomLevels === this.bloomLevels) return;
    this.w = w;
    this.h = h;
    this.hdr = hdr;
    this.bloomLevels = bloomLevels;
    this.allocate();
  }

  resize(w: number, h: number) {
    if (w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    this.allocate();
  }

  begin() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene!.fbo);
    gl.viewport(0, 0, this.w, this.h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  present(
    time: number,
    chroma = 0,
    scanline = 0.04,
    fx: { shocks: ShockwaveState[]; flash: number; zoom: number; lens?: { x: number; y: number; r: number; fade: number } | null },
  ) {
    const gl = this.gl;
    let bloomTex = this.scene!.tex;
    const activeBloom = this.bloomLevels > 0 && this.bright !== null && this.downTargets.length > 0;

    if (activeBloom) {
      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.bright!.fbo);
      gl.viewport(0, 0, this.bright!.w, this.bright!.h);
      this.drawFullscreen(this.brightProg, this.scene!.tex, this.uBrightTex);

      let prev = this.bright!;
      for (const dst of this.downTargets) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
        gl.viewport(0, 0, dst.w, dst.h);
        gl.useProgram(this.downProg);
        gl.bindVertexArray(this.quad.vao);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, prev.tex);
        gl.uniform1i(this.uDownTex, 0);
        gl.uniform2f(this.uDownHalf, 0.5 / prev.w, 0.5 / prev.h);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        prev = dst;
      }

      if (this.downTargets.length === 1) {
        bloomTex = this.downTargets[0].tex;
      } else {
        let upSrc = this.downTargets[this.downTargets.length - 1];
        for (let i = this.downTargets.length - 2; i >= 0; i--) {
          const base = this.downTargets[i];
          const dst = this.upTargets[i];
          gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
          gl.viewport(0, 0, dst.w, dst.h);
          gl.useProgram(this.upProg);
          gl.bindVertexArray(this.quad.vao);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, upSrc.tex);
          gl.uniform1i(this.uUpTex, 0);
          gl.activeTexture(gl.TEXTURE1);
          gl.bindTexture(gl.TEXTURE_2D, base.tex);
          gl.uniform1i(this.uUpBase, 1);
          gl.uniform2f(this.uUpHalf, 0.5 / upSrc.w, 0.5 / upSrc.h);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          upSrc = dst;
        }
        bloomTex = upSrc.tex;
      }
      gl.enable(gl.BLEND);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.w, this.h);
    gl.useProgram(this.compositeProg);
    gl.bindVertexArray(this.quad.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.scene!.tex);
    gl.uniform1i(this.uScene, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, bloomTex);
    gl.uniform1i(this.uBloom, 1);
    gl.uniform2f(this.uRes, this.w, this.h);
    gl.uniform1f(this.uBloomAmount, activeBloom ? (this.scene!.hdr ? 0.42 : 0.52) : 0);
    gl.uniform1f(this.uScanline, scanline);
    gl.uniform1f(this.uChroma, chroma);
    gl.uniform1f(this.uTime, time * 0.001);

    const shockVec = this.shockVec;
    shockVec.fill(0);
    for (let i = 0; i < 4; i++) {
      const sh = fx.shocks[i];
      if (sh) {
        shockVec[i * 4] = sh.x;
        shockVec[i * 4 + 1] = sh.y;
        shockVec[i * 4 + 2] = sh.r;
        shockVec[i * 4 + 3] = sh.s;
      }
    }
    gl.uniform4fv(this.uShocks, shockVec);
    gl.uniform1f(this.uFlash, fx.flash);
    gl.uniform1f(this.uZoom, fx.zoom);
    const lens = fx.lens;
    gl.uniform2f(this.uLensUV, lens ? lens.x : 0, lens ? lens.y : 0);
    gl.uniform1f(this.uLensRadius, lens ? lens.r : 0.001);
    gl.uniform1f(this.uLensFade, lens ? lens.fade : 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
  }

  private drawFullscreen(program: WebGLProgram, tex: WebGLTexture, texLoc: WebGLUniformLocation | null) {
    const gl = this.gl;
    gl.useProgram(program);
    gl.bindVertexArray(this.quad.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(texLoc, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  destroy() {
    const gl = this.gl;
    destroyTarget(gl, this.scene);
    destroyTarget(gl, this.bright);
    for (const t of this.downTargets) destroyTarget(gl, t);
    for (const t of this.upTargets) destroyTarget(gl, t);
    gl.deleteProgram(this.brightProg);
    gl.deleteProgram(this.downProg);
    gl.deleteProgram(this.upProg);
    gl.deleteProgram(this.compositeProg);
    gl.deleteBuffer(this.quad.buffer);
    gl.deleteVertexArray(this.quad.vao);
  }
}
