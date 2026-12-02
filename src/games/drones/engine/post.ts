import { createProgram, createTarget, destroyTarget, fullscreenQuad, FULLSCREEN_VS, type RenderTarget } from './gl';

const BRIGHT_FS = `#version 300 es
precision mediump float;
in vec2 vUV;
uniform sampler2D uTex;
out vec4 outColor;
void main() {
  vec3 c = texture(uTex, vUV).rgb;
  float l = max(c.r, max(c.g, c.b));
  float k = smoothstep(0.62, 0.92, l);
  outColor = vec4(c * k, 1.0);
}`;

const BLUR_FS = `#version 300 es
precision mediump float;
in vec2 vUV;
uniform sampler2D uTex;
uniform vec2 uDir;
out vec4 outColor;
void main() {
  vec3 sum = texture(uTex, vUV).rgb * 0.227027;
  sum += texture(uTex, vUV + uDir * 1.384615).rgb * 0.316216;
  sum += texture(uTex, vUV - uDir * 1.384615).rgb * 0.316216;
  sum += texture(uTex, vUV + uDir * 3.230769).rgb * 0.070270;
  sum += texture(uTex, vUV - uDir * 3.230769).rgb * 0.070270;
  outColor = vec4(sum, 1.0);
}`;

const COMPOSITE_FS = `#version 300 es
precision mediump float;
in vec2 vUV;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform vec2 uRes;
uniform float uBloomAmount;
uniform float uScanline;
uniform float uChroma;
uniform float uTime;
uniform vec4 uShock;   // xy = centre, z = radius, w = strength
uniform float uFlash;
uniform float uZoom;
out vec4 outColor;

vec3 filmic(vec3 x) {
  // Gentler than ACES: keeps the midtones alive, lets highlights burn.
  vec3 a = x * (2.51 * x + 0.03);
  vec3 b = x * (2.43 * x + 0.59) + 0.14;
  return clamp(a / b, 0.0, 1.0);
}

void main() {
  float aspect = uRes.x / max(uRes.y, 1.0);
  vec2 uv = (vUV - 0.5) / uZoom + 0.5;

  // Radial shockwave refraction.
  vec2 sd = (uv - uShock.xy) * vec2(aspect, 1.0);
  float sdist = length(sd);
  float ring = exp(-pow((sdist - uShock.z) / 0.045, 2.0)) * uShock.w;
  uv -= (sd / max(sdist, 0.0001)) * ring * 0.035 / vec2(aspect, 1.0);

  vec2 c = uv - 0.5;
  float ca = uChroma * 0.002 + ring * 0.006;
  vec3 col;
  col.r = texture(uScene, uv + c * ca).r;
  col.g = texture(uScene, uv).g;
  col.b = texture(uScene, uv - c * ca).b;
  vec3 bloom = texture(uBloom, uv).rgb;
  col += bloom * uBloomAmount;
  col += vec3(1.0, 0.72, 0.42) * ring * 0.28;
  col = filmic(col * 1.08);
  float vig = smoothstep(0.95, 0.35, length(c * vec2(1.0, 0.9)));
  col *= mix(0.68, 1.0, vig);
  float line = 0.5 + 0.5 * cos(gl_FragCoord.y * 2.094);
  col *= 1.0 - uScanline * (1.0 - line);
  col = mix(col, vec3(1.0), clamp(uFlash, 0.0, 1.0));
  outColor = vec4(col, 1.0);
}`;

export class PostFX {
  private brightProg: WebGLProgram;
  private blurProg: WebGLProgram;
  private compositeProg: WebGLProgram;
  private quad: { vao: WebGLVertexArrayObject; buffer: WebGLBuffer };
  private scene: RenderTarget | null = null;
  private bright: RenderTarget | null = null;
  private blurA: RenderTarget | null = null;
  private blurB: RenderTarget | null = null;

  private uBrightTex: WebGLUniformLocation | null;
  private uBlurTex: WebGLUniformLocation | null;
  private uBlurDir: WebGLUniformLocation | null;
  private uScene: WebGLUniformLocation | null;
  private uBloom: WebGLUniformLocation | null;
  private uRes: WebGLUniformLocation | null;
  private uBloomAmount: WebGLUniformLocation | null;
  private uScanline: WebGLUniformLocation | null;
  private uChroma: WebGLUniformLocation | null;
  private uTime: WebGLUniformLocation | null;
  private uShock: WebGLUniformLocation | null;
  private uFlash: WebGLUniformLocation | null;
  private uZoom: WebGLUniformLocation | null;

