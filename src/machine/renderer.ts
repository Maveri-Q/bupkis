import type { Paper, Point, Vec3 } from "./paper.ts";
import { FULL_SCREEN, MACHINE, PAPER, PAPER_SHADOW, PAPER_VERTEX } from "./shaders.ts";

/** Where the machine is this frame. Positions are CSS pixels from the top left. */
export interface Pose { x: number; y: number; unit: number; turn: number[]; lamp: [number, number]; pad: [number, number, number] }
export interface Sheet { paper: Paper; ink: WebGLTexture }
export type Renderer = NonNullable<ReturnType<typeof createRenderer>>;

const COLUMNS = 8, FLOATS = 8, SHADOW = 34;

/** Draws the machine and its paper with WebGL2. Null when the device has no real graphics chip. */
export function createRenderer(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: true, failIfMajorPerformanceCaveat: true });
  if (!gl) return null;
  let view = { w: 1, h: 1, scale: 1 };

  const program = (vertex: string, fragment: string, inputs: string[]) => {
    const p = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(p, shader);
    }
    inputs.forEach((name, i) => gl.bindAttribLocation(p, i, name));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) ?? "shader failed");
    const known = new Map<string, WebGLUniformLocation | null>();
    const at = (name: string) => {
      if (!known.has(name)) known.set(name, gl.getUniformLocation(p, name));
      return known.get(name)!;
    };
    return { use: () => gl.useProgram(p), at };
  };
  const machine = program(FULL_SCREEN, MACHINE, ["corner"]);
  const paper = program(PAPER_VERTEX, PAPER, ["position", "normal", "place"]);
  const shadow = program(PAPER_VERTEX, PAPER_SHADOW, ["position", "normal", "place"]);

  const screenShape = gl.createVertexArray();
  gl.bindVertexArray(screenShape);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const sheetShape = gl.createVertexArray(), corners = gl.createBuffer();
  gl.bindVertexArray(sheetShape);
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  [[3, 0], [3, 12], [2, 24]].forEach(([size, offset], i) => {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, size!, gl.FLOAT, false, FLOATS * 4, offset!);
  });
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const sharper = gl.getExtension("EXT_texture_filter_anisotropic");
  const paint = (texture: WebGLTexture, picture: HTMLCanvasElement) => {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.generateMipmap(gl.TEXTURE_2D);
  };
  const texture = (picture: HTMLCanvasElement) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    if (sharper) gl.texParameterf(gl.TEXTURE_2D, sharper.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    paint(t, picture);
    return t;
  };
  const bind = (unit: number, t: WebGLTexture, at: WebGLUniformLocation) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.uniform1i(at, unit);
  };

  /** Turns the paper's centre line into a strip that also cups slightly across its width. */
  const shape = (sheet: Paper, across: Vec3, wider: boolean) => {
    const line = wider ? [beyond(sheet.points), ...sheet.points] : sheet.points, rows = line.length;
    const data = new Float32Array(rows * (COLUMNS + 1) * FLOATS), order: number[] = [];
    let o = 0;
    for (let i = 0; i < rows; i++) {
      const p = line[i]!, a = line[Math.max(0, i - 1)]!, b = line[Math.min(rows - 1, i + 1)]!;
      const [ux, uy, uz] = [b.x - a.x, b.y - a.y, b.z - a.z], l = Math.hypot(ux, uy, uz) || 1;
      const [cx, cy, cz] = sheet.across(i / (rows - 1), across);
      const [nx, ny, nz] = [(cz * uy - cy * uz) / l, (cx * uz - cz * ux) / l, (cy * ux - cx * uy) / l];
      for (let j = 0; j <= COLUMNS; j++) {
        const q = (j / COLUMNS - 0.5) * (wider ? 1.5 : 1), along = q * sheet.width, cup = -0.34 * q * along, slope = -0.68 * q;
        const depth = wider ? 0.4 : 1; // the shadow lies nearer the wall than the paper does
        data.set([
          p.x + cx * along + nx * cup, p.y + cy * along + ny * cup, (p.z + cz * along + nz * cup) * depth,
          nx - cx * slope, ny - cy * slope, nz - cz * slope, q + 0.5, p.s,
        ], o);
        o += FLOATS;
        if (i === rows - 1 || j === COLUMNS) continue;
        const m = i * (COLUMNS + 1) + j, up = m + COLUMNS + 1;
        order.push(m, m + 1, up, m + 1, up + 1, up);
      }
    }
    gl.bindVertexArray(sheetShape);
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(order), gl.DYNAMIC_DRAW);
    return order.length;
  };
  const drawSheet = ({ paper: s, ink }: Sheet, pose: Pose, asShadow: boolean) => {
    if (s.points.length < 2) return;
    const { use, at } = asShadow ? shadow : paper;
    const count = shape(s, [pose.turn[0]!, -pose.turn[1]!, pose.turn[2]!], asShadow);
    use();
    gl.uniform2f(at("uView"), view.w, view.h);
    gl.uniform3f(at("uEye"), pose.x, pose.y, pose.unit * 6);
    gl.uniform2f(at("uShift"), asShadow ? 10 : 0, asShadow ? 20 : 0);
    gl.uniform4f(at("uSize"), s.width, s.length, s.out, s.torn ? 1 : 0);
    gl.uniform1f(at("uFade"), s.fade);
    if (!asShadow) bind(0, ink, at("uInk"));
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
  };

  return {
    texture,
    paint,
    free: (t: WebGLTexture) => gl.deleteTexture(t),
    resize(w: number, h: number, scale: number) {
      view = { w, h, scale };
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    },
    draw(pose: Pose, screen: WebGLTexture, print: WebGLTexture, sheets: Sheet[]) {
      const { h, scale } = view, { x, y, unit } = pose, { use, at } = machine;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      for (const s of sheets) drawSheet(s, pose, true);

      gl.bindVertexArray(screenShape);
      use();
      gl.uniform2f(at("uCentre"), x * scale, (h - y) * scale);
      gl.uniform1f(at("uUnit"), unit * scale);
      gl.uniformMatrix3fv(at("uTurn"), false, pose.turn);
      gl.uniform2f(at("uLamp"), ...pose.lamp);
      gl.uniform3f(at("uPad"), ...pose.pad);
      bind(0, screen, at("uScreen"));
      bind(1, print, at("uPrint"));
      gl.enable(gl.SCISSOR_TEST); // only the part of the page near the machine
      gl.scissor(Math.floor((x - unit * 1.45) * scale), Math.floor((h - y - unit) * scale), Math.ceil(unit * 2.9 * scale), Math.ceil(unit * 1.75 * scale));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.SCISSOR_TEST);

      for (const s of sheets) drawSheet(s, pose, false);
    },
  };
}

/** A point past the bottom edge, so the shadow has room to fade out. */
function beyond([a, b]: Point[]): Point {
  const k = SHADOW / Math.max(1, b!.s - a!.s);
  return { x: a!.x + (a!.x - b!.x) * k, y: a!.y + (a!.y - b!.y) * k, z: a!.z + (a!.z - b!.z) * k, s: a!.s - SHADOW };
}
