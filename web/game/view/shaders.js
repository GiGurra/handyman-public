// GLSL (WebGL2, ES 3.00). All materials are procedural: no textures.

const NOISE = /* glsl */ `
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; }
  return s;
}
`;

// The plank: grain runs along local x, rings warped by noise, the odd knot. The species
// (colours, ring density, contrast) comes from uniforms: see WOODS in render.js.
const WOOD = /* glsl */ `
uniform vec3 u_woodLight, u_woodDark, u_woodKnot;
uniform float u_woodRings, u_woodContrast;
vec3 wood(vec2 p, float seed) {
  p += vec2(seed * 13.7, seed * 5.3);
  float warp = fbm(p * vec2(0.35, 1.6)) * 1.6;
  float rings = p.y * 3.2 * u_woodRings + warp;
  // knots: a few soft blobs bending the rings around them
  vec2 kc = floor(p / vec2(3.5, 2.2));
  vec2 kp = (kc + vec2(hash12(kc + seed), hash12(kc + seed + 7.0))) * vec2(3.5, 2.2);
  vec2 kd = (p - kp) * vec2(1.0, 2.2);
  float kr = length(kd);
  float knot = hash12(kc + 3.1 + seed) > 0.55 ? exp(-kr * kr * 9.0) : 0.0;
  rings += knot * 2.5 + 0.6 * knot * sin(atan(kd.y, kd.x) * 2.0);
  float band = 0.5 + 0.5 * sin(rings * 6.2831);
  band = pow(band, 2.5);
  float fiber = vnoise(p * vec2(1.2, 40.0)) * 0.5 + vnoise(p * vec2(0.6, 90.0)) * 0.5;
  vec3 c = mix(u_woodLight, u_woodDark, band * u_woodContrast + fiber * 0.18);
  c = mix(c, u_woodKnot, knot * 0.85);
  c *= 0.93 + 0.12 * fbm(p * 0.5);
  return c;
}
`;

