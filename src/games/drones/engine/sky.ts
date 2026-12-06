import { createProgram, createTarget, destroyTarget, fullscreenQuad, FULLSCREEN_VS, type RenderTarget } from './gl';
import { CONSTELLATIONS, localSidereal, projectSkyStereographic, REAL_STARS } from './bake/nebula';
import type { QualitySettings } from './quality';
import type { BlastView, GroundHitView, SkyEventKind, SpawnPulseView } from './types';
import { blastMs } from './fx';
import { HUD_KERB } from './layout';

// A ground impact lights and rocks the skyline for this long. Light is the
// brief thing; the buildings settle for a moment after it.
// The sky is baked once per run at full strength: the dust, the cores and the
// filaments are all written at their richest, because the sky is the thing and
// a player who stops at wave 4 must still have seen it at its best.
const MAX_SKY_WAVE = 21;
const GROUND_LIGHT_MS = 620;
const GROUND_SHAKE_MS = 760;

const NOISE_GLSL = `
float hash21(vec2 p, float seed) {
  // The seed is folded in at small magnitude. Adding a six-digit seed straight
  // inside the fract (p + seed * 0.17) burned four digits of float32 precision,
  // so neighbouring lattice corners hashed to the same value and the noise went
  // flat per cell: blocky sky, hard creases in the dust lanes.
  p += vec2(seed * 0.317, seed * 0.719);
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
// Gradient noise, not value noise. Each lattice corner gets a unit vector and
// the value is the dot product with the offset to the sample, so the field has
// no axis-aligned flat regions. Value noise is smooth per cell in every
// direction, which is what the eye read as a grid of soft squares in the dust.
vec2 grad2(vec2 i, float seed) {
  float a = hash21(i, seed) * 6.28318530718;
  return vec2(cos(a), sin(a));
}
float gnoise(vec2 p, float seed) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = dot(grad2(i, seed), f);
  float b = dot(grad2(i + vec2(1.0, 0.0), seed), f - vec2(1.0, 0.0));
  float c = dot(grad2(i + vec2(0.0, 1.0), seed), f - vec2(0.0, 1.0));
  float d = dot(grad2(i + vec2(1.0, 1.0), seed), f - vec2(1.0, 1.0));
  return 0.5 + 0.5 * mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p, float seed, int octaves) {
  float sum = 0.0, amp = 0.5, freq = 1.0, norm = 0.0;
  // Each octave samples a rotated, shifted lattice. Without it every octave
  // lines up with the axes and the sum reads as a mosaic of soft squares -
  // which is what the late waves were showing.
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 6; i++) {
    if (i >= octaves) break;
    sum += gnoise(p * freq, seed + float(i) * 23.7) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
    p = rot * p + vec2(3.7, 1.9);
  }
  return sum / max(norm, 0.0001);
}
/*
 * A handful of saturated stars buried in the dust lane. One hash per cell, so
 * they cost almost nothing and they land in whatever band the caller is
 * drawing — the normal sky or the blackout one — without a second coordinate
 * system. rgb is the colour, a is the coverage.
 */
vec4 bandGems(vec2 bp, float seed) {
  vec2 q = bp * 72.0;
  vec2 cell = floor(q);
  vec2 f = fract(q) - 0.5;
  float h = hash21(cell, seed);
  if (h < 0.9952) return vec4(0.0);
  float pick = hash21(cell + 19.0, seed + 7.0);
  vec3 hue = pick < 0.2 ? vec3(0.52, 0.96, 1.0)
           : pick < 0.4 ? vec3(1.0, 0.60, 0.92)
           : pick < 0.6 ? vec3(1.0, 0.78, 0.40)
           : pick < 0.8 ? vec3(0.58, 1.0, 0.72)
           : vec3(1.0, 0.56, 0.46);
  float d = length(f * vec2(1.0, 1.5));
  float core = exp(-d * d * 9.0);
  float hot = exp(-d * d * 90.0);
  return vec4(mix(hue, vec3(1.0), 0.10) * core + vec3(1.0) * hot * 0.5, clamp(core * 1.2, 0.0, 1.0));
}`;

