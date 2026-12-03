export interface SpriteCmd {
  tex: WebGLTexture;
  x: number;
  y: number;
  w: number;
  h: number;
  rot?: number;
  u0?: number;
  v0?: number;
  u1?: number;
  v1?: number;
  u0Next?: number;
  v0Next?: number;
  u1Next?: number;
  v1Next?: number;
  blend?: number;
  color?: number;
  alpha?: number;
  /** HDR luminance multiplier for additive fire/sparks (>1.0 triggers bloom naturally). */
  hdr?: number;
}

const STRIDE = 11;

interface DrawSlice {
  tex: WebGLTexture;
  firstVert: number;
  vertCount: number;
}

export class SpriteBatch {
  private items: SpriteCmd[] = [];
  private vao: WebGLVertexArrayObject;
  private buffer: WebGLBuffer;
  private verts = new Float32Array(STRIDE * 6 * 1024);
  private vboFloats = 0;
  private groups = new Map<WebGLTexture, SpriteCmd[]>();
  private usedGroups: SpriteCmd[][] = [];
  private slices: DrawSlice[] = [];

  constructor(private gl: WebGL2RenderingContext) {
    this.vao = gl.createVertexArray()!;
    this.buffer = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    const stride = STRIDE * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 8);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 16);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 2, gl.FLOAT, false, stride, 32);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 1, gl.FLOAT, false, stride, 40);
    gl.bindVertexArray(null);
  }

  begin() { this.items.length = 0; }
  push(c: SpriteCmd) { this.items.push(c); }

  flush(
    program: WebGLProgram,
    uRes: WebGLUniformLocation | null,
    uTex: WebGLUniformLocation | null,
    uCam: WebGLUniformLocation | null,
    uOrigin: WebGLUniformLocation | null,
    resW: number,
    resH: number,
    zoom = 1,
    panX = 0,
    panY = 0,
  ) {
    const gl = this.gl;
    const itemCount = this.items.length;
    if (!itemCount) return;

    const neededFloats = itemCount * 6 * STRIDE;
    if (this.verts.length < neededFloats) {
      this.verts = new Float32Array(neededFloats);
    }

    const groups = this.groups;
    for (let i = 0; i < itemCount; i++) {
      const c = this.items[i];
      let arr = groups.get(c.tex);
      if (!arr) {
        arr = [];
        groups.set(c.tex, arr);
      }
      if (arr.length === 0) this.usedGroups.push(arr);
      arr.push(c);
    }

    const verts = this.verts;
    const slices = this.slices;
    slices.length = 0;
    let totalVerts = 0;

    for (const [tex, list] of groups) {
      if (list.length === 0) continue;
      const firstVert = totalVerts;
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        const gain = c.hdr ?? 1;
        const col = c.color ?? 0xffffff;
        const r = ((col >> 16) & 255) / 255 * gain;
        const g = ((col >> 8) & 255) / 255 * gain;
        const b = (col & 255) / 255 * gain;
        const a = c.alpha ?? 1;
        const blend = c.blend ?? 0;
        const hw = c.w * 0.5, hh = c.h * 0.5;
        const rot = c.rot ?? 0;
        const cs = rot === 0 ? 1 : Math.cos(rot);
        const sn = rot === 0 ? 0 : Math.sin(rot);
        const u0 = c.u0 ?? 0, v0 = c.v0 ?? 0, u1 = c.u1 ?? 1, v1 = c.v1 ?? 1;
        const nu0 = c.u0Next ?? u0, nv0 = c.v0Next ?? v0, nu1 = c.u1Next ?? u1, nv1 = c.v1Next ?? v1;
        const cx = c.x, cy = c.y;

        const x0 = cx - hw * cs + hh * sn, y0 = cy - hw * sn - hh * cs;
        const x1 = cx + hw * cs + hh * sn, y1 = cy + hw * sn - hh * cs;
        const x2 = cx - hw * cs - hh * sn, y2 = cy - hw * sn + hh * cs;
        const x3 = cx + hw * cs - hh * sn, y3 = cy + hw * sn + hh * cs;

        let o = totalVerts * STRIDE;
        // Tri 1: TL, TR, BL
        verts[o] = x0; verts[o + 1] = y0; verts[o + 2] = u0; verts[o + 3] = v0;
        verts[o + 4] = r; verts[o + 5] = g; verts[o + 6] = b; verts[o + 7] = a;
        verts[o + 8] = nu0; verts[o + 9] = nv0; verts[o + 10] = blend;
        o += STRIDE;
        verts[o] = x1; verts[o + 1] = y1; verts[o + 2] = u1; verts[o + 3] = v0;
        verts[o + 4] = r; verts[o + 5] = g; verts[o + 6] = b; verts[o + 7] = a;
        verts[o + 8] = nu1; verts[o + 9] = nv0; verts[o + 10] = blend;
        o += STRIDE;
        verts[o] = x2; verts[o + 1] = y2; verts[o + 2] = u0; verts[o + 3] = v1;
        verts[o + 4] = r; verts[o + 5] = g; verts[o + 6] = b; verts[o + 7] = a;
        verts[o + 8] = nu0; verts[o + 9] = nv1; verts[o + 10] = blend;
        o += STRIDE;
        // Tri 2: TR, BR, BL
        verts[o] = x1; verts[o + 1] = y1; verts[o + 2] = u1; verts[o + 3] = v0;
        verts[o + 4] = r; verts[o + 5] = g; verts[o + 6] = b; verts[o + 7] = a;
        verts[o + 8] = nu1; verts[o + 9] = nv0; verts[o + 10] = blend;
        o += STRIDE;
        verts[o] = x3; verts[o + 1] = y3; verts[o + 2] = u1; verts[o + 3] = v1;
        verts[o + 4] = r; verts[o + 5] = g; verts[o + 6] = b; verts[o + 7] = a;
        verts[o + 8] = nu1; verts[o + 9] = nv1; verts[o + 10] = blend;
        o += STRIDE;
        verts[o] = x2; verts[o + 1] = y2; verts[o + 2] = u0; verts[o + 3] = v1;
        verts[o + 4] = r; verts[o + 5] = g; verts[o + 6] = b; verts[o + 7] = a;
        verts[o + 8] = nu0; verts[o + 9] = nv1; verts[o + 10] = blend;

        totalVerts += 6;
      }
      slices.push({ tex, firstVert, vertCount: totalVerts - firstVert });
    }

    gl.useProgram(program);
    gl.uniform2f(uRes, resW, resH);
    gl.uniform4f(uCam, zoom, panX, panY, 0);
    gl.uniform2f(uOrigin, resW / 2, resH / 2);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);

    if (this.vboFloats < verts.length) {
      this.vboFloats = verts.length;
    }
    // Single orphaned upload per flush avoids GPU read/write stalls from repeated offset-0 bufferSubData calls.
    gl.bufferData(gl.ARRAY_BUFFER, this.vboFloats * 4, gl.STREAM_DRAW);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, verts.subarray(0, totalVerts * STRIDE));

    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(uTex, 0);
    for (let i = 0; i < slices.length; i++) {
      const s = slices[i];
      gl.bindTexture(gl.TEXTURE_2D, s.tex);
      gl.drawArrays(gl.TRIANGLES, s.firstVert, s.vertCount);
    }

    for (let i = 0; i < this.usedGroups.length; i++) this.usedGroups[i].length = 0;
    this.usedGroups.length = 0;
    gl.bindVertexArray(null);
    this.items.length = 0;
  }

  destroy() {
    this.gl.deleteBuffer(this.buffer);
    this.gl.deleteVertexArray(this.vao);
  }
}
