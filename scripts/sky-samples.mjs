// Regenerates public/sky/samples.html from the real sky code.
//
// The bake shader is the sky. Copying it by hand into a lab page meant the lab
// showed a sky the game no longer drew, so this reads engine/sky.ts and writes
// the shader, bandFor() and paletteFor() into the page verbatim. Run it after
// touching any of those three.
//
//   node scripts/sky-samples.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const source = readFileSync(resolve(root, 'src/games/drones/engine/sky.ts'), 'utf8');

/** The raw text of `const NAME = \`...\`` with its escapes resolved. */
function templateLiteral(name) {
  const start = source.indexOf(`const ${name} = \``);
  if (start < 0) throw new Error(`${name} not found`);
  let i = start + `const ${name} = \``.length;
  let out = '';
  while (i < source.length) {
    const ch = source[i];
    if (ch === '\\') {
      const next = source[i + 1];
      out += next === '`' ? '`' : next === '\\' ? '\\' : next === '$' ? '$' : ch + next;
      i += 2;
      continue;
    }
    if (ch === '`') return out;
    out += ch;
    i++;
  }
  throw new Error(`${name} unterminated`);
}

/** The body between `private NAME(...) {` and its matching brace. */
function functionBody(signature) {
  const start = source.indexOf(signature);
  if (start < 0) throw new Error(`${signature} not found`);
  let i = source.indexOf('{', start);
  const from = i + 1;
  let depth = 1;
  i++;
  while (i < source.length && depth > 0) {
    const ch = source[i];
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    i++;
  }
  return source.slice(from, i - 1);
}

const noise = templateLiteral('NOISE_GLSL');
const bake = templateLiteral('NEBULA_BAKE_FS').replace('${NOISE_GLSL}', noise);
// The bodies are TypeScript, not JavaScript: strip the annotations before they
// are handed to `new Function` in the page.
const plain = (src) => src.replace(/:\s*(number|string|boolean)\b/g, '');
const bandBody = plain(functionBody('private bandFor()'))
  .replaceAll('this.seed', 'seed');
const paletteBody = plain(functionBody('private paletteFor()'))
  .replaceAll('this.styleSeed', 'styleSeed');

// Fail here, not in the browser: a body the page cannot compile is a broken lab.
for (const [name, body] of [['bandFor', bandBody], ['paletteFor', paletteBody]]) {
  try {
    // eslint-disable-next-line no-new-func
    new Function(name === 'bandFor' ? 'seed' : 'styleSeed', body);
  } catch (err) {
    throw new Error(`${name} body does not compile: ${err.message}`);
  }
}

const MAX_SKY_WAVE = Number(
  (source.match(/const MAX_SKY_WAVE = (\d+);/) || [])[1] || 21,
);