const NEBULA_BAKE_FS = `#version 300 es
precision highp float;
in vec2 vUV;
uniform float uAspect;
uniform float uSeed;
uniform float uWave;
uniform float uTilt;
// The band's palette, one set per sky: rim, body, core, and the two cosmic
// cloud hues. Picking these in JS keeps the four references (indigo, rust,
// violet, red) in one place instead of branching inside the shader.
uniform vec3 uEdge;
uniform vec3 uMid;
uniform vec3 uCore;
uniform vec3 uCloudA;
uniform vec3 uCloudB;
// x = band rotation, y = vertical offset, z = half-thickness. A new one per
// wave, so the sky is not the same picture wearing a different seed.
uniform vec3 uBand;
uniform float uArrange;
out vec4 outColor;
${NOISE_GLSL}

void main() {
  vec2 uv = vec2(vUV.x, 1.0 - vUV.y);
  vec2 p = vec2((uv.x - 0.5) * uAspect, uv.y - 0.5);

  // Near-black sky slightly brighter near the upper dome.
  vec3 col = mix(vec3(3.0, 6.0, 14.0), vec3(8.0, 14.0, 30.0), uv.y) / 255.0;

  {
    float t = clamp((uWave - 1.0) / 20.0, 0.0, 1.0);
    // Four arrangements, not four colours: the band's thickness and where its
    // bright core sits change with uArrange. The angle is always a diagonal:
    // the near-vertical variants put the band against one edge, which read as
    // the sky sliding off to the left instead of crossing the frame.
    float tilt = uBand.x;
    float offset = 0.0;
    float halfW = max(0.02, uBand.z);
    vec2 corePos = vec2(-0.02, 0.02);
    float coreR = 0.10;
    if (uArrange < 0.5) {
      tilt = 0.62; halfW *= 0.55; coreR = 0.07;
    } else if (uArrange < 1.5) {
      tilt = -0.58; halfW *= 0.85;
      corePos = vec2(0.16, 0.10); coreR = 0.08;
    } else if (uArrange < 2.5) {
      tilt = 0.78; halfW *= 1.60;
      corePos = vec2(-0.03, -0.05); coreR = 0.13;
    } else {
      tilt = -0.72; offset = 0.06; halfW *= 0.62;
      corePos = vec2(0.02, 0.18); coreR = 0.09;
    }
    float c = cos(tilt), s = sin(tilt);
    // Low-frequency warp: without it the band's edges are two straight lines,
    // and at this brightness they read as a scratch across the sky.
    float warp = (fbm(p * 1.7 + 4.7, uSeed + 5.0, 3) - 0.5) * 0.26;
    vec2 bp = vec2(p.x * c - p.y * s, p.x * s + p.y * c + offset + warp);

    // The band's spine and the wide halo around it.
    float spine = exp(-(bp.y * bp.y) / (2.0 * halfW * halfW));
    float haloW = halfW * 4.0;
    float halo = exp(-(bp.y * bp.y) / (2.0 * haloW * haloW));
    // A compact core, offset per arrangement: the bright knot in the refs is
    // what gives a band a subject instead of a stripe.
    float coreBlob = exp(-dot(p - corePos, p - corePos) / (coreR * coreR));

    // Clouds at three scales. The body of the nebula comes from the big one;
    // the small ones only break its edges.
    float dust = fbm(bp * 3.0 + 2.1, uSeed + 11.0, 5);
    float knot = fbm(bp * 4.2 + 6.3, uSeed + 151.0, 4);

    // Rifts are their own field, not a mask on the band: a dark lane has to be
    // able to cut the whole thing to black, or the sky stays a smudge.
    float riftN = fbm(bp * 2.2 + vec2(7.0, 1.3), uSeed + 53.0, 4);
    float rift = smoothstep(0.50, 0.66, riftN);

    float dens = spine * smoothstep(0.32, 0.86, dust) * (1.0 - 0.96 * rift);
    dens += halo * smoothstep(0.55, 0.92, dust) * 0.25 * (1.0 - rift);

    // Filaments: thin bright threads along the rifts, where the gas is sheared.
    float thread = 1.0 - abs(fbm(bp * 7.5 + 2.7, uSeed + 61.0, 3) * 2.0 - 1.0);
    dens += pow(max(0.0, thread), 8.0) * spine * 0.55;

    // Small hot knots, the bright cores a photo is built around.
    float hot = pow(smoothstep(0.58, 0.95, knot), 4.0) * spine;

    // Colour by density, not by position: thin gas is cold and dark, thick gas
    // is warm. That ramp is what gives the references their depth; a single
    // tint over the whole band cannot.
    // Hue is chosen, not averaged: red and cyan mixed linearly give grey,
    // which is why the first pass read mauve. A threshold keeps each region
    // its own colour with a narrow seam where they meet, the way the
    // reference photo does it.
    float hueSel = smoothstep(0.42, 0.58, fbm(bp * 1.6 + 9.3, uSeed + 97.0, 3));
    vec3 body = mix(uCloudA, uCloudB, hueSel);
    vec3 sky = mix(uEdge * 0.35, uMid, smoothstep(0.0, 0.35, dens));
    sky = mix(sky, body, smoothstep(0.20, 0.70, dens));
    sky = mix(sky, uCore, smoothstep(0.60, 1.0, dens));
    col += sky * dens * (0.16 + t * 0.62);
    col += uCore * hot * (0.10 + t * 0.34);
    // The knot is part of the band, not a body in front of it: masked to the
    // gas and coloured by the clouds. As a free Gaussian of uCore it read as a
    // sun parked in the middle of the frame, and the game already has a moon.
    float coreIn = smoothstep(0.04, 0.40, max(dens, halo * 0.60));
    col += body * coreBlob * coreIn * (0.55 + t * 0.60) * 0.55;

    vec4 gems = bandGems(bp, uSeed + 3.0);
    col = mix(col, clamp(gems.rgb, 0.0, 1.0), gems.a * smoothstep(0.15, 0.85, spine) * (1.0 - rift * 0.9));
  }

  // The deep field: the sky behind the band is packed with galaxies, not empty
  // black. A fixed jittered grid keeps the count and the cost knowable; each is
  // a tilted ellipse with a hot core, tinted from the run's own palette so the
  // field belongs to this sky. One bake, so sixty-four of them cost a frame
  // once instead of every frame.
  {
    for (int gy = 0; gy < 8; gy++) {
      for (int gx = 0; gx < 8; gx++) {
        vec2 id = vec2(float(gx) + 0.5, float(gy) + 0.5);
        float h1 = hash21(id, uSeed + 301.0);
        float h2 = hash21(id, uSeed + 617.0);
        float h3 = hash21(id, uSeed + 911.0);
        vec2 gp = ((id + vec2(h1, h2) - 0.5) / 8.0 - 0.5) * vec2(uAspect, 1.0);
        vec2 d = p - gp;
        float ang = h1 * 6.2831;
        float ca = cos(ang), sa = sin(ang);
        vec2 e = vec2(d.x * ca - d.y * sa, (d.x * sa + d.y * ca) / (0.40 + 0.55 * h2));
        float size = 0.007 + 0.016 * h3;
        float r = length(e);
        if (r < size * 3.4) {
          // A faint disc plus a hotter core: the two things that make a smudge
          // read as a galaxy instead of a star.
          float g = exp(-r * r / (size * size * 0.60))
            + exp(-r * r / (size * size * 0.055)) * 0.65;
          vec3 tint = mix(uCloudA, uCloudB, h2 * 0.85 + h1 * 0.15);
          tint = mix(tint, uCore, pow(h3, 4.0) * 0.5) * 1.18;
          float edge = 1.0 - 0.45 * smoothstep(0.18, 0.5, length(p));
          col += tint * g * (0.09 + 0.19 * h3) * edge;
        }
      }
    }
  }

  // 8-bit dither. The dust band is a very dark, very smooth gradient, and once
  // it is quantised into a texture it grows contour lines that read as a huge
  // rectangle across the sky on a normal monitor. Half a code value of noise
  // removes them without touching the picture.
  col += (hash21(gl_FragCoord.xy, 17.0) - 0.5) * (1.4 / 255.0);
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

const SKY_PORTAL_FS = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uNormalSky;
uniform float uAspect;
uniform float uTime;
uniform float uSkyTurn;
uniform float uBlackoutFade;
// Dims the whole sky when a card is open: the spotlight's hole would otherwise
// show full-brightness dust and read as a white sun.
uniform float uDim;
uniform float uPortalFade;
uniform vec2 uPortalUV;      // screen-space (0..1, y=0 top)
uniform float uPortalRadius; // normalized to height
uniform int uPortalOctaves;
uniform float uPortalLensing;
uniform int uPortalVariant;
uniform vec3 uPortalHot;
uniform vec3 uPortalMid;
uniform vec3 uPortalWarm;
uniform vec4 uSpawnPulses[4]; // xy = uv, z = ageSec, w = active
out vec4 outColor;
${NOISE_GLSL}

void main() {
  vec2 uvTop = vec2(vUV.x, 1.0 - vUV.y);
  vec2 skyUV = vUV;
  vec3 portalGlow = vec3(0.0);
  float horizonMask = 1.0;

  if (uPortalFade > 0.001) {
    vec2 d = (uvTop - uPortalUV) * vec2(uAspect, 1.0);
    float r = length(d);
    float R = uPortalRadius;

    // The lens is applied in the display pass, over the whole picture, so the
    // moon and the threats bend with the sky instead of only the sky bending.
    // Keep the sample here identity: the post pass owns the map.

    float tilt = uPortalVariant == 1 ? -0.04 : uPortalVariant == 2 ? 0.38 : -0.14;
    float c = cos(tilt), s = sin(tilt);
    vec2 rp = vec2(d.x * c - d.y * s, d.x * s + d.y * c);
    float squash = uPortalVariant == 1 ? 0.09 : uPortalVariant == 2 ? 0.25 : 0.17;
    vec2 dp = vec2(rp.x, rp.y / squash);
    float rDisk = length(dp);
    float theta = atan(dp.y, dp.x);

    // Subtle breathing halo.
    portalGlow += uPortalMid * exp(-r / max(R * 2.3, 0.001)) * 0.22;

    if (r < R * 4.5) {
      if (uPortalOctaves > 0) {
        float spiral = theta + 3.2 / max(rDisk / R, 0.55) - uTime * 1.45;
        float ringEnv = exp(-pow((rDisk - R * 1.95) / (R * 1.15), 2.0));
        float filaments = fbm(vec2(spiral * 2.2, (rDisk / R) * 3.8 - uTime * 0.55), 31.0, uPortalOctaves);
        float fine = fbm(vec2(spiral * 5.0, (rDisk / R) * 7.5 + uTime * 0.8), 77.0, max(2, uPortalOctaves - 1));
        float plasma = ringEnv * (0.35 + 0.95 * filaments * fine * 1.65);

        // Relativistic Doppler beaming: approaching limb brighter cyan/white, receding warmer.
        float doppler = 0.72 + 0.58 * cos(theta - 0.35);
        vec3 diskCol = mix(uPortalWarm, uPortalHot, clamp(0.35 + 0.65 * cos(theta - 0.35), 0.0, 1.0));
        diskCol = mix(diskCol, vec3(1.0), smoothstep(0.65, 1.15, plasma * doppler));
        portalGlow += diskCol * plasma * doppler * 1.15;

        // Gravitationally bent upper & lower photon arcs behind the shadow.
        float arcR = abs(r - R * 1.08);
        float arcMask = exp(-pow(arcR / (R * 0.14), 2.0)) * smoothstep(0.0, 0.55, abs(d.y) / max(r, 0.0001));
        float arcNoise = 0.7 + 0.45 * fbm(vec2(atan(d.y, d.x) * 4.0 + uTime * 0.9, r * 24.0), 19.0, 3);
        portalGlow += mix(uPortalMid, vec3(0.95, 0.99, 1.0), 0.6) * arcMask * arcNoise * 0.85;

        if (uPortalVariant == 1) {
          float jetWidth = R * (0.16 + 0.7 * (abs(rp.y) / max(R * 4.0, 0.001)));
          float jet = exp(-pow(rp.x / max(jetWidth, 0.001), 2.0)) * exp(-abs(rp.y) / (R * 2.8));
          portalGlow += uPortalHot * jet * 0.55;
        }
      } else {
        float ring = exp(-pow((rDisk - R * 1.75) / (R * 0.45), 2.0));
        portalGlow += uPortalHot * ring * 0.75;
      }
    }

    // Photon ring highlight right on the event-horizon rim.
    float photon = exp(-pow((r - R * 1.02) / (R * 0.055), 2.0));
    portalGlow += mix(uPortalHot, vec3(1.0), 0.7) * photon * 0.95;

    // Spawn flares synced to exact drone warp-out points.
    for (int i = 0; i < 4; i++) {
      vec4 sp = uSpawnPulses[i];
      if (sp.w <= 0.5) continue;
      vec2 sd = (uvTop - sp.xy) * vec2(uAspect, 1.0);
      float sdist = length(sd);
      float life = clamp(1.0 - sp.z / 0.48, 0.0, 1.0);
      float pulseR = R * (0.18 + sp.z * 2.6);
      float ring = exp(-pow((sdist - pulseR) / (R * 0.14), 2.0)) * life;
      float core = exp(-pow(sdist / (R * 0.35), 2.0)) * life * life;
      portalGlow += mix(uPortalHot, vec3(1.0), 0.65) * (ring * 1.15 + core * 1.55);
    }

    // Pure black event horizon with soft anti-aliased edge, sitting behind foreground disk limb.
    float frontDisk = step(0.0, rp.y) * smoothstep(R * 1.85, R * 0.95, rDisk) * 0.45;
    float shadow = smoothstep(R * 0.94, R * 1.06, r);
    float collar = mix(0.38, 1.0, smoothstep(R * 0.96, R * 1.58, r));
    horizonMask = mix(1.0, shadow * collar, uPortalFade * (1.0 - frontDisk));
    portalGlow *= uPortalFade;
  }

  // Dust drifts. A nebula is not pinned to the sky the way a star is: this is
  // the only motion on a quiet screen, and it costs two sins. Stars and
  // constellation lines are the real sky and stay put, so the dust slides under
  // them by a hair rather than the whole sky sliding together.
  //
  // It also turns: a degree a minute, invisible frame to frame and unmistakable
  // over a run, which is what an arm of a galaxy does. The 1.04 zoom keeps the
  // rotated corners inside the baked frame instead of smearing the edge.
  float skyAng = uSkyTurn * 0.0012;
  float skyC = cos(skyAng), skyS = sin(skyAng);
  vec2 skySpin = (skyUV - 0.5) / 1.04;
  skySpin = vec2(skySpin.x * skyC - skySpin.y * skyS, skySpin.x * skyS + skySpin.y * skyC) + 0.5;
  vec2 nebDrift = vec2(sin(uTime * 0.16 + 1.7) * 0.018, cos(uTime * 0.11) * 0.012);
  // Fine shimmer: the dust moves a fraction of a pixel at a slow frequency, the
  // way a long exposure breathes. Bigger than this and it reads as a wobble.
  vec2 shimmer = vec2(
    sin(uTime * 0.63 + skyUV.y * 34.0) * 0.0007,
    cos(uTime * 0.57 + skyUV.x * 31.0) * 0.0006
  );
  vec3 normalCol = texture(uNormalSky, clamp(skySpin + nebDrift + shimmer, 0.0, 1.0)).rgb;
  vec3 finalSky = normalCol;

  if (uBlackoutFade > 0.001) {
    // One bake, two exposures. The bake holds the nebula at its richest; the
    // blackout is that same picture lifted, not a second picture. The base
    // gradient is rebuilt here so only the gas is boosted - multiplying the
    // whole texture would turn the empty sky grey. 4.03x was a purple wash that
    // swallowed the sky; the night lift is a lift, not a floodlight.
    vec3 base = mix(vec3(3.0, 6.0, 14.0), vec3(8.0, 14.0, 30.0), 1.0 - skySpin.y) / 255.0;
    vec3 lifted = base * 1.30 + (normalCol - base) * 1.80;
    finalSky = mix(normalCol, lifted, uBlackoutFade);
  }

  outColor = vec4((finalSky * horizonMask + portalGlow) * uDim, 1.0);
}`;

