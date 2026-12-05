// WebGL2 renderer: floor, hole, pieces (procedural materials), trigger points, the
// slice line and saw, snap preview, particles.

import { floorVS, floorFS, fillVS, fillFS, colorVS, colorFS, blitVS, blitFS } from './shaders.js';
import { trianglesOf } from './triangulate.js';
import { materialKind } from '../model/constants.js';
import { lerpPt, distance } from '../model/geom.js';

function compile(gl, vs, fs) {
  const sh = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) + '\n' + src);
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    u[info.name] = gl.getUniformLocation(p, info.name);
  }
  return { p, u, a: (name) => gl.getAttribLocation(p, name) };
}

/** shape transform (4x4 column-major) -> mat3 column-major */
const mat3Of = (m) => [m[0], m[1], 0, m[4], m[5], 0, m[12], m[13], 1];

function invert3(m) {
  const [a, b, , c, d, , e, f] = m;
  const det = a * d - b * c;
  const ia = d / det, ib = -b / det, ic = -c / det, id = a / det;
  return [ia, ib, 0, ic, id, 0, -(ia * e + ic * f), -(ib * e + id * f), 1];
}

/** Inner outline of a polygon (inset by w), miters clamped so sharp corners stay sane. */
function insetPoints(pts, w, clockwise) {
  const n = pts.length;
  const sgn = clockwise ? -1 : 1; // left normal is outward for clockwise (y-up)
  return pts.map((p, i) => {
    const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    const d1 = norm2({ x: p.x - a.x, y: p.y - a.y }), d2 = norm2({ x: b.x - p.x, y: b.y - p.y });
    const n1 = { x: -d1.y * sgn, y: d1.x * sgn }, n2 = { x: -d2.y * sgn, y: d2.x * sgn }; // inward
    let m = norm2({ x: n1.x + n2.x, y: n1.y + n2.y });
    const cos = m.x * n1.x + m.y * n1.y;
    // Miter, capped (both signs: an outward rim at a sharp tip must not shoot past it).
    const len = Math.sign(w) * Math.min(Math.abs(w) / Math.max(cos, 0.2), Math.abs(w) * 1.8);
    if (!isFinite(m.x)) m = n1;
    return { x: p.x + m.x * len, y: p.y + m.y * len };
  });
}
function norm2(v) { const l = Math.hypot(v.x, v.y) || 1; return { x: v.x / l, y: v.y / l }; }

/** Is the polygon clockwise in a y-up world (legacy definition)? */
function isCw(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; s += (b.x - a.x) * (b.y + a.y); }
  return s > 0;
}

// Light from the upper right (landscape): shadows fall down-left, which the portrait view
// (world turned 90°) shows as down-right. Both read as "light from above".
const LIGHT = norm2({ x: 0.5, y: 0.8 });

// Floor looks (see FLOOR in shaders.js): style and the two tones.
export const FLOORS = {
  oak: { style: 0, a: [0.47, 0.33, 0.22], b: [0.36, 0.24, 0.15] },
  walnut: { style: 0, a: [0.38, 0.24, 0.17], b: [0.26, 0.15, 0.10] },
  ash: { style: 0, a: [0.50, 0.45, 0.39], b: [0.38, 0.33, 0.28] },
  parquet: { style: 1, a: [0.52, 0.36, 0.22], b: [0.40, 0.26, 0.15] },
  ebony: { style: 1, a: [0.30, 0.20, 0.15], b: [0.19, 0.12, 0.09] },
  concrete: { style: 2, a: [0.50, 0.50, 0.48], b: [0.36, 0.36, 0.35] },
  tiles: { style: 3, a: [0.52, 0.49, 0.44], b: [0.22, 0.25, 0.28] },
  terracotta: { style: 3, a: [0.55, 0.33, 0.23], b: [0.45, 0.27, 0.19] },
};