const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Sky generator · samples</title>
<style>
  :root { --bg:#04060c; --panel:#0a0f1b; --line:#1b2434; --ink:#e6ecf7; --muted:#7e8da6; --cyan:#67e8f9; }
  * { box-sizing: border-box; }
  html, body { margin: 0; background: var(--bg); color: var(--ink); }
  body {
    font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    background: radial-gradient(900px 600px at 70% -10%, rgba(60,90,160,.16), transparent 60%), var(--bg);
  }
  header {
    position: sticky; top: 0; z-index: 10; display: flex; align-items: center; gap: 16px; flex-wrap: wrap;
    padding: 11px 18px; background: rgba(4,6,12,.93); backdrop-filter: blur(10px); border-bottom: 1px solid var(--line);
  }
  h1 { margin: 0; font-size: 12px; font-weight: 900; letter-spacing: .22em; text-transform: uppercase; }
  h1 span { color: var(--cyan); }
  .note { font-size: 10px; color: var(--muted); }
  .tools { margin-left: auto; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .tools label { font-size: 9px; letter-spacing: .16em; text-transform: uppercase; color: var(--muted); }
  button {
    font: inherit; font-size: 10px; letter-spacing: .14em; text-transform: uppercase; color: var(--muted);
    background: transparent; border: 1px solid var(--line); border-radius: 999px; padding: 5px 11px; cursor: pointer;
  }
  button:hover { color: var(--cyan); border-color: rgba(103,232,249,.5); }
  button.on { color: #fde68a; border-color: rgba(251,191,36,.5); background: rgba(251,191,36,.08); }
  input[type=range] { width: 88px; accent-color: #22d3ee; }
  .intro { max-width: 1120px; margin: 0 auto; padding: 14px 18px 0; font-size: 10.5px; line-height: 1.7; color: var(--muted); }
  .intro b { color: #cbd5e1; }
  section { padding: 12px 18px 26px; max-width: 1120px; margin: 0 auto; }
  .sec-head { display: flex; align-items: baseline; gap: 10px; margin: 6px 0 10px; flex-wrap: wrap; }
  .sec-head .n {
    width: 18px; height: 18px; border-radius: 50%; border: 1px solid rgba(103,232,249,.55);
    color: var(--cyan); font-size: 9px; font-weight: 900; display: flex; align-items: center; justify-content: center;
  }
  .sec-head b { font-size: 11px; font-weight: 900; letter-spacing: .18em; text-transform: uppercase; }
  .sec-head i { font-style: normal; font-size: 10px; color: var(--muted); }
  .row { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); }
  figure { margin: 0; }
  canvas { display: block; width: 100%; height: auto; border-radius: 8px; background: #02040a;
    box-shadow: 0 0 0 1px #232d40, 0 10px 24px rgba(0,0,0,.45); }
  figcaption { margin-top: 5px; font-size: 9.5px; line-height: 1.5; color: var(--muted); }
  figcaption b { color: #cbd5e1; font-weight: 700; }
  code { font: inherit; color: #93c5fd; }
  .err { color: #fca5a5; font-size: 11px; padding: 12px; }
</style>
</head>
<body>
<header>
  <h1>SKY <span>·</span> SAMPLES</h1>
  <span class="note" id="build">bake shader from engine/sky.ts</span>
  <div class="tools">
    <label>samples</label>
    <input id="count" type="range" min="1" max="4" value="3" />
    <span id="countVal" style="font-size:10px;color:#67e8f9">3</span>
    <button id="blackout">blackout</button>
    <button id="reroll">re-roll</button>
  </div>
</header>

<div class="intro">
  <b>The real generator, not a drawing.</b> This is <code>NEBULA_BAKE_FS</code> compiled straight from
  <code>src/games/drones/engine/sky.ts</code>, fed the same uniforms the game feeds it: one seed, the run's band
  (tilt, offset, half-thickness), the arrangement index and its palette. What you see is what the bake produces —
  stars, moon and skyline are separate passes and are not in these samples.
  <b>Blackout</b> is the same shader at the brighter exposure, not a second bake.
</div>

<div id="out"></div>

<script>
const BAKE_FS = ${JSON.stringify(bake)};
const BAND_SRC = ${JSON.stringify(bandBody)};
const PALETTE_SRC = ${JSON.stringify(paletteBody)};
const MAX_SKY_WAVE = ${MAX_SKY_WAVE};

const bandFor = new Function('seed', BAND_SRC);
const paletteFor = new Function('styleSeed', PALETTE_SRC);

const VS = \`#version 300 es
layout(location = 0) in vec2 aPos;
out vec2 vUV;
void main() { vUV = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }\`;

const ARRANGEMENTS = [
  { name: 'Narrow rift', note: 'thin diagonal band, dark lane, warm knot' },
  { name: 'High dust lane', note: 'horizontal, upper third, blue core right' },
  { name: 'Wide low nebula', note: 'widest, low, warm rim over cyan' },
  { name: 'Vertical band', note: 'rises off the horizon, core at its base' },
];

const W = 300, H = 650;

const state = { perRow: 3, blackout: false, seeds: ARRANGEMENTS.map(() => []) };

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
  return s;
}

let prog = null;
let gl = null;
let vao = null;
const uniforms = {};

function setup() {
  const probe = document.createElement('canvas');
  gl = probe.getContext('webgl2', { antialias: false, preserveDrawingBuffer: false });
  if (!gl) throw new Error('WebGL2 not available');
  prog = gl.createProgram();
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, BAKE_FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  for (const name of ['uAspect', 'uSeed', 'uWave', 'uBlackout', 'uTilt', 'uBand', 'uArrange',
    'uEdge', 'uMid', 'uCore', 'uCloudA', 'uCloudB']) {
    uniforms[name] = gl.getUniformLocation(prog, name);
  }
}

function draw(canvas, seed, styleSeed) {
  const band = bandFor(seed);
  const pal = paletteFor(styleSeed);
  canvas.width = W * 2;
  canvas.height = H * 2;
  const ctx = canvas.getContext('webgl2', { antialias: false });
  // One program can only live in one context, so each tile compiles its own.
  const local = ctx;
  const p = local.createProgram();
  local.attachShader(p, compile(local, local.VERTEX_SHADER, VS));
  local.attachShader(p, compile(local, local.FRAGMENT_SHADER, BAKE_FS));
  local.linkProgram(p);
  if (!local.getProgramParameter(p, local.LINK_STATUS)) throw new Error(local.getProgramInfoLog(p));
  const v = local.createVertexArray();
  local.bindVertexArray(v);
  const b = local.createBuffer();
  local.bindBuffer(local.ARRAY_BUFFER, b);
  local.bufferData(local.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), local.STATIC_DRAW);
  local.enableVertexAttribArray(0);
  local.vertexAttribPointer(0, 2, local.FLOAT, false, 0, 0);
  local.viewport(0, 0, canvas.width, canvas.height);
  local.useProgram(p);
  local.uniform1f(local.getUniformLocation(p, 'uAspect'), canvas.width / canvas.height);
  local.uniform1f(local.getUniformLocation(p, 'uSeed'), seed);
  local.uniform1f(local.getUniformLocation(p, 'uWave'), MAX_SKY_WAVE);
  local.uniform1f(local.getUniformLocation(p, 'uBlackout'), state.blackout ? 1 : 0);
  local.uniform1f(local.getUniformLocation(p, 'uTilt'), band.tilt);
  local.uniform3f(local.getUniformLocation(p, 'uBand'), band.tilt, band.offset, band.width);
  local.uniform1f(local.getUniformLocation(p, 'uArrange'), styleSeed);
  local.uniform3fv(local.getUniformLocation(p, 'uEdge'), pal.edge);
  local.uniform3fv(local.getUniformLocation(p, 'uMid'), pal.mid);
  local.uniform3fv(local.getUniformLocation(p, 'uCore'), pal.core);
  local.uniform3fv(local.getUniformLocation(p, 'uCloudA'), pal.cloudA);
  local.uniform3fv(local.getUniformLocation(p, 'uCloudB'), pal.cloudB);
  local.drawArrays(local.TRIANGLE_STRIP, 0, 4);
  return band;
}

function render() {
  const out = document.getElementById('out');
  out.innerHTML = '';
  ARRANGEMENTS.forEach((arr, i) => {
    while (state.seeds[i].length < state.perRow) {
      state.seeds[i].push(Math.floor(Math.random() * 997));
    }
    const sec = document.createElement('section');
    const head = document.createElement('div');
    head.className = 'sec-head';
    head.innerHTML = \`<span class="n">\${i + 1}</span><b>\${arr.name}</b><i>?sky=\${i} · \${arr.note}</i>\`;
    sec.appendChild(head);
    const row = document.createElement('div');
    row.className = 'row';
    for (const seed of state.seeds[i].slice(0, state.perRow)) {
      const fig = document.createElement('figure');
      const canvas = document.createElement('canvas');
      const cap = document.createElement('figcaption');
      fig.appendChild(canvas);
      fig.appendChild(cap);
      row.appendChild(fig);
      try {
        const band = draw(canvas, seed, i);
        cap.innerHTML = \`<b>seed \${seed}</b><br>tilt \${band.tilt.toFixed(2)} · offset \${band.offset.toFixed(2)} · width \${band.width.toFixed(3)}\`;
      } catch (err) {
        cap.innerHTML = '<span class="err">' + err.message + '</span>';
      }
    }
    sec.appendChild(row);
    out.appendChild(sec);
  });
}

document.getElementById('count').addEventListener('input', (e) => {
  state.perRow = Number(e.target.value);
  document.getElementById('countVal').textContent = String(state.perRow);
  render();
});
document.getElementById('blackout').addEventListener('click', (e) => {
  state.blackout = !state.blackout;
  e.currentTarget.classList.toggle('on', state.blackout);
  render();
});
document.getElementById('reroll').addEventListener('click', () => {
  state.seeds = ARRANGEMENTS.map(() => []);
  render();
});

try {
  setup();
  render();
} catch (err) {
  document.getElementById('out').innerHTML = '<div class="err">' + err.message + '</div>';
}
</script>
</body>
</html>
`;

mkdirSync(resolve(root, 'public/sky'), { recursive: true });
writeFileSync(resolve(root, 'public/sky/samples.html'), page);
console.log('wrote public/sky/samples.html', {
  bake: bake.length,
  band: bandBody.length,
  palette: paletteBody.length,
  maxWave: MAX_SKY_WAVE,
});