const STARS_VS = `#version 300 es
layout(location = 0) in vec2 aPos;     // normalized screen (0..1, y=0 top)
layout(location = 1) in float aSize;   // logical px
layout(location = 2) in float aBright; // 0..1
layout(location = 3) in float aPhase;
layout(location = 4) in vec3 aColor;
uniform float uDpr;
uniform float uAspect;
uniform float uTime;
uniform float uPortalFade;
uniform vec2 uPortalUV;
uniform float uPortalRadius;
uniform float uPortalLensing;
uniform float uBlackoutFade;
uniform float uHdrGain;
out vec3 vColor;
out float vAlpha;
out float vSpike;

void main() {
  vec2 uv = aPos;
  float alphaMul = 1.0;

  if (uPortalFade > 0.001) {
    vec2 d = (uv - uPortalUV) * vec2(uAspect, 1.0);
    float r = length(d);
    float R = uPortalRadius;
    if (r < R * 1.03) {
      alphaMul *= mix(1.0, smoothstep(R * 0.92, R * 1.06, r), uPortalFade);
    }
  }

  float seed = fract(aPhase * 7.137);
  // Twinkle is most of the sky again: a third of the stars barely moved, which
  // read as a static sky. The largest stars still hold steady, because a big
  // star pulsing is the one that looks wrong.
  float depth = (0.16 + 0.55 * smoothstep(0.35, 0.96, seed))
    * (1.0 - 0.6 * smoothstep(2.2, 3.4, aSize));
  float speed = 0.8 + fract(aPhase * 3.713) * 3.4;
  float shimmer = sin(uTime * speed + aPhase * 6.2831)
    + 0.35 * sin(uTime * speed * 2.31 + aPhase * 19.7);
  float twinkle = 1.0 - depth * (0.5 + 0.5 * shimmer);
  float eventBoost = 1.0 + uBlackoutFade * 0.35;
  vColor = aColor * (1.0 + (uHdrGain - 1.0) * smoothstep(2.0, 3.6, aSize));
  vAlpha = clamp(aBright * twinkle * alphaMul * eventBoost, 0.0, 1.0);
  vSpike = aSize >= 2.3 ? 1.0 : 0.0;

  vec2 clip = vec2(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
  gl_Position = vec4(clip, 0.0, 1.0);
  gl_PointSize = max(1.0, aSize * uDpr * (vSpike > 0.5 ? 2.8 : 1.55));
}`;

const STARS_FS = `#version 300 es
precision highp float;
in vec3 vColor;
in float vAlpha;
in float vSpike;
out vec4 outColor;

void main() {
  if (vAlpha <= 0.01) discard;
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 >= 1.0) discard;
  float edge = pow(1.0 - r2, 2.0);
  float core = exp(-r2 * (vSpike > 0.5 ? 18.0 : 7.5));
  float halo = exp(-r2 * 5.2) * 0.24;
  float spike = 0.0;
  if (vSpike > 0.5) {
    float sx = exp(-abs(p.y) * 18.0) * exp(-abs(p.x) * 4.8);
    float sy = exp(-abs(p.x) * 18.0) * exp(-abs(p.y) * 4.8);
    spike = (sx + sy) * 0.62;
  }
  float lum = (core + halo + spike) * edge;
  if (lum < 0.008) discard;
  outColor = vec4(vColor * lum, vAlpha * min(1.0, lum));
}`;

const CONST_VS = `#version 300 es
layout(location = 0) in vec2 aPos;
uniform float uAspect;
uniform float uPortalFade;
uniform vec2 uPortalUV;
uniform float uPortalRadius;
uniform float uPortalLensing;
uniform vec2 uNudge;
void main() {
  vec2 uv = aPos + uNudge;
  // The lens is applied once, in the display pass, over the whole picture.
  gl_Position = vec4(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, 0.0, 1.0);
}`;

const CONST_FS = `#version 300 es
precision mediump float;
uniform float uAlpha;
out vec4 outColor;
void main() {
  outColor = vec4(0.66, 0.80, 1.0, uAlpha);
}`;

const SKYLINE_VS = `#version 300 es
layout(location = 0) in vec2 aPos;   // px
layout(location = 1) in vec4 aColor; // rgb + rim-weight in a
uniform vec2 uRes;
uniform float uTime;       // seconds
uniform vec4 uShake[4];    // xy = px, z = amplitude, w = seed
out vec4 vColor;
out vec2 vPos;
void main() {
  vec2 p = aPos;
  // A ground impact rocks the blocks around it. The falloff is broad enough
  // that a building moves roughly as a body; at 4-8 px the shear between its
  // own corners is invisible.
  for (int i = 0; i < 4; i++) {
    vec4 s = uShake[i];
    if (s.z <= 0.001) continue;
    float d = abs(aPos.x - s.x);
    float fall = exp(-d / 105.0);
    float w = sin(uTime * (52.0 + s.w * 26.0) + s.w * 6.2831) * fall * s.z;
    p.x += w;
    p.y += w * 0.42;
  }
  vec2 clip = p / uRes * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  vColor = aColor;
  vPos = aPos;
}`;

const SKYLINE_FS = `#version 300 es
precision mediump float;
in vec4 vColor;
in vec2 vPos;
uniform vec4 uBlasts[4]; // xy = px, z = radius, w = intensity
out vec4 outColor;
void main() {
  vec3 col = vColor.rgb;
  float rim = vColor.a;
  if (rim > 0.01) {
    float light = 0.0;
    for (int i = 0; i < 4; i++) {
      vec4 b = uBlasts[i];
      if (b.w <= 0.001) continue;
      float d = length(vPos - b.xy);
      light += exp(-d / max(b.z * 2.8, 40.0)) * b.w;
    }
    col += vec3(1.0, 0.56, 0.20) * min(0.85, light) * rim;
  }
  outColor = vec4(col, 1.0);
}`;

export type PortalPalette = 'cyan' | 'amber' | 'violet';