// Plank woods: pine to start with, the others unlock with stars (see main.js).
export const WOODS = [
  { id: 'pine', name: 'Pine', stars: 0, light: [0.90, 0.71, 0.47], dark: [0.71, 0.48, 0.27], knot: [0.45, 0.28, 0.14], rings: 1, contrast: 0.75 },
  { id: 'cherry', name: 'Cherry', stars: 20, light: [0.82, 0.50, 0.32], dark: [0.62, 0.31, 0.18], knot: [0.36, 0.17, 0.09], rings: 1.2, contrast: 0.65 },
  { id: 'birch', name: 'Birch', stars: 45, light: [0.96, 0.88, 0.72], dark: [0.85, 0.72, 0.54], knot: [0.55, 0.42, 0.28], rings: 0.8, contrast: 0.6 },
  { id: 'walnut', name: 'Walnut', stars: 80, light: [0.60, 0.42, 0.28], dark: [0.38, 0.24, 0.14], knot: [0.20, 0.12, 0.07], rings: 1.4, contrast: 0.7 },
  { id: 'zebrano', name: 'Zebrano', stars: 120, light: [0.90, 0.78, 0.56], dark: [0.38, 0.26, 0.15], knot: [0.25, 0.16, 0.09], rings: 2.1, contrast: 1.0 },
  { id: 'padauk', name: 'Padauk', stars: 170, light: [0.88, 0.40, 0.22], dark: [0.62, 0.20, 0.11], knot: [0.35, 0.10, 0.05], rings: 1.1, contrast: 0.7 },
];