// Floors, one look per chapter (u_style): 0 boards, 1 herringbone parquet, 2 workshop
// concrete, 3 tiles. u_tintA/u_tintB: the light and dark tone of the wood or stone.
const FLOOR = /* glsl */ `
uniform int u_style;
uniform vec3 u_tintA, u_tintB;

// Wood grain of one plank in plank-local coords (x along the plank).
vec3 plankWood(vec2 lp, float id) {
  float warp = fbm(lp * vec2(0.3, 2.0)) * 1.4;
  float band = pow(0.5 + 0.5 * sin((lp.y * 4.0 + warp) * 6.2831), 3.0);
  float fiber = vnoise(lp * vec2(1.0, 50.0));
  vec3 c = mix(u_tintA, u_tintB, band * 0.6 + fiber * 0.2);
  return c * (0.82 + 0.3 * id);
}

vec3 herringbone(vec2 w) {
  const float N = 4.0, W = 0.42;
  vec2 uv = mat2(0.7071, 0.7071, -0.7071, 0.7071) * w / W;
  vec2 q = floor(uv), f = fract(uv);
  float s = mod(q.x + q.y, 2.0 * N);
  bool horiz = s < N;
  float along = horiz ? s + f.x : s - N + f.y;     // 0..N along the plank
  float across = horiz ? f.y : f.x;               // 0..1 across it
  vec2 pid = horiz ? vec2(q.y, q.x - s) : vec2(q.x + 100.0, q.y - (s - N));
  float id = hash12(pid);
  vec3 c = plankWood(vec2(along * W, across * W) + pid * 3.1, id);
  float gap = smoothstep(0.0, 0.05, across) * smoothstep(0.0, 0.05, 1.0 - across)
            * smoothstep(0.0, 0.04, along) * smoothstep(0.0, 0.04, N - along);
  return c * mix(0.4, 1.0, gap);
}

vec3 concrete(vec2 w) {
  float n = fbm(w * 0.6) * 0.6 + fbm(w * 3.0) * 0.4;
  vec3 c = mix(u_tintB, u_tintA, n);
  float speck = step(0.93, hash12(floor(w * 40.0)));
  c *= 1.0 - 0.18 * speck;
  c *= 1.0 - 0.12 * smoothstep(0.55, 0.8, fbm(w * 0.25 + 4.0)); // old stains
  // expansion joints every 4 units
  vec2 g = abs(fract(w / 4.0 + 0.5) - 0.5) * 4.0;
  float joint = smoothstep(0.03, 0.06, min(g.x, g.y));
  c *= mix(0.62, 1.0, joint);
  // sawdust drifts
  float dust = smoothstep(0.62, 0.8, fbm(w * 0.9 + 11.0)) * vnoise(w * 30.0);
  return mix(c, vec3(0.80, 0.66, 0.45), dust * 0.35);
}

vec3 tiles(vec2 w) {
  const float T = 1.5;
  vec2 q = floor(w / T), f = fract(w / T);
  float chk = mod(q.x + q.y, 2.0);
  float vein = fbm(w * vec2(1.2, 3.0) + q * 7.0);
  vec3 c = mix(u_tintA, u_tintB, chk) * (0.9 + 0.2 * vein);
  c *= 0.95 + 0.1 * hash12(q);
  float grout = smoothstep(0.0, 0.025, f.x) * smoothstep(0.0, 0.025, 1.0 - f.x) * smoothstep(0.0, 0.025, f.y) * smoothstep(0.0, 0.025, 1.0 - f.y);
  return mix(vec3(0.22, 0.2, 0.18), c, grout);
}

vec3 floorColor(vec2 w) {
  if (u_style == 1) return herringbone(w);
  if (u_style == 2) return concrete(w);
  if (u_style == 3) return tiles(w);
  float BW = 0.9;
  float row = floor(w.y / BW);
  float fy = fract(w.y / BW);
  float len = 3.0 + 3.0 * hash12(vec2(row, 3.0));
  float x = w.x + hash12(vec2(row, 1.0)) * 7.0;
  float seg = floor(x / len);
  float fx = fract(x / len);
  float id = hash12(vec2(row, seg));
  vec2 lp = vec2(x - seg * len, fy * BW) + vec2(id * 31.0, row * 7.0);
  float warp = fbm(lp * vec2(0.3, 2.0)) * 1.4;
  float band = pow(0.5 + 0.5 * sin((lp.y * 4.0 + warp) * 6.2831), 3.0);
  float fiber = vnoise(lp * vec2(1.0, 50.0));
  vec3 c = mix(u_tintA, u_tintB, band * 0.6 + fiber * 0.2);
  c *= 0.82 + 0.3 * id;
  float gapY = smoothstep(0.0, 0.035, fy) * smoothstep(0.0, 0.035, 1.0 - fy);
  float gapX = smoothstep(0.0, 0.012, fx) * smoothstep(0.0, 0.012, 1.0 - fx);
  c *= mix(0.35, 1.0, gapY * gapX);
  // edge wear: boards lighter at their top edge, darker at the bottom
  c *= 1.0 + 0.06 * smoothstep(0.85, 1.0, fy) - 0.08 * smoothstep(0.15, 0.0, fy);
  // nails near the board ends
  vec2 nail1 = vec2(0.12, 0.5), nail2 = vec2(len - 0.12, 0.5);
  vec2 q = vec2(x - seg * len, fy * BW / BW);
  float n = min(length((q - nail1) * vec2(1.0, BW)), length((q - nail2) * vec2(1.0, BW)));
  c = mix(c, vec3(0.16, 0.14, 0.13), smoothstep(0.035, 0.02, n));
  return c;
}
`;

// The hole: dark earth, pebbles, fading darker away from the light.
const DIRT = /* glsl */ `
vec3 dirt(vec2 w) {
  float n = fbm(w * 1.3);
  vec3 c = mix(vec3(0.17, 0.12, 0.09), vec3(0.27, 0.20, 0.14), n);
  vec2 cell = floor(w * 3.0);
  vec2 f = fract(w * 3.0) - 0.5;
  vec2 o = vec2(hash12(cell), hash12(cell + 5.0)) - 0.5;
  float r = 0.12 + 0.15 * hash12(cell + 9.0);
  float d = length(f - o * 0.5);
  float pebble = smoothstep(r, r - 0.05, d) * step(0.7, hash12(cell + 2.0));
  vec3 pc = vec3(0.24, 0.20, 0.16) * (0.6 + 0.5 * hash12(cell + 4.0));
  pc *= 0.75 + 0.5 * clamp(dot(normalize(vec3(f - o * 0.5, 0.25)), normalize(vec3(0.4, 0.5, 0.8))), 0.0, 1.0);
  c = mix(c, pc, pebble);
  c *= 0.85 + 0.25 * vnoise(w * 9.0);
  return c;
}
`;

