import { createProgram, fullscreenQuad, FULLSCREEN_VS } from '../gl';
import { EXPLOSION_COLS, EXPLOSION_ROWS } from './explosions';
import { SMOKE_COLS, SMOKE_ROWS } from './smoke';

const ATLAS_COMMON = `
float hash(vec2 p, float seed) {
  vec3 p3 = fract(vec3(p.xyx + seed * 0.13) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
// Gradient noise: a unit vector per lattice corner, so smoke and fire do not
// inherit the flat, square-ish cells of value noise.
vec2 grad2(vec2 i, float seed) {
  float a = hash(i, seed) * 6.28318530718;
  return vec2(cos(a), sin(a));
}
float noise(vec2 p, float seed) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = dot(grad2(i, seed), f);
  float b = dot(grad2(i + vec2(1.0, 0.0), seed), f - vec2(1.0, 0.0));
  float c = dot(grad2(i + vec2(0.0, 1.0), seed), f - vec2(0.0, 1.0));
  float d = dot(grad2(i + vec2(1.0, 1.0), seed), f - vec2(1.0, 1.0));
  return 0.5 + 0.5 * mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p, float seed, int octaves) {
  float sum = 0.0, amp = 0.5, freq = 1.0, norm = 0.0;
  for (int i = 0; i < 6; i++) {
    if (i >= octaves) break;
    sum += noise(p * freq, seed + float(i) * 19.3) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.07;
  }
  return sum / max(norm, 0.0001);
}`;

const FIRE_ATLAS_FS = `#version 300 es
precision highp float;
in vec2 vUV;
uniform vec2 uGrid;
uniform float uRetro;
out vec4 outColor;
${ATLAS_COMMON}
void main() {
  vec2 flipped = vec2(vUV.x, 1.0 - vUV.y);
  vec2 gridPos = flipped * uGrid;
  vec2 cell = floor(gridPos);
  vec2 local = fract(gridPos);
  if (uRetro > 0.5) {
    local = (floor(local * 28.0) + 0.5) / 28.0;
  }
  float f = cell.y * uGrid.x + cell.x;
  float total = max(1.0, uGrid.x * uGrid.y - 1.0);
  float e = f / total;
  float seed = 17.3 + f * 31.7;
  vec2 uv = local * 2.0 - 1.0;
  float d = length(uv);
  float radius = 0.14 + 0.86 * pow(e, 0.55);
  if (d > radius + 0.14) {
    outColor = vec4(0.0);
    return;
  }
  float fade = pow(1.0 - e, 0.82);
  float heat = pow(1.0 - e, 0.6);
  float q = fbm(uv * 4.2 + vec2(2.4, 7.1), seed, 3);
  float warp = (q - 0.5) * 0.72;
  float turb = fbm(uv * 6.8 + warp, seed + 41.0, 5);
  float dissolve = fbm(uv * 11.5 + warp * 2.2, seed + 71.0, 4);
  float radial = max(0.0, 1.0 - d / max(0.05, radius));
  float temp = clamp(radial * (0.35 + turb * 1.25) * (0.7 + heat * 0.6), 0.0, 1.0);
  if (temp < 0.02 || dissolve < 0.22 + e * 0.24) {
    outColor = vec4(0.0);
    return;
  }
  float core = exp(-d * d * 26.0) * (0.20 + heat * 0.45);
  float r = clamp(0.94 + core, 0.0, 1.0);
  float g = clamp(0.22 + temp * 0.64 + core * 0.55, 0.0, 1.0);
  float b = clamp(0.02 + temp * 0.16 + core * 0.35, 0.0, 1.0);
  float alpha = clamp(pow(temp, 0.55) * fade * (1.0 - pow(d / (radius + 0.15), 2.0)) * (0.45 + 0.75 * dissolve), 0.0, 1.0);
  if (uRetro > 0.5) {
    if (alpha < 0.27) { outColor = vec4(0.0); return; }
    float lum = r * 0.45 + g * 0.4 + b * 0.15;
    vec3 col = lum > 0.86 ? vec3(1.0)
      : lum > 0.62 ? vec3(1.0, 0.855, 0.36)
      : lum > 0.34 ? vec3(1.0, 0.50, 0.157)
      : vec3(0.682, 0.157, 0.094);
    outColor = vec4(col, 1.0);
    return;
  }
  outColor = vec4(r, g, b, alpha);
}`;