  constructor(private gl: WebGL2RenderingContext, private w: number, private h: number) {
    this.brightProg = createProgram(gl, FULLSCREEN_VS, BRIGHT_FS);
    this.blurProg = createProgram(gl, FULLSCREEN_VS, BLUR_FS);
    this.compositeProg = createProgram(gl, FULLSCREEN_VS, COMPOSITE_FS);
    this.quad = fullscreenQuad(gl);
    this.uBrightTex = gl.getUniformLocation(this.brightProg, 'uTex');
    this.uBlurTex = gl.getUniformLocation(this.blurProg, 'uTex');
    this.uBlurDir = gl.getUniformLocation(this.blurProg, 'uDir');
    this.uScene = gl.getUniformLocation(this.compositeProg, 'uScene');
    this.uBloom = gl.getUniformLocation(this.compositeProg, 'uBloom');
    this.uRes = gl.getUniformLocation(this.compositeProg, 'uRes');
    this.uBloomAmount = gl.getUniformLocation(this.compositeProg, 'uBloomAmount');
    this.uScanline = gl.getUniformLocation(this.compositeProg, 'uScanline');
    this.uChroma = gl.getUniformLocation(this.compositeProg, 'uChroma');
    this.uTime = gl.getUniformLocation(this.compositeProg, 'uTime');
    this.uShock = gl.getUniformLocation(this.compositeProg, 'uShock');
    this.uFlash = gl.getUniformLocation(this.compositeProg, 'uFlash');
    this.uZoom = gl.getUniformLocation(this.compositeProg, 'uZoom');
    this.allocate();
  }

  get sceneTexture(): WebGLTexture | null { return this.scene?.tex ?? null; }

  private allocate() {
    const gl = this.gl;
    destroyTarget(gl, this.scene);
    destroyTarget(gl, this.bright);
    destroyTarget(gl, this.blurA);
    destroyTarget(gl, this.blurB);
    this.scene = createTarget(gl, this.w, this.h);
    const qw = Math.max(1, Math.floor(this.w / 4));
    const qh = Math.max(1, Math.floor(this.h / 4));
    this.bright = createTarget(gl, qw, qh);
    this.blurA = createTarget(gl, qw, qh);
    this.blurB = createTarget(gl, qw, qh);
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
    bloom: boolean,
    time: number,
    chroma = 0,
    scanline = 0.04,
    fx: { shock: { x: number; y: number; r: number; s: number }; flash: number; zoom: number } = {
      shock: { x: 0.5, y: 0.5, r: 0, s: 0 }, flash: 0, zoom: 1,
    },
  ) {
    const gl = this.gl;
    if (bloom) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.bright!.fbo);
      gl.viewport(0, 0, this.bright!.w, this.bright!.h);
      this.drawFullscreen(this.brightProg, this.scene!.tex, this.uBrightTex, () => {});

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.blurA!.fbo);
      gl.viewport(0, 0, this.blurA!.w, this.blurA!.h);
      this.drawFullscreen(this.blurProg, this.bright!.tex, this.uBlurTex, () => {
        gl.uniform2f(this.uBlurDir, 1 / this.blurA!.w, 0);
      });

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.blurB!.fbo);
      gl.viewport(0, 0, this.blurB!.w, this.blurB!.h);
      this.drawFullscreen(this.blurProg, this.blurA!.tex, this.uBlurTex, () => {
        gl.uniform2f(this.uBlurDir, 0, 1 / this.blurB!.h);
      });
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.w, this.h);
    gl.useProgram(this.compositeProg);
    gl.bindVertexArray(this.quad.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.scene!.tex);
    gl.uniform1i(this.uScene, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, bloom ? this.blurB!.tex : this.scene!.tex);
    gl.uniform1i(this.uBloom, 1);
    gl.uniform2f(this.uRes, this.w, this.h);
    gl.uniform1f(this.uBloomAmount, bloom ? 0.65 : 0);
    gl.uniform1f(this.uScanline, scanline);
    gl.uniform1f(this.uChroma, chroma);
    gl.uniform1f(this.uTime, time * 0.001);
    gl.uniform4f(this.uShock, fx.shock.x, fx.shock.y, fx.shock.r, fx.shock.s);
    gl.uniform1f(this.uFlash, fx.flash);
    gl.uniform1f(this.uZoom, fx.zoom);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
  }

  private drawFullscreen(program: WebGLProgram, tex: WebGLTexture, texLoc: WebGLUniformLocation | null, uniforms: () => void) {
    const gl = this.gl;
    gl.useProgram(program);
    gl.bindVertexArray(this.quad.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(texLoc, 0);
    uniforms();
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  destroy() {
    const gl = this.gl;
    destroyTarget(gl, this.scene);
    destroyTarget(gl, this.bright);
    destroyTarget(gl, this.blurA);
    destroyTarget(gl, this.blurB);
    gl.deleteProgram(this.brightProg);
    gl.deleteProgram(this.blurProg);
    gl.deleteProgram(this.compositeProg);
    gl.deleteBuffer(this.quad.buffer);
    gl.deleteVertexArray(this.quad.vao);
  }
}