const PORTAL_COLORS: Record<PortalPalette, { hot: [number, number, number]; mid: [number, number, number]; warm: [number, number, number] }> = {
  cyan: { hot: [0.56, 0.94, 1.0], mid: [0.13, 0.71, 0.90], warm: [1.0, 0.82, 0.40] },
  amber: { hot: [1.0, 0.82, 0.48], mid: [1.0, 0.60, 0.24], warm: [0.40, 0.91, 0.98] },
  violet: { hot: [0.79, 0.64, 1.0], mid: [0.55, 0.36, 0.96], warm: [0.40, 0.91, 0.98] },
};

const EVENT_FADE_MS = 420;

export class Sky {
  private quad: { vao: WebGLVertexArrayObject; buffer: WebGLBuffer };
  private bakeProg: WebGLProgram;
  private skyPortalProg: WebGLProgram;
  private starsProg: WebGLProgram;
  private constProg: WebGLProgram;
  private skylineProg: WebGLProgram;

  private normalTarget: RenderTarget | null = null;

  private normalW = 0;
  private normalH = 0;

  private starVao: WebGLVertexArrayObject;
  private starBuf: WebGLBuffer;
  private starCount = 0;
  private starKey = '';

  private constVao: WebGLVertexArrayObject;
  private constBuf: WebGLBuffer;
  private constVertexCount = 0;

  private skyBodyVao: WebGLVertexArrayObject;
  private skyBodyBuf: WebGLBuffer;
  private skyBodyVerts = 0;
  private skyWinVao: WebGLVertexArrayObject;
  private skyWinBuf: WebGLBuffer;
  private skyWinVerts = 0;
  private skylineKey = '';
  /** Landmarks in the skyline: their span and roof height, in CSS px. */
  private skylineMarks: { x: number; w: number; top: number; kind: number }[] = [];

  private event: SkyEventKind | null = null;
  private fade = 0;
  // Small on purpose: the bake shader folds these into float hash inputs, and
  // a six-digit seed there costs four digits of precision. ~1000 values is
  // plenty of variety once the wave and tilt also differ.
  private seed = Math.floor(Math.random() * 997);
  private eventSeed = Math.floor(Math.random() * 991);
  /** Which of the four palettes this run opens on. Re-rolled per run. */
  private styleSeed = Math.floor(Math.random() * 4);
  /** The portal's lens as last drawn, normalized to the canvas. The display
   *  pass needs it so the moon and the threats bend with the sky. */
  private lastLens: { x: number; y: number; r: number; fade: number } | null = null;
  private pulseVec = new Float32Array(16);
  private blastVec = new Float32Array(16);
  private shakeVec = new Float32Array(16);

  private uBake: { aspect: WebGLUniformLocation | null; seed: WebGLUniformLocation | null; wave: WebGLUniformLocation | null; tilt: WebGLUniformLocation | null; band: WebGLUniformLocation | null; arrange: WebGLUniformLocation | null; edge: WebGLUniformLocation | null; mid: WebGLUniformLocation | null; core: WebGLUniformLocation | null; cloudA: WebGLUniformLocation | null; cloudB: WebGLUniformLocation | null };
  private uSky: {
    normalSky: WebGLUniformLocation | null;
    aspect: WebGLUniformLocation | null; time: WebGLUniformLocation | null;
    turn: WebGLUniformLocation | null;
    dim: WebGLUniformLocation | null;
    blackoutFade: WebGLUniformLocation | null; portalFade: WebGLUniformLocation | null;
    portalUV: WebGLUniformLocation | null; portalRadius: WebGLUniformLocation | null;
    portalOctaves: WebGLUniformLocation | null; portalLensing: WebGLUniformLocation | null;
    portalVariant: WebGLUniformLocation | null; portalHot: WebGLUniformLocation | null;
    portalMid: WebGLUniformLocation | null; portalWarm: WebGLUniformLocation | null;
    spawnPulses: WebGLUniformLocation | null;
  };
  private uConst: {
    aspect: WebGLUniformLocation | null; portalFade: WebGLUniformLocation | null;
    portalUV: WebGLUniformLocation | null; portalRadius: WebGLUniformLocation | null;
    portalLensing: WebGLUniformLocation | null; alpha: WebGLUniformLocation | null;
    nudge: WebGLUniformLocation | null;
  };
  private uStars: {
    dpr: WebGLUniformLocation | null; aspect: WebGLUniformLocation | null;
    time: WebGLUniformLocation | null; portalFade: WebGLUniformLocation | null;
    portalUV: WebGLUniformLocation | null; portalRadius: WebGLUniformLocation | null;
    portalLensing: WebGLUniformLocation | null; blackoutFade: WebGLUniformLocation | null;
    hdrGain: WebGLUniformLocation | null;
  };
  private uSkyline: {
    res: WebGLUniformLocation | null;
    blasts: WebGLUniformLocation | null;
    time: WebGLUniformLocation | null;
    shake: WebGLUniformLocation | null;
  };