export class Renderer {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, premultipliedAlpha: true, stencil: true });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    this.canvas = canvas;
    this.floor = compile(gl, floorVS, floorFS);
    this.fill = compile(gl, fillVS, fillFS);
    this.color = compile(gl, colorVS, colorFS);
    this.blit = compile(gl, blitVS, blitFS);
    this.quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    this.polyCache = new WeakMap(); // Polygon -> {vbo, ibo, count}
    this.colorBuf = gl.createBuffer();
    this.verts = [];
    this.particles = [];
    this.time = 0;
    this.completeGlow = 0;
    this.floorLook = 'oak';
    this.wood = 'pine';
  }

  resize(cssW, cssH, dpr) {
    const w = Math.round(cssW * dpr), h = Math.round(cssH * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  polyBuffers(poly) {
    let b = this.polyCache.get(poly);
    if (!b) {
      const gl = this.gl;
      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(poly.edge.flatMap((p) => [p.x, p.y])), gl.STATIC_DRAW);
      const idx = trianglesOf(poly);
      const ibo = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
      b = { vbo, ibo, count: idx.length };
      this.polyCache.set(poly, b);
    }
    return b;
  }

  drawFill(shape, kind, { offset = [0, 0], color = [0, 0, 0, 0], glow = 0, seed = 0, alpha = 1 } = {}) {
    const gl = this.gl, f = this.fill;
    const b = this.polyBuffers(shape.woe);
    gl.useProgram(f.p);
    gl.uniformMatrix3fv(f.u.u_model, false, mat3Of(shape.transform));
    gl.uniform2fv(f.u.u_offset, offset);
    gl.uniform1i(f.u.u_kind, kind);
    gl.uniform1f(f.u.u_seed, seed);
    gl.uniform4fv(f.u.u_color, color);
    gl.uniform1f(f.u.u_glow, glow);
    gl.uniform1f(f.u.u_alpha, alpha);
    gl.bindBuffer(gl.ARRAY_BUFFER, b.vbo);
    const loc = f.a('a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b.ibo);
    gl.drawElements(gl.TRIANGLES, b.count, gl.UNSIGNED_SHORT, 0);
  }

  // ---- coloured triangle batch ----

  tri(p, c, uvm = [0, 0, 0]) { this.verts.push(p.x, p.y, c[0], c[1], c[2], c[3], uvm[0], uvm[1], uvm[2]); }
  quad4(a, b, c, d, ca, cb = ca, cc = cb, cd = ca) {
    this.tri(a, ca); this.tri(b, cb); this.tri(c, cc);
    this.tri(a, ca); this.tri(c, cc); this.tri(d, cd);
  }
  disc(p, r, c, mode = 1) {
    const q = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
    for (const [u, v] of q) this.tri({ x: p.x + u * r, y: p.y + v * r }, c, [u, v, mode]);
  }
  line(a, b, w, c) {
    const d = norm2({ x: b.x - a.x, y: b.y - a.y });
    const n = { x: -d.y * w / 2, y: d.x * w / 2 };
    this.quad4({ x: a.x + n.x, y: a.y + n.y }, { x: b.x + n.x, y: b.y + n.y }, { x: b.x - n.x, y: b.y - n.y }, { x: a.x - n.x, y: a.y - n.y }, c);
  }
  dashed(a, b, w, dash, c, phase = 0) {
    const L = distance(a, b);
    for (let s = -((phase % (2 * dash)) + 2 * dash); s < L; s += 2 * dash) {
      const t0 = Math.max(0, s) / L, t1 = Math.min(L, s + dash) / L;
      if (t1 > t0) this.line(lerpPt(a, b, t0), lerpPt(a, b, t1), w, c);
    }
  }
  flush() {
    if (!this.verts.length) return;
    const gl = this.gl, c = this.color;
    gl.useProgram(c.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colorBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.verts), gl.STREAM_DRAW);
    const stride = 9 * 4;
    const set = (name, size, off) => {
      const l = c.a(name);
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, size, gl.FLOAT, false, stride, off * 4);
    };
    set('a_pos', 2, 0);
    set('a_color', 4, 2);
    set('a_uvm', 3, 6);
    gl.drawArrays(gl.TRIANGLES, 0, this.verts.length / 9);
    this.verts.length = 0;
  }

  /** Bevel on a piece: lit edges along the light, shaded opposite; dark outline. */
  bevel(shape, w, alpha = 1) {
    const pts = shape.vertices;
    const cw = isCw(pts);
    const inner = insetPoints(pts, w, cw);
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const d = norm2({ x: pts[j].x - pts[i].x, y: pts[j].y - pts[i].y });
      const out = cw ? { x: -d.y, y: d.x } : { x: d.y, y: -d.x };
      const lit = out.x * LIGHT.x + out.y * LIGHT.y;
      const col = lit > 0 ? [1, 0.93, 0.8, 0.45 * lit * alpha] : [0.12, 0.06, 0.02, -0.5 * lit * alpha];
      const fade = [col[0], col[1], col[2], 0];
      this.quad4(pts[i], pts[j], inner[j], inner[i], col, col, fade, fade);
    }
    for (let i = 0; i < n; i++) this.line(pts[i], pts[(i + 1) % n], w * 0.35, [0.2, 0.11, 0.05, 0.85 * alpha]);
    for (let i = 0; i < n; i++) this.disc(pts[i], w * 0.175, [0.2, 0.11, 0.05, 0.85]);
  }

  /** Shadow the floor casts into the hole, along its rim. */
  holeRim(hole, w) {
    const pts = hole.vertices;
    const cw = isCw(pts);
    const inner = insetPoints(pts, w, cw);
    const n = pts.length;
    // Edges facing away from the light cast a deeper shadow into the hole. Each corner takes
    // the mean of its two edges and each edge blends into it near its ends, so two shadows
    // of different depth meet without a seam (a hard miter line read as a cut at corners).
    const ks = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const d = norm2({ x: pts[j].x - pts[i].x, y: pts[j].y - pts[i].y });
      const out = cw ? { x: -d.y, y: d.x } : { x: d.y, y: -d.x };
      ks.push(0.45 + 0.35 * Math.max(0, -(out.x * LIGHT.x + out.y * LIGHT.y)) + 0.2);
    }
    const kc = ks.map((k, i) => (k + ks[(i - 1 + n) % n]) / 2); // at corner i
    const shade = (k) => [0.03, 0.02, 0.01, k], f = [0.03, 0.02, 0.01, 0];
    const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    // Where the floor juts into the hole (a reflex corner of the hole), the shadow wraps round
    // the tip in a fan: each edge's shadow ends square there instead of at a miter line.
    const sgn = cw ? -1 : 1;
    const nIn = (i) => { const j = (i + 1) % n, d = norm2({ x: pts[j].x - pts[i].x, y: pts[j].y - pts[i].y }); return { x: -d.y * sgn, y: d.x * sgn }; };
    const normals = pts.map((_, i) => nIn(i)); // of edge i (i -> i+1), into the hole
    const reflex = pts.map((_, i) => {
      const n1 = normals[(i - 1 + n) % n], d2 = norm2({ x: pts[(i + 1) % n].x - pts[i].x, y: pts[(i + 1) % n].y - pts[i].y });
      return n1.x * d2.x + n1.y * d2.y < -1e-6;
    });
    const off = (p, nv) => ({ x: p.x + nv.x * w, y: p.y + nv.y * w });
    for (let i = 0; i < n; i++) {
      if (!reflex[i]) continue;
      const A = pts[i], n1 = normals[(i - 1 + n) % n], n2 = normals[i];
      let a1 = Math.atan2(n1.y, n1.x), a2 = Math.atan2(n2.y, n2.x), da = a2 - a1;
      while (da > Math.PI) da -= 2 * Math.PI;
      while (da < -Math.PI) da += 2 * Math.PI;
      const steps = Math.max(2, Math.ceil(Math.abs(da) / 0.2)), c = shade(kc[i]);
      for (let k = 0; k < steps; k++) {
        const t0 = a1 + da * k / steps, t1 = a1 + da * (k + 1) / steps;
        this.tri(A, c); this.tri({ x: A.x + Math.cos(t0) * w, y: A.y + Math.sin(t0) * w }, f); this.tri({ x: A.x + Math.cos(t1) * w, y: A.y + Math.sin(t1) * w }, f);
      }
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, A = pts[i], B = pts[j];
      const a = reflex[i] ? off(A, normals[i]) : inner[i], b = reflex[j] ? off(B, normals[i]) : inner[j];
      const t = Math.min(0.35, (w * 2) / (Math.hypot(B.x - A.x, B.y - A.y) || 1));
      const A1 = lerp(A, B, t), B1 = lerp(A, B, 1 - t), a1 = lerp(a, b, t), b1 = lerp(a, b, 1 - t);
      const ce = shade(ks[i]);
      this.quad4(A, A1, a1, a, shade(kc[i]), ce, f, f);
      this.quad4(A1, B1, b1, a1, ce, ce, f, f);
      this.quad4(B1, B, b, b1, ce, shade(kc[j]), f, f);
    }
    // Splintered board ends: a pale broken edge on the floor side.
    const outer = insetPoints(pts, -w * 0.12, cw);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const c = [0.72, 0.56, 0.38, 0.35], f = [0.72, 0.56, 0.38, 0.0];
      this.quad4(pts[i], pts[j], outer[j], outer[i], c, c, f, f);
    }
  }

  spawn(p, n, { speed = 1.5, life = 0.6, size = 0.06, color = [0.9, 0.75, 0.5, 1], up = 0, spread = Math.PI * 2, dir = 0, gravity = -3 } = {}) {
    if (this.reducedMotion) n = Math.ceil(n / 4);
    for (let i = 0; i < n; i++) {
      const a = dir + (Math.random() - 0.5) * spread;
      const s = speed * (0.3 + Math.random() * 0.7);
      this.particles.push({
        p: { x: p.x, y: p.y }, v: { x: Math.cos(a) * s, y: Math.sin(a) * s + up },
        life: life * (0.6 + Math.random() * 0.4), age: 0, size: size * (0.6 + Math.random() * 0.8), color, gravity,
      });
    }
  }

  /** React to level events (particles, glow). */
  onEvents(level, events, cam) {
    for (const e of events) {
      if (e === 'EndSlice') {
        // chips from the cut, handled while sawing; a small puff at the end
      } else if (e === 'Snapped') {
        const s = [...level.shapes.values()].at(-1);
        if (s) {
          for (const v of s.vertices) this.spawn(v, 4, { speed: 0.8, life: 0.45, size: 0.05, color: [0.85, 0.8, 0.7, 0.6], gravity: 0 });
          (this.pop ??= new Map()).set(s.id, 0);
        }
      } else if (e === 'Completed') {
        this.completeGlow = 1;
        const h = level.puzzleMerged;
        for (const v of h.triggerPoints) {
          this.spawn(v, 10, { speed: 2.5, life: 1.2, size: 0.08, color: [1, 0.85, 0.35, 1], up: 1.5, gravity: -2 });
        }
        this.spawn(h.cg, 40, { speed: 4, life: 1.5, size: 0.1, color: [1, 0.95, 0.7, 1], up: 2, gravity: -3 });
        this.nails = nailsFor([...level.shapes.values()]).map((p, i) => ({ p, at: 0.2 + i * 0.12, down: false }));
        this.nailT = 0;
      }
    }
  }

  /**
   * Draws one frame.
   * level, cam: Camera, view: input highlights, dt: seconds, opts: {touch: bool}
   */
  frame(level, cam, view, dt, opts = {}) {
    const gl = this.gl;
    this.time += dt;
    const W = this.canvas.width, H = this.canvas.height;
    gl.viewport(0, 0, W, H);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.stencilMask(0xff);
    gl.clearStencil(0);
    gl.clear(gl.STENCIL_BUFFER_BIT);
    const viewM = cam.clipMatrix();
    const px = cam.worldLen(1);

    // Floor: the procedural shader is costly per pixel, so it is drawn into a texture
    // only when the view or the look changes, and copied to the screen every frame.
    const fkey = `${W}x${H}|${this.floorLook}|${Array.from(viewM, (v) => v.toFixed(5)).join(',')}`;
    if (fkey !== this.floorKey) {
      this.floorKey = fkey;
      this.ensureFloorTarget(W, H);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.floorFB.fb);
      this.drawFloor(cam, viewM, px);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    gl.disable(gl.BLEND);
    gl.useProgram(this.blit.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.floorFB.tex);
    gl.uniform1i(this.blit.u.u_tex, 0);
    this.fullscreen(this.blit);
    gl.enable(gl.BLEND);

    gl.useProgram(this.fill.p);
    gl.uniformMatrix3fv(this.fill.u.u_view, false, viewM);
    const wd = WOODS.find((w) => w.id === this.wood) ?? WOODS[0];
    gl.uniform3fv(this.fill.u.u_woodLight, wd.light);
    gl.uniform3fv(this.fill.u.u_woodDark, wd.dark);
    gl.uniform3fv(this.fill.u.u_woodKnot, wd.knot);
    gl.uniform1f(this.fill.u.u_woodRings, wd.rings);
    gl.uniform1f(this.fill.u.u_woodContrast, wd.contrast);
    gl.useProgram(this.color.p);
    gl.uniformMatrix3fv(this.color.u.u_view, false, viewM);

    // Hole
    const hole = level.puzzleMerged;
    this.completeGlow = Math.max(0, this.completeGlow - dt * 0.6);
    if (!level.noHole) {
      this.drawFill(hole, 1, { glow: level.completed ? 0.08 + 0.25 * this.completeGlow : 0 });
      this.holeRim(hole, 0.35);
      this.flush();
    }

    // Snap preview (desktop drag): ghost of where the piece would land.
    if (view.snap && view.active) {
      const src = level.get(view.snap.sourceShape), tgt = level.get(view.snap.targetShape);
      if (src && tgt) {
        const ghost = level.snapper.calcSnappedShape(view.snap, src, tgt);
        this.drawFill(ghost, 2, { color: [1, 0.9, 0.6, 0.18] });
        this.ghost = ghost; // outlined again on top of the pieces below
      }
    }

    // Pieces, bottom to top: shadow, wood, bevel.
    const slicing = level.activities.find((a) => a.kind === 'slicing');
    // A held piece lifts off the floor: eases up a little larger, its shadow further off.
    // Pieces lying on the floor cast shadows only onto the floor: all their shadows go
    // down first, then the pieces. A lifted piece is above the rest, so it (shadow and
    // all) is drawn last, over its neighbours.
    this.lift ??= new Map();
    const resting = [], raised = [];
    for (const s of level.shapes.values()) {
      const target = view.lifted === s.id ? 1 : 0;
      const cur = this.lift.get(s.id) ?? 0;
      const l = cur + (target - cur) * Math.min(1, dt * 14);
      if (l < 0.001 && target === 0) this.lift.delete(s.id); else this.lift.set(s.id, l);
      // Snapped: a little thunk (squash and settle).
      let k = 1 + 0.05 * l;
      const pt = this.pop?.get(s.id);
      if (pt != null && this.reducedMotion) this.pop.delete(s.id);
      else if (pt != null) {
        const t = pt + dt;
        if (t > 0.5) this.pop.delete(s.id); else this.pop.set(s.id, t);
        k *= 1 - 0.03 * Math.exp(-t * 9) * Math.cos(t * 28);
      }
      const d = k !== 1 ? s.resize(k) : s;
      (l > 0.02 ? raised : resting).push([s, d, l]);
    }
    // A shadow is two layers (a far, darker one and a near, soft one). Layer: 0, 1 or both.
    // Opt-in settings (Settings > Try new things): the held piece see-through, down to
    // heldOpacity as it lifts; and the hole's edge drawn over it.
    const see = (l) => 1 - (1 - (this.heldOpacity ?? 1)) * l;
    const shadow = ([, d, l], layer = -1) => {
      const off = [-(0.06 + 0.16 * l), -0.09 - 0.24 * l]; // away from LIGHT
      const k = see(l); // a see-through piece casts a lighter shadow
      if (layer !== 1) this.drawFill(d, 2, { offset: off, color: [0, 0, 0, (0.38 - 0.12 * l) * k] });
      if (layer !== 0) this.drawFill(d, 2, { offset: [off[0] * 0.5, off[1] * 0.5], color: [0, 0, 0, 0.15 * k] });
    };
    // Resting shadows: each layer darkens a pixel at most once (a stencil bit per layer),
    // so where shadows overlap they stay the plain shadow colour instead of stacking.
    const restingShadows = () => {
      gl.enable(gl.STENCIL_TEST);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
      for (const [layer, bit] of [[0, 1], [1, 2]]) {
        gl.stencilMask(bit);
        gl.stencilFunc(gl.NOTEQUAL, bit, bit); // pass where this layer has not drawn yet
        for (const r of resting) shadow(r, layer);
      }
      gl.disable(gl.STENCIL_TEST);
      gl.stencilMask(0xff);
    };
    const piece = ([s, d, l]) => {
      const kind = materialKind(s.material) === 'hole' ? 1 : 0;
      const glow = level.completed ? 0.04 + 0.22 * this.completeGlow : 0;
      const hov = view.hover?.shapeId === s.id ? 0.07 : 0;
      const a = see(l);
      this.drawFill(d, kind, { seed: 0.37, glow, color: [1, 0.95, 0.85, 0.08 * l + hov], alpha: a });
      this.bevel(d, 0.1, a);
      this.flush();
    };
    restingShadows();
    resting.forEach(piece);
    for (const r of raised) { shadow(r); piece(r); }
    // The hole's edge over a held piece, fading in as it lifts.
    const held = raised.reduce((m, [, , l]) => Math.max(m, l), 0);
    if (this.holeOutline && held > 0.02 && !level.noHole && !level.completed) {
      const g = level.puzzleMerged.vertices;
      for (let i = 0; i < g.length; i++) this.line(g[i], g[(i + 1) % g.length], Math.max(0.025, px * 1.6), [1, 0.97, 0.9, 0.6 * held]);
      this.flush();
    }

    // Nails, hammered in one by one when the floor is fixed.
    if (this.nails?.length && level.completed) {
      this.nailT += dt;
      const r = Math.max(0.08, px * 6);
      for (const n of this.nails) {
        const t = this.nailT - n.at;
        if (t < 0) continue;
        if (!n.down) {
          n.down = true;
          this.onNail?.(this.nails.indexOf(n));
          this.spawn(n.p, 5, { speed: 0.9, life: 0.35, size: 0.035, color: [0.9, 0.85, 0.75, 0.7], gravity: 0 });
        }
        const k = 1 + 0.5 * Math.exp(-t * 18); // lands big, settles
        this.disc({ x: n.p.x - r * 0.25, y: n.p.y - r * 0.3 }, r * 1.6 * k, [0, 0, 0, 0.35], 2);
        this.disc(n.p, r * k, [0.42, 0.42, 0.44, 1], 1);
        this.disc({ x: n.p.x + r * 0.22, y: n.p.y + r * 0.25 }, r * 0.45 * k, [0.85, 0.86, 0.9, 0.9], 1);
      }
      this.flush();
    }

    // Snap ghost outline above the pieces (the held piece covers its fill).
    if (this.ghost) {
      const g = this.ghost.vertices;
      for (let i = 0; i < g.length; i++) this.dashed(g[i], g[(i + 1) % g.length], Math.max(0.04, px * 2.5), 0.14, [1, 0.92, 0.6, 0.9], this.time * 0.4);
      this.ghost = null;
      this.flush();
    }

    // Saw cut in progress: kerf behind the blade, sawdust off the blade.
    if (slicing) {
      const pos = slicing.pos ?? slicing.from;
      this.line(slicing.from, pos, 0.07, [0.15, 0.08, 0.03, 0.9]);
      this.dashed(pos, slicing.to, 0.04, 0.16, [0.2, 0.1, 0.04, 0.6]);
      this.disc(pos, 0.35, [1, 0.8, 0.45, 0.5], 2);
      const d = norm2({ x: slicing.to.x - slicing.from.x, y: slicing.to.y - slicing.from.y });
      this.spawn(pos, 2, { speed: 1.6, life: 0.5, size: 0.045, color: [0.95, 0.82, 0.58, 1], dir: Math.atan2(d.x, -d.y), spread: Math.PI * 1.6, gravity: -4 });
    }

    // Trigger points and the planned cut.
    // (boldDots, a setting: larger, opaque dots with a dark ring, easier to see on light wood)
    const tpR = Math.max(0.07, px * (opts.touch ? 5 : 4)) * (this.boldDots ? 1.45 : 1);
    const sl = view.slicing;
    for (const s of level.shapes.values()) {
      const active = view.active === s.id;
      if (level.completed) break; // a fixed floor: no more dots
      s.triggerPoints.forEach((p, i) => {
        if (!s.canSliceFrom(i)) return;
        let c = [1, 0.97, 0.88, this.boldDots ? 0.95 : active ? 0.75 : 0.42];
        let r = tpR;
        if (view.hover?.tp && view.hover.tp.shapeId === s.id && view.hover.tp.index === i) { c = [1, 0.88, 0.45, 1]; r = tpR * 1.6; }
        if (sl && sl.shapeId === s.id) {
          if (i === sl.from) { c = [1, 0.85, 0.3, 1]; r = tpR * 1.6; }
          else if (i === sl.to) { c = [1, 0.85, 0.3, 1]; r = tpR * 1.4; }
          else if (s.canSlice(sl.from, i)) c = [1, 0.95, 0.8, 0.8];
          else c = [1, 1, 1, 0.2];
        }
        this.disc(p, r * 1.8, [0.1, 0.05, 0.02, c[3] * (this.boldDots ? 0.7 : 0.25)], 2);
        this.disc(p, r, c, 1);
      });
    }
    if (sl && !slicing) {
      const s = level.get(sl.shapeId);
      if (s && sl.from != null) {
        const a = s.triggerPoints[sl.from];
        if (sl.to != null) {
          const b = s.triggerPoints[sl.to];
          this.disc(b, tpR * 4, [1, 0.8, 0.35, 0.35], 2);
          this.dashed(a, b, Math.max(0.05, px * 3), 0.17, [1, 0.88, 0.45, 0.95], this.time * 0.6);
        } else if (sl.finger) {
          this.dashed(a, sl.finger, Math.max(0.035, px * 2), 0.12, [1, 1, 1, 0.45], this.time * 0.6);
        }
        this.disc(a, tpR * 4, [1, 0.8, 0.35, 0.4], 2);
      }
    }

    // Particles
    for (const q of this.particles) {
      q.age += dt;
      q.v.y += q.gravity * dt;
      q.p.x += q.v.x * dt;
      q.p.y += q.v.y * dt;
      const k = 1 - q.age / q.life;
      if (k > 0) this.disc(q.p, q.size, [q.color[0], q.color[1], q.color[2], q.color[3] * Math.min(1, k * 2)], 1);
    }
    this.particles = this.particles.filter((q) => q.age < q.life);

    // Turn handle: a knob beside the last touched piece, on a thin arm from its centre.
    if (view.handle) {
      const { pos, center, active } = view.handle;
      const r = Math.max(0.2, px * 16);
      this.line(center, pos, Math.max(0.02, px * 1.5), [1, 0.97, 0.9, active ? 0.5 : 0.28]);
      this.disc(center, r * 0.3, [1, 0.97, 0.9, 0.5], 1);
      this.disc(pos, r * 1.7, [0.05, 0.03, 0.02, 0.3], 2);
      this.disc(pos, r, active ? [1, 0.85, 0.4, 1] : [1, 0.97, 0.9, 0.92], 1);
      // two little arrow heads around the knob: "turn me"
      const a0 = Math.atan2(pos.y - center.y, pos.x - center.x);
      for (const sgn of [1, -1]) {
        for (let k = 0; k < 4; k++) {
          const a = a0 + sgn * (0.75 + k * 0.12) * Math.PI / 2;
          const q = { x: pos.x + Math.cos(a) * r * 0.62, y: pos.y + Math.sin(a) * r * 0.62 };
          this.disc(q, r * (0.16 - k * 0.025), [0.3, 0.2, 0.12, 0.95], 1);
        }
      }
      this.flush();
    }

    if (opts.coach) this.coach(opts.coach, px);

    // Level start: fade in from the dark.
    if (this.fade > 0) {
      this.fade = Math.max(0, this.fade - dt * 2.5);
      const [a, b, c, d] = [[0, 0], [cam.view.width, 0], [cam.view.width, cam.view.height], [0, cam.view.height]]
        .map(([x, y]) => cam.toWorld({ x, y }));
      this.quad4(a, b, c, d, [0.08, 0.06, 0.05, this.fade * this.fade]);
    }
    this.flush();
  }

  /** The coach's demonstration: target outline, ghost piece, planned cut, fingers. */
  coach(c, px) {
    const a = c.a;
    if (a <= 0) return;
    this.flush();
    const outline = (shape, w, col, phase) => {
      const g = shape.vertices;
      for (let i = 0; i < g.length; i++) this.dashed(g[i], g[(i + 1) % g.length], w, 0.14, col, phase);
    };
    if (c.target) outline(c.target, Math.max(0.03, px * 2), [1, 1, 1, 0.45 * a], this.time * 0.4);
    if (c.piece) {
      this.drawFill(c.piece, 2, { color: [1, 0.96, 0.86, 0.3 * a] });
      outline(c.piece, Math.max(0.035, px * 2.2), [1, 0.96, 0.86, 0.7 * a], 0);
    }
    if (c.cut) {
      this.dashed(c.cut.from, c.cut.full, Math.max(0.03, px * 2), 0.12, [1, 1, 1, 0.3 * a], 0);
      if (c.cut.to) this.line(c.cut.from, c.cut.to, Math.max(0.05, px * 3.5), [1, 0.88, 0.45, 0.9 * a]);
    }
    if (c.handle) {
      const r = Math.max(0.2, px * 16);
      this.line(c.handle.center, c.handle.pos, Math.max(0.02, px * 1.5), [1, 0.97, 0.9, 0.35 * a]);
      this.disc(c.handle.pos, r, [1, 0.85, 0.4, 0.8 * a], 1);
    }
    for (const f of c.fingers) {
      const r = px * (f.down ? 15 : 19);
      this.disc(f.p, r * 1.9, [0.05, 0.03, 0.02, 0.22 * a], 2);
      this.disc(f.p, r, [1, 1, 1, (f.down ? 0.75 : 0.45) * a], 1);
      this.disc(f.p, r * 0.62, [0.25, 0.2, 0.16, (f.down ? 0.45 : 0.25) * a], 1);
      if (f.alt) this.disc({ x: f.p.x + r * 0.75, y: f.p.y + r * 0.75 }, r * 0.42, [1, 0.6, 0.2, 0.95 * a], 1);
    }
    this.flush();
  }

  fullscreen(prog) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    const qa = prog.a('a_pos');
    gl.enableVertexAttribArray(qa);
    gl.vertexAttribPointer(qa, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  ensureFloorTarget(W, H) {
    const gl = this.gl;
    if (this.floorFB && this.floorFB.w === W && this.floorFB.h === H) return;
    if (this.floorFB) { gl.deleteTexture(this.floorFB.tex); gl.deleteFramebuffer(this.floorFB.fb); }
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.floorFB = { tex, fb, w: W, h: H };
  }

  drawFloor(cam, viewM, px) {
    const gl = this.gl, fl = this.floor;
    gl.disable(gl.BLEND);
    gl.useProgram(fl.p);
    gl.uniformMatrix3fv(fl.u.u_inv, false, invert3(viewM));
    gl.uniform2f(fl.u.u_vignetteCenter, cam.center.x, cam.center.y);
    const extent = Math.max(cam.view.width, cam.view.height) * px / 2;
    gl.uniform1f(fl.u.u_vignetteScale, 1 / extent);
    const look = FLOORS[this.floorLook] ?? FLOORS.oak;
    gl.uniform1i(fl.u.u_style, look.style);
    gl.uniform3fv(fl.u.u_tintA, look.a);
    gl.uniform3fv(fl.u.u_tintB, look.b);
    this.fullscreen(fl);
    gl.enable(gl.BLEND);
  }

  /** Something is still animating on its own (particles, fades, settling pieces, nails). */
  get busy() {
    return this.particles.length > 0 || this.fade > 0 || this.completeGlow > 0.001
      || [...(this.lift?.values() ?? [])].some((l) => l > 0.001) || (this.pop?.size ?? 0) > 0
      || (this.nails?.length > 0 && this.nailT < this.nails.at(-1).at + 0.6);
  }

  fadeIn() { this.fade = 1; this.particles = []; this.completeGlow = 0; this.lift?.clear(); this.nails = null; }
}

/** Where to nail each piece down: two well-apart corners per piece, a little inside. */
function nailsFor(pieces) {
  const out = [];
  for (const s of pieces) {
    const cg = s.cg, v = s.vertices;
    let best = [0, 0], bd = -1;
    for (let i = 0; i < v.length; i++) {
      for (let j = i + 1; j < v.length; j++) {
        const d = distance(v[i], v[j]);
        if (d > bd) { bd = d; best = [i, j]; }
      }
    }
    for (const i of best) {
      const p = v[i], dx = cg.x - p.x, dy = cg.y - p.y, L = Math.hypot(dx, dy) || 1;
      const inset = Math.min(0.35, L * 0.35);
      out.push({ x: p.x + dx / L * inset, y: p.y + dy / L * inset });
    }
  }
  // Hammer them in an order that walks around the floor rather than piece by piece.
  const c = out.reduce((a, p) => ({ x: a.x + p.x / out.length, y: a.y + p.y / out.length }), { x: 0, y: 0 });
  return out.sort((a, b) => Math.atan2(a.y - c.y, a.x - c.x) - Math.atan2(b.y - c.y, b.x - c.x));
}