const SMOKE_ATLAS_FS = `#version 300 es
precision highp float;
in vec2 vUV;
uniform vec2 uGrid;
out vec4 outColor;
${ATLAS_COMMON}
void main() {
  vec2 flipped = vec2(vUV.x, 1.0 - vUV.y);
  vec2 gridPos = flipped * uGrid;
  vec2 cell = floor(gridPos);
  vec2 local = fract(gridPos);
  float f = cell.y * uGrid.x + cell.x;
  float total = max(1.0, uGrid.x * uGrid.y - 1.0);
  float e = f / total;
  float seed = 53.1 + f * 23.9;
  vec2 uv = local * 2.0 - 1.0;
  float d = length(uv);
  float radius = 0.32 + 0.60 * pow(e, 0.4);
  if (d > radius + 0.18) {
    outColor = vec4(0.0);
    return;
  }
  float fade = pow(1.0 - e, 0.7);
  float warp = (fbm(uv * 2.6, seed, 3) - 0.5) * 0.55;
  float detail = fbm(uv * 6.5 + warp, seed + 41.0, 4);
  float density = max(0.0, 1.0 - d / max(0.05, radius)) * (0.45 + 0.75 * detail);
  if (density < 0.06) {
    outColor = vec4(0.0);
    return;
  }
  float coreFace = max(0.0, 1.0 - d * 0.8) * (0.5 + 0.5 * detail);
  vec3 col = vec3(
    (26.0 + coreFace * 108.0) / 255.0,
    (22.0 + coreFace * 66.0) / 255.0,
    (20.0 + coreFace * 40.0) / 255.0
  );
  float alpha = clamp(min(1.0, density * 1.4) * fade, 0.0, 1.0);
  outColor = vec4(col, alpha);
}`;

export interface GpuAtlases {
  fire: WebGLTexture;
  fireRetro: WebGLTexture;
  smoke: WebGLTexture;
}

/** Bake high-res explosion and smoke flipbooks in a single GPU pass without blocking the main thread. */
export function bakeGpuAtlases(gl: WebGL2RenderingContext, cell: number): GpuAtlases {
  const quad = fullscreenQuad(gl);
  const fireProg = createProgram(gl, FULLSCREEN_VS, FIRE_ATLAS_FS);
  const smokeProg = createProgram(gl, FULLSCREEN_VS, SMOKE_ATLAS_FS);
  const fbo = gl.createFramebuffer()!;

  const renderAtlas = (prog: WebGLProgram, cols: number, rows: number, nearest: boolean, retro = 0): WebGLTexture => {
    const w = cell * cols;
    const h = cell * rows;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (nearest) {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    } else {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    gl.useProgram(prog);
    gl.bindVertexArray(quad.vao);
    gl.uniform2f(gl.getUniformLocation(prog, 'uGrid'), cols, rows);
    const uRetro = gl.getUniformLocation(prog, 'uRetro');
    if (uRetro) gl.uniform1f(uRetro, retro);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (!nearest) {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    return tex;
  };

  const fire = renderAtlas(fireProg, EXPLOSION_COLS, EXPLOSION_ROWS, false, 0);
  const fireRetro = renderAtlas(fireProg, EXPLOSION_COLS, EXPLOSION_ROWS, true, 1);
  const smoke = renderAtlas(smokeProg, SMOKE_COLS, SMOKE_ROWS, false, 0);

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindVertexArray(null);
  gl.enable(gl.BLEND);
  gl.deleteFramebuffer(fbo);
  gl.deleteBuffer(quad.buffer);
  gl.deleteVertexArray(quad.vao);
  gl.deleteProgram(fireProg);
  gl.deleteProgram(smokeProg);

  return { fire, fireRetro, smoke };
}