  constructor(
    private gl: WebGL2RenderingContext,
    private quality: QualitySettings,
  ) {
    this.quad = fullscreenQuad(gl);
    this.bakeProg = createProgram(gl, FULLSCREEN_VS, NEBULA_BAKE_FS);
    this.skyPortalProg = createProgram(gl, FULLSCREEN_VS, SKY_PORTAL_FS);
    this.starsProg = createProgram(gl, STARS_VS, STARS_FS);
    this.constProg = createProgram(gl, CONST_VS, CONST_FS);
    this.skylineProg = createProgram(gl, SKYLINE_VS, SKYLINE_FS);

    this.uBake = {
      aspect: gl.getUniformLocation(this.bakeProg, 'uAspect'),
      seed: gl.getUniformLocation(this.bakeProg, 'uSeed'),
      wave: gl.getUniformLocation(this.bakeProg, 'uWave'),
      tilt: gl.getUniformLocation(this.bakeProg, 'uTilt'),
      band: gl.getUniformLocation(this.bakeProg, 'uBand'),
      arrange: gl.getUniformLocation(this.bakeProg, 'uArrange'),
      edge: gl.getUniformLocation(this.bakeProg, 'uEdge'),
      mid: gl.getUniformLocation(this.bakeProg, 'uMid'),
      core: gl.getUniformLocation(this.bakeProg, 'uCore'),
      cloudA: gl.getUniformLocation(this.bakeProg, 'uCloudA'),
      cloudB: gl.getUniformLocation(this.bakeProg, 'uCloudB'),
    };
    this.uSky = {
      normalSky: gl.getUniformLocation(this.skyPortalProg, 'uNormalSky'),
      aspect: gl.getUniformLocation(this.skyPortalProg, 'uAspect'),
      time: gl.getUniformLocation(this.skyPortalProg, 'uTime'),
      turn: gl.getUniformLocation(this.skyPortalProg, 'uSkyTurn'),
      dim: gl.getUniformLocation(this.skyPortalProg, 'uDim'),
      blackoutFade: gl.getUniformLocation(this.skyPortalProg, 'uBlackoutFade'),
      portalFade: gl.getUniformLocation(this.skyPortalProg, 'uPortalFade'),
      portalUV: gl.getUniformLocation(this.skyPortalProg, 'uPortalUV'),
      portalRadius: gl.getUniformLocation(this.skyPortalProg, 'uPortalRadius'),
      portalOctaves: gl.getUniformLocation(this.skyPortalProg, 'uPortalOctaves'),
      portalLensing: gl.getUniformLocation(this.skyPortalProg, 'uPortalLensing'),
      portalVariant: gl.getUniformLocation(this.skyPortalProg, 'uPortalVariant'),
      portalHot: gl.getUniformLocation(this.skyPortalProg, 'uPortalHot'),
      portalMid: gl.getUniformLocation(this.skyPortalProg, 'uPortalMid'),
      portalWarm: gl.getUniformLocation(this.skyPortalProg, 'uPortalWarm'),
      spawnPulses: gl.getUniformLocation(this.skyPortalProg, 'uSpawnPulses[0]'),
    };
    this.uConst = {
      aspect: gl.getUniformLocation(this.constProg, 'uAspect'),
      portalFade: gl.getUniformLocation(this.constProg, 'uPortalFade'),
      portalUV: gl.getUniformLocation(this.constProg, 'uPortalUV'),
      portalRadius: gl.getUniformLocation(this.constProg, 'uPortalRadius'),
      portalLensing: gl.getUniformLocation(this.constProg, 'uPortalLensing'),
      alpha: gl.getUniformLocation(this.constProg, 'uAlpha'),
      nudge: gl.getUniformLocation(this.constProg, 'uNudge'),
    };
    this.uStars = {
      dpr: gl.getUniformLocation(this.starsProg, 'uDpr'),
      aspect: gl.getUniformLocation(this.starsProg, 'uAspect'),
      time: gl.getUniformLocation(this.starsProg, 'uTime'),
      portalFade: gl.getUniformLocation(this.starsProg, 'uPortalFade'),
      portalUV: gl.getUniformLocation(this.starsProg, 'uPortalUV'),
      portalRadius: gl.getUniformLocation(this.starsProg, 'uPortalRadius'),
      portalLensing: gl.getUniformLocation(this.starsProg, 'uPortalLensing'),
      blackoutFade: gl.getUniformLocation(this.starsProg, 'uBlackoutFade'),
      hdrGain: gl.getUniformLocation(this.starsProg, 'uHdrGain'),
    };
    this.uSkyline = {
      res: gl.getUniformLocation(this.skylineProg, 'uRes'),
      blasts: gl.getUniformLocation(this.skylineProg, 'uBlasts[0]'),
      time: gl.getUniformLocation(this.skylineProg, 'uTime'),
      shake: gl.getUniformLocation(this.skylineProg, 'uShake[0]'),
    };

    this.starVao = gl.createVertexArray()!;
    this.starBuf = gl.createBuffer()!;
    gl.bindVertexArray(this.starVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.starBuf);
    const sStride = 8 * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, sStride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, sStride, 8);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, sStride, 12);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, sStride, 16);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 3, gl.FLOAT, false, sStride, 20);

    this.constVao = gl.createVertexArray()!;
    this.constBuf = gl.createBuffer()!;
    gl.bindVertexArray(this.constVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.constBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    this.skyBodyVao = gl.createVertexArray()!;
    this.skyBodyBuf = gl.createBuffer()!;
    gl.bindVertexArray(this.skyBodyVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.skyBodyBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 24, 8);

    this.skyWinVao = gl.createVertexArray()!;
    this.skyWinBuf = gl.createBuffer()!;
    gl.bindVertexArray(this.skyWinVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.skyWinBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 24, 8);

    gl.bindVertexArray(null);
  }

  setQuality(q: QualitySettings) {
    this.quality = q;
    this.starKey = '';
  }

  private bakeDimensions(w: number, h: number) {
    const aspect = w > 1 && h > 1 ? w / h : 0.46;
    const maxDim = this.quality.skySize;
    if (aspect >= 1) {
      return { bw: maxDim, bh: Math.max(64, Math.round(maxDim / aspect)) };
    }
    return { bw: Math.max(64, Math.round(maxDim * aspect)), bh: maxDim };
  }

  /**
   * Which sky this wave wears. Four, one per reference: indigo with a peach
   * core, rust and teal dust, violet and magenta, then red and cyan for the
   * last stretch. Wave 1-5 keeps the quiet one; the loud skies are earned.
   */
  private paletteFor() {
    // Which of the four skies this run wears, chosen once when the run starts.
    // The old version stepped it every five waves, so a run wore three palettes
    // and a screenshot of wave 1 could not be compared to wave 11.
    const band = this.styleSeed;
    if (band === 3) {
      // Red field with a cyan body: the angriest sky, saved for the end.
      return {
        edge: [0.95, 0.34, 0.32], mid: [0.55, 0.20, 0.30], core: [1.0, 0.84, 0.58],
        cloudA: [0.86, 0.26, 0.30], cloudB: [0.18, 0.66, 0.78],
      };
    }
    if (band === 2) {
      // Violet and magenta, bright pearls.
      return {
        edge: [0.58, 0.42, 0.96], mid: [0.74, 0.34, 0.82], core: [1.0, 0.80, 0.94],
        cloudA: [0.52, 0.30, 0.78], cloudB: [0.88, 0.36, 0.70],
      };
    }
    if (band === 1) {
      // Rust and teal: the dust-lane photo, warm at the core.
      return {
        edge: [0.30, 0.52, 0.72], mid: [0.80, 0.46, 0.28], core: [1.0, 0.86, 0.62],
        cloudA: [0.62, 0.40, 0.22], cloudB: [0.26, 0.50, 0.58],
      };
    }
    // Indigo band, warm core: closest to the flag, and the last thing the eye
    // should be doing in the tutorial is reading colours.
    return {
      edge: [0.38, 0.60, 0.98], mid: [0.72, 0.52, 0.78], core: [1.0, 0.82, 0.64],
      cloudA: [0.18, 0.42, 0.82], cloudB: [0.58, 0.34, 0.74],
    };
  }

  /**
   * The Milky Way's geometry for one wave: rotation, vertical offset, half
   * thickness. Derived from the run seed and the wave number, so every run and
   * every wave turns the galaxy somewhere else — the sky is generated, not
   * reused art.
   */
  private bandFor() {    // A real 32-bit mix, not a multiply-and-truncate: the cheap version is a
    // Weyl sequence, which hands every run the same tilts in the same order.
    const mix = (x: number) => {
      let h = Math.imul(x ^ (x >>> 13), 1274126177) >>> 0;
      h = (h ^ (h >>> 16)) >>> 0;
      return h / 4294967296;
    };
    // The run, not the wave: the galaxy is one picture for the whole run and a
    // different one next run. Stepping it every five waves read as the sky
    // being swapped out mid-flight.
    const h = mix(this.seed * 374761393 | 0);
    const h2 = mix(this.seed * 2246822519 | 0);
    return {
      tilt: (h - 0.5) * 1.8,
      offset: (h2 - 0.5) * 0.34,
      width: 0.052 + h2 * 0.034,
    };
  }

  private bakeTexture(target: RenderTarget | null, bw: number, bh: number): RenderTarget {
    const gl = this.gl;
    if (!target || target.w !== bw || target.h !== bh) {
      destroyTarget(gl, target);
      target = createTarget(gl, bw, bh, false);
    }
    const band = this.bandFor();
    const pal = this.paletteFor();
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, bw, bh);
    gl.disable(gl.BLEND);
    gl.useProgram(this.bakeProg);
    gl.bindVertexArray(this.quad.vao);
    gl.uniform1f(this.uBake.aspect, bw / Math.max(1, bh));
    gl.uniform1f(this.uBake.seed, this.seed);
    gl.uniform1f(this.uBake.wave, MAX_SKY_WAVE);
    gl.uniform3f(this.uBake.band, band.tilt, band.offset, band.width);
    gl.uniform1f(this.uBake.arrange, this.styleSeed);
    gl.uniform3fv(this.uBake.edge, pal.edge);
    gl.uniform3fv(this.uBake.mid, pal.mid);
    gl.uniform3fv(this.uBake.core, pal.core);
    gl.uniform3fv(this.uBake.cloudA, pal.cloudA);
    gl.uniform3fv(this.uBake.cloudB, pal.cloudB);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    // Hand the viewport back at full size: the bake is an errand in the middle
    // of a frame, not a change of canvas.
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.enable(gl.BLEND);
    return target;
  }

  setEvent(kind: SkyEventKind | null) {
    this.event = kind;
  }

  /** The portal's lens for this frame, or null when no portal is open. */
  portalLens() { return this.lastLens; }

  reset() {
    this.event = null;
    this.fade = 0;
    // A new run gets a new sky. The seed used to be per engine, so every run in
    // a session opened on the same galaxy, and the palette was keyed to the
    // wave, so wave 1 looked identical run after run. Re-roll both and drop the
    // baked frame; the next update bakes the new one. There is only one texture
    // now, so a re-roll cannot leave a stale blackout behind.
    this.seed = Math.floor(Math.random() * 997);
    this.styleSeed = Math.floor(Math.random() * 4);
  }

  get activeEvent() { return this.event; }

  /** The skyline's landmarks: x/width/roof in CSS px, kind 0-5. */
  get landmarks() { return this.skylineMarks; }

  /**
   * The sky is one picture per run, so this bakes once and then does nothing
   * until the run ends or the canvas changes size. It used to re-bake every
   * wave and swap the palette every five, which read as the sky being replaced
   * mid-flight rather than the player climbing through it.
   */
  ensureNormal(w: number, h: number) {
    const { bw, bh } = this.bakeDimensions(w, h);
    if (this.normalTarget && bw === this.normalW && bh === this.normalH) return;
    this.normalTarget = this.bakeTexture(this.normalTarget, bw, bh);
    this.normalW = bw;
    this.normalH = bh;
  }
  private ensureStars(w: number, h: number, wave: number) {
    // The seed belongs in the key: without it the star field was baked once per
    // wave and then handed to every later run unchanged, so the galaxy changed
    // and the sky did not.
    const key = `${this.seed}|${wave}|${this.quality.tier}|${Math.round(w)}x${Math.round(h)}`;
    if (key === this.starKey) return;
    this.starKey = key;

    const t = Math.min(1, Math.max(0, (wave - 1) / 20));
    const densityScale = this.quality.tier === 'low' ? 0.55 : this.quality.tier === 'mid' ? 0.8 : 1.0;
    const baseCount = Math.round((150 + t * 140) * densityScale);
    const bandCount = Math.round(baseCount * 0.45);
    const lst = localSidereal(new Date());

    const realPts: { x: number; y: number; size: number; bright: number; phase: number; color: [number, number, number] }[] = [];
    for (const rs of REAL_STARS) {
      const p = projectSkyStereographic(rs.ra, rs.dec, lst, w, h);
      if (!p) continue;
      const magNorm = Math.max(0.55, Math.min(1, 1 - (rs.mag + 1.5) / 4));
      realPts.push({
        x: p.x / w,
        y: p.y / h,
        size: rs.mag < 1.1 ? 2.4 + (1 - magNorm) * 0.8 : 1.4 + magNorm * 0.7,
        bright: 0.72 + magNorm * 0.28,
        phase: (rs.ra * 13.7 + rs.dec) % 1,
        color: rs.warm ? [1.0, 0.84, 0.68] : [0.84, 0.92, 1.0],
      });
    }

    // Constellations. A figure is drawn whole or not at all: half a Big Dipper
    // is a bent scratch with a famous name, and that is worse than an empty
    // patch of sky. Each vertex also gets a star, because a constellation is
    // stars first and lines second.
    const segs: number[] = [];
    const dots: { x: number; y: number }[] = [];
    const maxLimb = Math.min(w, h) * 0.3;
    for (const figure of CONSTELLATIONS) {
      const projected = figure.lines.map(line =>
        line.map(([ra, dec]) => projectSkyStereographic(ra, dec, lst, w, h)));
      if (projected.some(line => line.some(p => !p))) continue;
      const pts = projected.flat() as { x: number; y: number }[];
      const inside = pts.every(p => p.x > w * 0.05 && p.x < w * 0.95 && p.y > h * 0.05 && p.y < h * 0.84);
      if (!inside) continue;
      // A figure too small to recognise is a scratch too.
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const p of pts) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      if (Math.hypot(maxX - minX, maxY - minY) < Math.min(w, h) * 0.14) continue;
      let tooLong = false;
      for (const line of projected as { x: number; y: number }[][]) {
        for (let i = 0; i < line.length - 1; i++) {
          if (Math.hypot(line[i + 1].x - line[i].x, line[i + 1].y - line[i].y) > maxLimb) { tooLong = true; break; }
        }
        if (tooLong) break;
      }
      if (tooLong) continue;
      for (const line of projected as { x: number; y: number }[][]) {
        for (let i = 0; i < line.length - 1; i++) {
          segs.push(line[i].x / w, line[i].y / h, line[i + 1].x / w, line[i + 1].y / h);
        }
      }
      for (const p of pts) {
        // Skip vertices that already have a named star within a couple of px.
        if (dots.some(d => Math.hypot(d.x - p.x, d.y - p.y) < 3)) continue;
        if (realPts.some(r => Math.hypot(r.x * w - p.x, r.y * h - p.y) < 3)) continue;
        dots.push(p);
      }
    }

    const total = baseCount + bandCount + realPts.length + dots.length;
    const verts = new Float32Array(total * 8);
    // No wave in this seed. It used to be mixed in, so every wave reshuffled the
    // whole random field: the sky flickered rather than filled in, which is the
    // cheapest thing a sky can do. The wave only changes how many stars there
    // are now, so a run adds stars to the same sky.
    let st = (this.seed * 2654435761) >>> 0;
    const rnd = () => {
      st = (st * 1664525 + 1013904223) >>> 0;
      return st / 4294967296;
    };

    let idx = 0;
    const writeStar = (u: number, v: number, size: number, bright: number, phase: number, col: [number, number, number]) => {
      const o = idx * 8;
      verts[o] = u;
      verts[o + 1] = v;
      verts[o + 2] = size;
      verts[o + 3] = bright;
      verts[o + 4] = phase;
      verts[o + 5] = col[0];
      verts[o + 6] = col[1];
      verts[o + 7] = col[2];
      idx++;
    };

    const pickColor = (): [number, number, number] => {
      const p = rnd();
      return p > 0.91 ? [1.0, 0.84, 0.67] : p > 0.68 ? [0.89, 0.94, 1.0] : [0.76, 0.87, 1.0];
    };

    for (let i = 0; i < baseCount; i++) {
      const b = rnd();
      const size = b > 0.975 ? 2.4 : b > 0.85 ? 1.5 : 0.95;
      writeStar(rnd(), Math.pow(rnd(), 1.15) * 0.86, size, 0.25 + b * 0.75, rnd(), pickColor());
    }

    // The dense star band follows the same tilt as the dust: if the nebula
    // turns per wave and the stars do not, the sky contradicts itself.
    const band = this.bandFor();
    const c = Math.cos(band.tilt), s = Math.sin(band.tilt);
    const starOffset = -band.offset / Math.max(0.25, Math.abs(c));
    const aspect = w / Math.max(1, h);
    for (let i = 0; i < bandCount; i++) {
      const across = (rnd() * 2 - 1) * band.width * 1.6;
      const along = (rnd() - 0.5) * aspect * 1.15;
      const wx = along * c + across * s;
      const wy = -along * s + across * c + starOffset;
      const u = wx / aspect + 0.5;
      const v = wy + 0.5;
      if (u >= 0 && u <= 1 && v >= 0 && v <= 0.86) {
        writeStar(u, v, 0.85 + rnd() * 0.7, 0.3 + rnd() * 0.65, rnd(), pickColor());
      }
    }

    for (const rs of realPts) {
      writeStar(rs.x, rs.y, rs.size, rs.bright, rs.phase, rs.color);
    }
    for (const d of dots) {
      writeStar(d.x / w, d.y / h, 1.7, 0.8, 0.5, [0.78, 0.88, 1.0]);
    }

    this.starCount = idx;
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.starBuf);
    gl.bufferData(gl.ARRAY_BUFFER, verts.subarray(0, idx * 8), gl.STATIC_DRAW);

    this.constVertexCount = segs.length / 2;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.constBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(segs), gl.STATIC_DRAW);
  }

  private ensureSkyline(w: number, h: number) {
    const key = `${Math.round(w)}x${Math.round(h)}`;
    if (key === this.skylineKey) return;
    this.skylineKey = key;
    this.skylineMarks.length = 0;

    let st = (this.seed * 73856093) >>> 0;
    const rnd = () => {
      st = (st * 1664525 + 1013904223) >>> 0;
      return st / 4294967296;
    };

    const cityBase = h - HUD_KERB;
    const bodies: number[] = [];
    const wins: number[] = [];

    const pushQuad = (arr: number[], x0: number, y0: number, x1: number, y1: number, r: number, g: number, b: number, topRim: number, botRim: number) => {
      arr.push(
        x0, y0, r, g, b, topRim,
        x1, y0, r, g, b, topRim,
        x0, y1, r, g, b, botRim,
        x1, y0, r, g, b, topRim,
        x1, y1, r, g, b, botRim,
        x0, y1, r, g, b, botRim,
      );
    };

    const pushTri = (ax: number, ay: number, bx: number, by: number, cx2: number, cy2: number) => {
      bodies.push(
        ax, ay, 0.024, 0.04, 0.072, 1.0,
        bx, by, 0.024, 0.04, 0.072, 1.0,
        cx2, cy2, 0.024, 0.04, 0.072, 0.0,
      );
    };
    const body = (x0: number, y0: number, x1: number, y1: number) =>
      pushQuad(bodies, x0, y0, x1, y1, 0.024, 0.04, 0.072, 1.0, 0.0);

    // Landmarks, one per city. A skyline made only of rectangles is a skyline
    // of nowhere; these are the shapes a Ukrainian recognises in a second.
    // All negative space is real sky, so a colonnade is columns, not a block.
    // Each landmark reports its roof so the label can sit on the spire rather
    // than on an arbitrary line above the block.
    const opera = (x0: number, bw: number): number => {
      const baseH = 12, colH = Math.min(42, bw * 0.46);
      body(x0, cityBase - baseH, x0 + bw, cityBase);
      const cols = 5, gap = bw / (cols * 2 + 1);
      for (let i = 0; i < cols; i++) {
        const x = x0 + gap * (i * 2 + 1);
        body(x, cityBase - baseH - colH, x + gap, cityBase - baseH);
      }
      const top = cityBase - baseH - colH;
      body(x0 + bw * 0.02, top - 7, x0 + bw * 0.98, top);
      const apex = top - 7 - Math.min(20, bw * 0.2);
      pushTri(x0 + bw * 0.06, top - 7, x0 + bw * 0.5, apex, x0 + bw * 0.94, top - 7);
      body(x0 + bw * 0.44, apex - 7, x0 + bw * 0.56, apex);
      body(x0 + bw * 0.47, apex - 13, x0 + bw * 0.53, apex - 7);
      return apex - 20;
    };

    const stairs = (x0: number, bw: number): number => {
      const steps = 10;
      const topY = cityBase - 56;
      const stepW = bw / steps;
      const stepH = (cityBase - topY) / steps;
      // Side-on descent: a thin tread and a short riser per step. The old
      // version stacked widening slabs, which read as a ziggurat or a
      // building with setbacks - anything but stairs going down to the sea.
      for (let i = 0; i < steps; i++) {
        const x = x0 + i * stepW;
        const y = topY + i * stepH;
        body(x, y, x + stepW + 1, y + 2.2);
        body(x + stepW - 2.2, y, x + stepW, y + stepH + 2);
      }
      // A lamp post on the upper landing and the low wall at the bottom.
      body(x0 - 1.5, topY - 11, x0 + 1.5, topY + 2);
      body(x0 + bw - 1, cityBase - 7, x0 + bw + 3, cityBase);
      return topY - 13;
    };

    const bridge = (x0: number, bw: number): number => {
      const deckY = cityBase - 16;
      body(x0, deckY, x0 + bw, deckY + 8);
      body(x0 + bw * 0.16, deckY, x0 + bw * 0.21, cityBase);
      body(x0 + bw * 0.79, deckY, x0 + bw * 0.84, cityBase);
      const peakY = cityBase - 44;
      const segs = 10;
      for (let i = 0; i < segs; i++) {
        const t0 = i / segs, t1 = (i + 1) / segs;
        const xa = x0 + bw * (0.205 + 0.585 * t0);
        const xb = x0 + bw * (0.205 + 0.585 * t1);
        const ya = deckY - Math.sin(t0 * Math.PI) * (deckY - peakY);
        const yb = deckY - Math.sin(t1 * Math.PI) * (deckY - peakY);
        body(xa, Math.min(ya, yb) - 2.4, xb, Math.max(ya, yb) + 2.4);
      }
      for (let i = 1; i < 7; i++) {
        const t = i / 7;
        const x = x0 + bw * (0.205 + 0.585 * t);
        const y = deckY - Math.sin(t * Math.PI) * (deckY - peakY);
        body(x - 0.8, y, x + 0.8, deckY);
      }
      return peakY - 2;
    };

    const tower = (x0: number, bw: number): number => {
      const baseH = Math.min(24, bw * 0.28);
      body(x0, cityBase - baseH, x0 + bw, cityBase);
      const cx = x0 + bw / 2, half = bw * 0.16;
      const stage = cityBase - baseH - Math.min(56, bw * 0.6);
      body(cx - half, stage, cx + half, cityBase - baseH);
      body(cx - half * 1.25, stage - 12, cx + half * 1.25, stage);
      pushTri(cx - half * 1.3, stage - 12, cx, stage - 38, cx + half * 1.3, stage - 12);
      body(cx - 1, stage - 48, cx + 1, stage - 38);
      return stage - 50;
    };

    const dome = (x0: number, bw: number): number => {
      const baseH = Math.min(20, bw * 0.24);
      body(x0, cityBase - baseH, x0 + bw, cityBase);
      const cx = x0 + bw / 2, dw = bw * 0.36;
      const drum = cityBase - baseH - 15;
      body(cx - dw * 0.5, drum, cx + dw * 0.5, cityBase - baseH);
      for (let i = 0; i < 4; i++) {
        const t = i / 4;
        const r = dw * 0.5 * Math.cos(t * Math.PI / 2);
        const y = drum - 9 * (i + 1);
        body(cx - r, y, cx + r, y + 9);
      }
      body(cx - 1.1, drum - 46, cx + 1.1, drum - 36);
      return drum - 48;
    };

    const fortress = (x0: number, bw: number): number => {
      const wallH = 18;
      body(x0, cityBase - wallH, x0 + bw, cityBase);
      for (let i = 0; i < 6; i++) {
        const x = x0 + 4 + i * (bw - 8) / 6;
        body(x, cityBase - wallH - 5, x + 4, cityBase - wallH);
      }
      for (const tx of [x0 + bw * 0.12, x0 + bw * 0.72]) {
        const tw = 15;
        body(tx, cityBase - 42, tx + tw, cityBase);
        pushTri(tx - 2.5, cityBase - 42, tx + tw / 2, cityBase - 62, tx + tw + 2.5, cityBase - 42);
      }
      return cityBase - 64;
    };

    const LANDMARKS = [opera, stairs, bridge, tower, dome, fortress];
    let sinceLandmark = 9;
    // The Opera House is the one silhouette every Odesa skyline opens with;
    // the other five take turns after it. Randomly drawing all six equally
    // meant a player could finish a run without ever seeing the front door.
    let operaPending = true;

    let cx = -10;
    while (cx < w + 10) {
      if (sinceLandmark >= 3 && cx > 26 && (operaPending || rnd() < 0.55)) {
        const bw = Math.min(96, 58 + rnd() * 36);
        if (cx + bw < w - 8) {
          const kind = operaPending ? 0 : Math.floor(rnd() * LANDMARKS.length);
          const top = LANDMARKS[kind](cx, bw);
          this.skylineMarks.push({ x: cx, w: bw, top, kind });
          operaPending = false;
          cx += bw + 8 + rnd() * 16;
          sinceLandmark = 0;
          continue;
        }
      }
      sinceLandmark++;
      const bw = 16 + rnd() * 44;
      const bh = h * (0.022 + rnd() * 0.068);
      const topY = cityBase - bh;
      pushQuad(bodies, cx, topY, cx + bw, cityBase, 0.024, 0.04, 0.072, 1.0, 0.0);

      if (rnd() > 0.55) {
        const pw = bw * 0.2;
        const ph = h * 0.012;
        pushQuad(bodies, cx + bw * 0.22, topY - ph, cx + bw * 0.22 + pw, topY, 0.024, 0.04, 0.072, 1.0, 0.4);
      }

      const cols = Math.max(1, Math.floor(bw / 7));
      const rows = Math.max(1, Math.floor(bh / 8));
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (rnd() > 0.84) {
            const wx = cx + 4 + c * 6.5;
            const wy = topY + 4 + r * 7.5;
            if (wx + 2 < cx + bw - 2 && wy + 2 < cityBase - 3) {
              const warm = 0.45 + rnd() * 0.55;
              pushQuad(wins, wx, wy, wx + 2, wy + 2, 1.0 * warm, 0.80 * warm, 0.46 * warm, 0, 0);
            }
          }
        }
      }
      cx += bw + 2 + rnd() * 8;
    }

    const gl = this.gl;
    this.skyBodyVerts = bodies.length / 6;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.skyBodyBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(bodies), gl.STATIC_DRAW);

    this.skyWinVerts = wins.length / 6;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.skyWinBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(wins), gl.STATIC_DRAW);
  }

  update(wave: number, w: number, h: number, dt: number) {
    this.ensureNormal(w, h);
    this.ensureStars(w, h, wave);
    this.ensureSkyline(w, h);
    const target = this.event ? 1 : 0;
    const step = Math.min(1, Math.max(0, dt) / EVENT_FADE_MS);
    if (this.fade < target) this.fade = Math.min(target, this.fade + step);
    else if (this.fade > target) this.fade = Math.max(target, this.fade - step);
  }

  draw(
    w: number,
    h: number,
    dpr: number,
    now: number,
    blackoutAmount: number,
    hdr: boolean,
    portalPos: { x: number; y: number } | null | undefined,
    spawnPulses: SpawnPulseView[] | undefined,
    blasts: BlastView[],
    groundHits: GroundHitView[] = [],
    wave = 1,
    turnMs = now,
    dim = 1,
  ) {
    if (!this.normalTarget) return;
    const gl = this.gl;
    // A fullscreen pass owns the viewport. The wave bake leaves it at the
    // texture's size, and drawing the sky into that rect is exactly the hard
    // edge that used to appear after every wave change.
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.disable(gl.SCISSOR_TEST);
    const aspect = w / Math.max(1, h);
    const eventAlpha = this.fade * this.fade * (3 - 2 * this.fade);
    const portalFade = this.event === 'starlink' ? eventAlpha : 0;
    const blackoutFade = this.event === 'blackout' ? eventAlpha : blackoutAmount * 0.45;

    const px = (portalPos?.x ?? w * 0.5) / Math.max(1, w);
    const py = (portalPos?.y ?? h * 0.4) / Math.max(1, h);
    const portalRadius = (Math.min(w * 0.70, h * 0.42) * (0.10 + Math.min(1, Math.max(0, (wave - 1) / 20)) * 0.105)) / Math.max(1, h);
    this.lastLens = portalFade > 0.001
      ? { x: px, y: py, r: portalRadius, fade: portalFade }
      : null;

    const palettes: PortalPalette[] = ['cyan', 'amber', 'violet'];
    const pal = PORTAL_COLORS[palettes[Math.floor(this.eventSeed / 7) % 3]];
    const variant = Math.floor(this.eventSeed / 13) % 3;

    // 1. Cached nebula + zero-copy gravitational portal pass.
    gl.disable(gl.BLEND);
    gl.useProgram(this.skyPortalProg);
    gl.bindVertexArray(this.quad.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.normalTarget.tex);
    gl.uniform1i(this.uSky.normalSky, 0);

    gl.uniform1f(this.uSky.aspect, aspect);
    gl.uniform1f(this.uSky.time, now * 0.001);
    gl.uniform1f(this.uSky.turn, turnMs * 0.001);
    gl.uniform1f(this.uSky.dim, dim);
    gl.uniform1f(this.uSky.dim, dim);
    gl.uniform1f(this.uSky.blackoutFade, blackoutFade);
    gl.uniform1f(this.uSky.portalFade, portalFade);
    gl.uniform2f(this.uSky.portalUV, px, py);
    gl.uniform1f(this.uSky.portalRadius, portalRadius);
    gl.uniform1i(this.uSky.portalOctaves, this.quality.portalOctaves);
    gl.uniform1f(this.uSky.portalLensing, this.quality.portalLensing ? 1 : 0);
    gl.uniform1i(this.uSky.portalVariant, variant);
    gl.uniform3fv(this.uSky.portalHot, pal.hot);
    gl.uniform3fv(this.uSky.portalMid, pal.mid);
    gl.uniform3fv(this.uSky.portalWarm, pal.warm);

    const pulseVec = this.pulseVec;
    pulseVec.fill(0);
    if (spawnPulses && portalFade > 0.01) {
      let slot = 0;
      for (let i = spawnPulses.length - 1; i >= 0 && slot < 4; i--) {
        const sp = spawnPulses[i];
        const ageSec = (now - sp.born) * 0.001;
        if (ageSec >= 0 && ageSec <= 0.5) {
          pulseVec[slot * 4] = sp.x / Math.max(1, w);
          pulseVec[slot * 4 + 1] = sp.y / Math.max(1, h);
          pulseVec[slot * 4 + 2] = ageSec;
          pulseVec[slot * 4 + 3] = 1;
          slot++;
        }
      }
    }
    gl.uniform4fv(this.uSky.spawnPulses, pulseVec);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // 2. Stereographic constellation lines + native-DPR lensed GL_POINTS stars.
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    if (this.constVertexCount > 0) {
      gl.useProgram(this.constProg);
      gl.bindVertexArray(this.constVao);
      gl.uniform1f(this.uConst.aspect, aspect);
      gl.uniform1f(this.uConst.portalFade, portalFade);
      gl.uniform2f(this.uConst.portalUV, px, py);
      gl.uniform1f(this.uConst.portalRadius, portalRadius);
      gl.uniform1f(this.uConst.portalLensing, this.quality.portalLensing ? 1 : 0);
      // The figures fade up as the run goes on. Wave 1 gets the faintest
      // possible scratch — the tutorial is not the place to show off the sky —
      // and by 21 the constellations are the one thing drawn at full hand.
      const waveT = Math.min(1, Math.max(0, (wave - 1) / 20));
      // Under a card the figures are the subject: brighter, and drawn as three
      // passes a pixel apart so the line has weight instead of hair thickness.
      const focused = dim < 0.9;
      gl.uniform1f(this.uConst.alpha,
        (0.10 + waveT * 0.18 + blackoutFade * 0.14) * (focused ? 2.1 : 1));
      const passes = focused ? 3 : 1;
      for (let p = 0; p < passes; p++) {
        const nudge = ((p - (passes - 1) / 2) * 0.9) / Math.max(1, w);
        gl.uniform2f(this.uConst.nudge, nudge, 0);
        gl.drawArrays(gl.LINES, 0, this.constVertexCount);
      }
    }

    if (this.starCount > 0) {
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.useProgram(this.starsProg);
      gl.bindVertexArray(this.starVao);
      gl.uniform1f(this.uStars.dpr, dpr);
      gl.uniform1f(this.uStars.aspect, aspect);
      gl.uniform1f(this.uStars.time, now * 0.001);
      gl.uniform1f(this.uStars.portalFade, portalFade);
      gl.uniform2f(this.uStars.portalUV, px, py);
      gl.uniform1f(this.uStars.portalRadius, portalRadius);
      gl.uniform1f(this.uStars.portalLensing, this.quality.portalLensing ? 1 : 0);
      gl.uniform1f(this.uStars.blackoutFade, blackoutFade);
      gl.uniform1f(this.uStars.hdrGain, hdr ? 1.3 : 1.0);
      gl.drawArrays(gl.POINTS, 0, this.starCount);
    }

    // 3. Crisp decoupled Odesa skyline with blast rim lighting. Wave 1 gets a
    // bare horizon: the city is the reward for surviving the lesson, and a
    // built-up skyline behind the first drone reads as the game's best art
    // before the player has earned a look at it.
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    if (wave > 1 && this.skyBodyVerts > 0) {
      const blastVec = this.blastVec;
      blastVec.fill(0);
      let bSlot = 0;
      // A ground hit outranks everything for the four slots: that is the light
      // the player just heard.
      for (let i = groundHits.length - 1; i >= 0 && bSlot < 4; i--) {
        const g = groundHits[i];
        const age = now - g.born;
        if (age < 0 || age > GROUND_LIGHT_MS) continue;
        const fade = Math.pow(1 - age / GROUND_LIGHT_MS, 1.15);
        blastVec[bSlot * 4] = g.x;
        blastVec[bSlot * 4 + 1] = h - 62;
        blastVec[bSlot * 4 + 2] = w * 0.16;
        blastVec[bSlot * 4 + 3] = fade * 1.15;
        bSlot++;
      }
      for (let i = blasts.length - 1; i >= 0 && bSlot < 4; i--) {
        const b = blasts[i];
        const age = now - b.born;
        const dur = blastMs(b.style);
        if (age >= 0 && age <= dur) {
          const intensity = Math.pow(1 - age / dur, 0.85) * (b.style === 'mig' ? 1.3 : 0.8);
          blastVec[bSlot * 4] = b.x;
          blastVec[bSlot * 4 + 1] = b.y;
          blastVec[bSlot * 4 + 2] = b.radius;
          blastVec[bSlot * 4 + 3] = intensity;
          bSlot++;
        }
      }
      // The quake: amplitude decays over the same window as the light.
      const shakeVec = this.shakeVec;
      shakeVec.fill(0);
      let sSlot = 0;
      for (let i = groundHits.length - 1; i >= 0 && sSlot < 4; i--) {
        const g = groundHits[i];
        const age = now - g.born;
        if (age < 0 || age > GROUND_SHAKE_MS) continue;
        const amp = Math.pow(1 - age / GROUND_SHAKE_MS, 1.5);
        shakeVec[sSlot * 4] = g.x;
        shakeVec[sSlot * 4 + 1] = h - 62;
        shakeVec[sSlot * 4 + 2] = 9 * amp;
        shakeVec[sSlot * 4 + 3] = (Math.sin(g.x * 12.9898) * 43758.5453) % 1;
        sSlot++;
      }
      gl.useProgram(this.skylineProg);
      gl.uniform2f(this.uSkyline.res, w, h);
      gl.uniform1f(this.uSkyline.time, now * 0.001);
      gl.uniform4fv(this.uSkyline.blasts, blastVec);
      gl.uniform4fv(this.uSkyline.shake, shakeVec);

      gl.bindVertexArray(this.skyBodyVao);
      gl.drawArrays(gl.TRIANGLES, 0, this.skyBodyVerts);

      if (this.skyWinVerts > 0 && blackoutAmount < 0.9) {
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
        gl.bindVertexArray(this.skyWinVao);
        gl.drawArrays(gl.TRIANGLES, 0, this.skyWinVerts);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      }
    }

    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
  }

  destroy() {
    const gl = this.gl;
    destroyTarget(gl, this.normalTarget);
    gl.deleteBuffer(this.quad.buffer);
    gl.deleteVertexArray(this.quad.vao);
    gl.deleteBuffer(this.starBuf);
    gl.deleteVertexArray(this.starVao);
    gl.deleteBuffer(this.constBuf);
    gl.deleteVertexArray(this.constVao);
    gl.deleteBuffer(this.skyBodyBuf);
    gl.deleteVertexArray(this.skyBodyVao);
    gl.deleteBuffer(this.skyWinBuf);
    gl.deleteVertexArray(this.skyWinVao);
    gl.deleteProgram(this.bakeProg);
    gl.deleteProgram(this.skyPortalProg);
    gl.deleteProgram(this.starsProg);
    gl.deleteProgram(this.constProg);
    gl.deleteProgram(this.skylineProg);
  }
}