export const floorVS = /* glsl */ `#version 300 es
in vec2 a_pos;
uniform mat3 u_inv; // clip -> world
out vec2 v_world;
void main() {
  v_world = (u_inv * vec3(a_pos, 1.0)).xy;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

export const floorFS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_world;
uniform vec2 u_vignetteCenter;
uniform float u_vignetteScale;
out vec4 o;
${NOISE}
${FLOOR}
void main() {
  vec3 c = floorColor(v_world);
  float v = length((v_world - u_vignetteCenter) * u_vignetteScale);
  c *= 1.0 - 0.35 * smoothstep(0.6, 1.6, v);
  o = vec4(c, 1.0);
}`;

// Filled polygons in shape space: u_model maps to world, u_view world -> clip.
export const fillVS = /* glsl */ `#version 300 es
in vec2 a_pos;
uniform mat3 u_model;
uniform mat3 u_view;
uniform vec2 u_offset; // world offset (shadows)
out vec2 v_local;
out vec2 v_world;
void main() {
  v_local = a_pos;
  vec2 w = (u_model * vec3(a_pos, 1.0)).xy + u_offset;
  v_world = w;
  gl_Position = vec4((u_view * vec3(w, 1.0)).xy, 0.0, 1.0);
}`;

export const fillFS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_local;
in vec2 v_world;
uniform int u_kind; // 0 plank, 1 hole, 2 flat colour
uniform float u_seed;
uniform vec4 u_color; // flat colour, or a tint mixed in (rgb, a = amount)
uniform float u_glow;
uniform float u_alpha; // whole-piece opacity (premultiplied out)
out vec4 o;
${NOISE}
${WOOD}
${DIRT}
void main() {
  if (u_kind == 2) { o = vec4(u_color.rgb * u_color.a, u_color.a); return; } // premultiplied
  vec3 c = u_kind == 0 ? wood(v_local, u_seed) : dirt(v_world);
  c = mix(c, u_color.rgb, u_color.a);
  c += u_glow * vec3(1.0, 0.78, 0.35);
  o = vec4(c * u_alpha, u_alpha);
}`;

// Coloured triangles in world space: strips, dots, lines, particles.
// a_uv/a_mode: 0 flat, 1 soft disc (uv in [-1,1]), 2 glow (soft falloff).
export const colorVS = /* glsl */ `#version 300 es
in vec2 a_pos;
in vec4 a_color;
in vec3 a_uvm;
uniform mat3 u_view;
out vec4 v_color;
out vec3 v_uvm;
void main() {
  v_color = a_color;
  v_uvm = a_uvm;
  gl_Position = vec4((u_view * vec3(a_pos, 1.0)).xy, 0.0, 1.0);
}`;

export const colorFS = /* glsl */ `#version 300 es
precision highp float;
in vec4 v_color;
in vec3 v_uvm;
out vec4 o;
void main() {
  float a = 1.0;
  if (v_uvm.z > 1.5) { float r = length(v_uvm.xy); a = pow(max(0.0, 1.0 - r), 2.0); }
  else if (v_uvm.z > 0.5) { float r = length(v_uvm.xy); a = smoothstep(1.0, 0.8, r); }
  o = vec4(v_color.rgb * v_color.a * a, v_color.a * a); // premultiplied
}`;

// Copies a texture to the screen (the cached floor).
export const blitVS = /* glsl */ `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() { v_uv = a_pos * 0.5 + 0.5; gl_Position = vec4(a_pos, 0.0, 1.0); }`;

export const blitFS = /* glsl */ `#version 300 es
precision mediump float;
in vec2 v_uv;
uniform sampler2D u_tex;
out vec4 o;
void main() { o = texture(u_tex, v_uv); }`;
