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
  color?: number;
  alpha?: number;
}

const STRIDE = 8;

export class SpriteBatch {
  private items: SpriteCmd[] = [];
  private vao: WebGLVertexArrayObject;
  private buffer: WebGLBuffer;
  private verts = new Float32Array(STRIDE * 6 * 1024);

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
    if (!this.items.length) return;
    if (this.verts.length < this.items.length * 6 * STRIDE) {
      this.verts = new Float32Array(this.items.length * 6 * STRIDE);
    }
    // Keep insertion order between texture groups. Additive passes do not care,
    // and alpha sprites are already submitted back-to-front by the caller.
    const groups = new Map<WebGLTexture, SpriteCmd[]>();
    for (const c of this.items) {
      const arr = groups.get(c.tex);
      if (arr) arr.push(c);
      else groups.set(c.tex, [c]);
    }
    gl.useProgram(program);
    gl.uniform2f(uRes, resW, resH);
    gl.uniform4f(uCam, zoom, panX, panY, 0);
    gl.uniform2f(uOrigin, resW / 2, resH / 2);
    gl.bindVertexArray(this.vao);
    for (const [tex, list] of groups) {
      let n = 0;
      for (const c of list) {
        const r = ((c.color ?? 0xffffff) >> 16 & 255) / 255;
        const g = ((c.color ?? 0xffffff) >> 8 & 255) / 255;
        const b = ((c.color ?? 0xffffff) & 255) / 255;
        const a = c.alpha ?? 1;
        const hw = c.w / 2, hh = c.h / 2;
        const rot = c.rot ?? 0;
        const cs = Math.cos(rot), sn = Math.sin(rot);
        const corners = [
          [-hw, -hh, c.u0 ?? 0, c.v0 ?? 0],
          [hw, -hh, c.u1 ?? 1, c.v0 ?? 0],
          [-hw, hh, c.u0 ?? 0, c.v1 ?? 1],
          [hw, -hh, c.u1 ?? 1, c.v0 ?? 0],
          [hw, hh, c.u1 ?? 1, c.v1 ?? 1],
          [-hw, hh, c.u0 ?? 0, c.v1 ?? 1],
        ];
        for (const [dx, dy, u, v] of corners) {
          const x = c.x + dx * cs - dy * sn;
          const y = c.y + dx * sn + dy * cs;
          const o = n * STRIDE;
          this.verts[o] = x;
          this.verts[o + 1] = y;
          this.verts[o + 2] = u;
          this.verts[o + 3] = v;
          this.verts[o + 4] = r;
          this.verts[o + 5] = g;
          this.verts[o + 6] = b;
          this.verts[o + 7] = a;
          n++;
        }
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, this.verts.subarray(0, n * STRIDE), gl.DYNAMIC_DRAW);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(uTex, 0);
      gl.drawArrays(gl.TRIANGLES, 0, n);
    }
    gl.bindVertexArray(null);
    this.items.length = 0;
  }

  destroy() {
    this.gl.deleteBuffer(this.buffer);
    this.gl.deleteVertexArray(this.vao);
  }
}
