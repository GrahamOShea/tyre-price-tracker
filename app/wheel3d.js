// Draws the wheel and tyre in 3D. One unit is 100 mm, so every size keeps its true proportions.
// The wheel turns about z, and its outer face looks along +z. Nothing is loaded: shapes and materials are all made here.
const TAU = Math.PI * 2, LAPS = 176;
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Spoke shape, as fractions of the wheel's radius. The brake disc's shader uses the same numbers for its shadow.
const reach = (y) => mix(0.062, 0.275, (y - 0.2) / 0.8);
const half = (y) => mix(0.078, 0.05, smooth(0.2, 0.6, y)) + 0.035 * smooth(0.74, 1, y);

const VERT = `#version 300 es
precision highp float;
layout(location=0) in vec4 aA; layout(location=1) in vec4 aB;
uniform int uMode; uniform float uSpin, uRb, uLip, uTurnOff, uScale, uYaw, uPitch;
out vec3 vObj, vN, vP; out float vTag;
void main() {
  vec3 p, n; float a;
  if (uMode == 0) { // a profile spun round the axle: aA = r, z and its normal, aB.x = side of the strip
    a = (float(gl_InstanceID) + aB.x) / ${LAPS}.0 * ${TAU};
    p = vec3(aA.x * cos(a), aA.x * sin(a), aA.y); n = vec3(aA.z * cos(a), aA.z * sin(a), aA.w); vTag = aB.y; a = uSpin;
  } else {          // a solid part, repeated round the wheel
    p = vec3(aA.xy * uRb, aA.z + uLip); n = aB.xyz; vTag = aA.w;
    a = float(gl_InstanceID) * ${TAU / 5};
    p.xy = mat2(cos(a), sin(a), -sin(a), cos(a)) * p.xy; n.xy = mat2(cos(a), sin(a), -sin(a), cos(a)) * n.xy; a = uSpin;
  }
  vObj = p; a *= 1.0 - uTurnOff;
  mat2 s = mat2(cos(a), sin(a), -sin(a), cos(a)); p.xy = s * p.xy; n.xy = s * n.xy;
  float cy = cos(uYaw), sy = sin(uYaw), cx = cos(uPitch), sx = sin(uPitch);
  mat3 view = mat3(1., 0., 0., 0., cx, sx, 0., -sx, cx) * mat3(cy, 0., -sy, 0., 1., 0., sy, 0., cy);
  vP = view * p; vN = view * n;
  float far = 17.0 - vP.z; // the camera stands 1.7 m away
  gl_Position = vec4(vP.xy * 17.0 / uScale, -vP.z / 8.0 * far, far);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec3 vObj, vN, vP; in float vTag; out vec4 o;
uniform int uMat; uniform float uSpin, uRb, uR, uHw, uLip, uDisc, uFace; uniform vec3 uGlow; uniform sampler2D uText;
const float PI = 3.14159265;
const vec3 YELLOW = vec3(1.0, 0.60, 0.03), RED = vec3(.40, .004, .006);
float sat(float x) { return clamp(x, 0., 1.); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
// Fine turned lines, fading to their average where they would be thinner than a pixel.
float lines(float r, float f) { float w = fwidth(r * f); return mix(noise(vec2(r * f, 3.)), .5, smoothstep(.35, 1.1, w)); }
mat2 rot(float a) { return mat2(cos(a), sin(a), -sin(a), cos(a)); }

// A photo studio: a big overhead softbox, a tall one to the left, a thin strip to the right, and a dark floor.
float panel(vec3 d, vec3 c, vec3 up, vec2 size, float blur) {
  vec3 u = normalize(cross(up, c)), v = cross(c, u); float t = dot(d, c); if (t <= 0.02) return 0.;
  vec2 q = abs(vec2(dot(d, u), dot(d, v)) / t), e = smoothstep(size + blur, size - blur, q); return e.x * e.y;
}
vec3 studio(vec3 d, float rough) {
  float b = 0.05 + rough * 1.1;
  vec3 c = mix(vec3(.018, .02, .023), vec3(.17, .19, .21), smoothstep(-.35 - rough, .75 + rough, d.y));
  c += vec3(1., .985, .96) * 3.1 * panel(d, normalize(vec3(-.25, .86, .55)), vec3(0, 0, 1), vec2(.85, .42), b) / (1. + rough * 1.6);
  c += vec3(.93, .97, 1.) * 1.9 * panel(d, normalize(vec3(-.88, .12, .62)), vec3(0, 1, 0), vec2(.24, .95), b) / (1. + rough * 1.6);
  c += vec3(1., .97, .93) * 1.5 * panel(d, normalize(vec3(.86, .2, .42)), vec3(0, 1, 0), vec2(.07, .8), b) / (1. + rough * 2.);
  c += vec3(.5, .55, .6) * .22 * panel(d, normalize(vec3(.1, -.5, .9)), vec3(0, 1, 0), vec2(.9, .25), b + .2);
  return c;
}
const vec3 KEY = vec3(-.36, .69, .63);

vec3 shade(vec3 n, vec3 v, vec3 base, float metal, float rough, float ao) {
  float nv = sat(dot(n, v)); vec3 r = reflect(-v, n);
  vec3 f0 = mix(vec3(.04), base, metal), f = f0 + (max(vec3(1. - rough), f0) - f0) * pow(1. - nv, 5.);
  vec3 diffuse = base * (1. - metal) * (1.25 * sat(dot(n, KEY)) + mix(.12, .42, n.y * .5 + .5));
  return diffuse * ao + studio(r, rough) * f * mix(ao, 1., .15);
}
// Bends the surface along a height that has been worked out in 3D, for grooves, lettering and brushing.
vec3 bump(vec3 n, float h, float amount) {
  vec3 dx = dFdx(vP), dy = dFdy(vP), a = cross(dy, n), b = cross(n, dx); float det = dot(dx, a);
  vec3 g = sign(det) * (dFdx(h) * a + dFdy(h) * b); return normalize(abs(det) * n - amount * g);
}
float spokeShade(vec2 p, float soft) { // 1 where a spoke stands between this point and the light
  p /= uRb; float r = length(p); if (r < .24) return 1.;
  float a = atan(p.x, p.y), s = 2. * PI / 5.; a = mod(a + s * .5, s) - s * .5;
  vec2 q = r * vec2(sin(a), cos(a)); float y = q.y;
  float at = mix(.062, .275, (y - .2) / .8), w = mix(.078, .05, smoothstep(.2, .6, y)) + .035 * smoothstep(.74, 1., y);
  return 1. - smoothstep(w - soft, w + soft, abs(abs(q.x) - at));
}
vec2 lightSlide(float gap) { return vec2(-.42, .8) * gap * .8; }

void main() {
  vec3 n = normalize(vN), v = normalize(vec3(0, 0, 17.) - vP); if (dot(n, v) < 0.) n = -n;
  float r = length(vObj.xy), a = atan(vObj.y, vObj.x); vec3 c;
  if (uMat == 0) { // rubber
    float wall = (r - uRb) / (uR - uRb), side = abs(vObj.z) / uHw, ao = 1.; vec3 base = vec3(.014, .0145, .0155); float rough = .56, h = 0.;
    float crown = smoothstep(.93, .975, wall);
    if (crown > 0.) {
      float x = vObj.z / uHw, arc = a * uR, px = fwidth(arc) + .004;
      float ring = min(min(abs(x - .19), abs(x + .19)), min(abs(x - .5), abs(x + .5)));
      float grooves = 1. - smoothstep(.035, .05, ring);
      float pitch = .30, lat = abs(fract(arc / pitch + (abs(x) > .5 ? .5 * abs(x) : x * 1.1)) - .5) * pitch;
      float cuts = (1. - smoothstep(.014, .014 + px, lat)) * step(.2, abs(x)) * smoothstep(.3, .05, px);
      float g = max(grooves, cuts * .9) * crown; ao = 1. - .82 * g; h = -g * .05; rough = .62;
    }
    // shoulder notches, a moulded rib and the rim protector
    float notch = (1. - smoothstep(.02, .035, abs(fract(a * uR / .30 + .25) - .5) * .30)) * smoothstep(.83, .87, wall) * (1. - smoothstep(.95, .97, wall)); ao *= 1. - .6 * notch; h -= notch * .02;
    float flat_ = smoothstep(.55, .75, side) * (1. - crown);
    h += .012 * flat_ * (smoothstep(.012, .0, abs(wall - .80)) + smoothstep(.02, .0, abs(wall - .30)));
    h += .0012 * flat_ * sin(r * 150.) * smoothstep(.76, .78, wall) * smoothstep(.86, .84, wall) * smoothstep(1.6, .7, fwidth(r * 150.));
    float lo = .36, hi = .74, ink = 0.;
    if (vObj.z > 0. && wall > lo && wall < hi) {
      ink = texture(uText, vec2(fract(.25 - a / (2. * PI)), (wall - lo) / (hi - lo))).r; h += ink * .012;
    }
    n = bump(n, h, 1.); base = mix(base, vec3(.17, .175, .18), ink * .75); rough = mix(rough, .42, ink);
    ao *= mix(.35, 1., smoothstep(.17 / (uR - uRb) - .02, .17 / (uR - uRb) + .13, wall));
    base = mix(base, YELLOW * .55, uGlow.x * crown * .9); base = mix(base, YELLOW * (.10 + .75 * ink), uGlow.y * flat_ * .8);
    c = shade(n, v, base, 0., rough, ao);
    for (int i = 0; i < 2; i++) { float t = PI * .5 + (i == 0 ? -.035 : .035); vec2 d = vec2((a - t) * r, r - mix(uRb, uR, .875)); // balance dots
      if (vObj.z > 0.) c = mix(c, shade(n, v, i == 0 ? YELLOW * .8 : vec3(.6, .03, .02), 0., .5, 1.), 1. - smoothstep(.034, .042, length(d))); }
  } else if (uMat == 1) { // rim: machined lip, painted barrel
    float deep = smoothstep(.0, -.16, vObj.z - uLip + .1), ao = mix(1., .10 + .55 * exp((vObj.z - uLip) * 1.5), deep);
    vec3 base = mix(vec3(.86, .87, .885), vec3(.10, .105, .112), deep);
    base *= mix(.90 + .2 * lines(r, 120.), 1., deep);
    base = mix(base, YELLOW, uGlow.z * (1. - deep)); c = shade(n, v, base, mix(1., .75, deep), mix(.20, .34, deep), ao);
    c += YELLOW * uGlow.z * (1. - deep) * .25;
  } else if (uMat == 2) { // spokes: diamond-cut face, gloss graphite sides
    float face = step(.5, vTag), turned = lines(r, 110.);
    float ao = mix(.30 + .70 * smoothstep(-.42, .0, vObj.z - uLip - mix(-.40, -.12, r * r / (uRb * uRb))), 1., face);
    ao *= mix(.62, 1., smoothstep(.0, .06, (uRb - r) / uRb)) * mix(.6, 1., smoothstep(.22, .30, r / uRb));
    c = shade(n, v, mix(vec3(.058, .062, .068), vec3(.83, .84, .855) * (.86 + .28 * turned), face), mix(.55, 1., face), mix(.24, .22, face), ao);
    if (face < .5) c += studio(reflect(-v, n), .05) * .045 * ao; // lacquer
  } else if (uMat == 3) { // hub, wheel nuts and centre cap
    float ao = 1.; vec3 base = vec3(.058, .062, .068); float metal = .55, rough = .24, q = r / uRb;
    if (vTag > .5) { base = q < .062 ? vec3(.012) : vec3(.86); metal = q < .062 ? 0. : 1.; rough = q < .062 ? .12 : .18; }
    else {
      float s = 2. * PI / 5., b = mod(a - PI * .5 + s, s) - s * .5; vec2 p = r * vec2(sin(b), cos(b)) - vec2(0., uRb * .152);
      float d = length(p), well = 1. - smoothstep(.115, .125, d); ao = 1. - .88 * well;
      float k = 1.0472, w = atan(p.x, p.y), hex = d * cos(mod(w, k) - k * .5);
      float nut = 1. - smoothstep(.068, .072, hex);
      if (nut > 0.) { base = mix(base, vec3(.62, .63, .65), nut); metal = 1.; rough = .3; ao = mix(ao, .75, nut); }
      ao *= mix(1., .35, (1. - smoothstep(.034, .038, d)) * nut);
      ao *= mix(.55, 1., smoothstep(.095, .115, q));
    }
    c = shade(n, v, base, metal, rough, ao);
  } else if (uMat == 4) { // brake disc: cross-drilled steel with a grey bell
    float q = r / uDisc, ao = .82; vec2 p = vObj.xy;
    float ringed = step(.56, q), shadow = spokeShade(p + rot(-uSpin) * lightSlide(uFace - vObj.z - .25), .05);
    vec3 base = mix(vec3(.16, .165, .17), vec3(.40, .395, .385), ringed); float rough = mix(.5, .30, ringed);
    if (ringed > .5) {
      base *= .74 + .30 * lines(r, 130.) + .22 * noise(vec2(r * 26., 9.));
      base *= mix(vec3(.80, .70, .62), vec3(1.), smoothstep(.56, .60, q) * smoothstep(1., .975, q)); // a little heat colour at the edges
      float s = 2. * PI / 30., k = floor(a / s), b = (fract(a / s) - .5) * s, m = mod(k + 60., 3.); // drilled in short slanting rows
      float hole = 1e3; for (int i = 0; i < 2; i++) hole = min(hole, length(vec2(b * r, r - uDisc * (.655 + m * .065 + float(i) * .195))));
      float rim_ = smoothstep(.046, .036, hole); base = mix(base, vec3(.9), smoothstep(.062, .048, hole) * .35); ao *= 1. - .96 * rim_;
      // brushed steel throws its highlight in a bow-tie across the radius
      float across = dot(normalize(vec3(vP.xy, 0.)), normalize(vec3(-.55, .83, 0.))); base *= .48 + 1.25 * pow(abs(across), 6.);
    } else { float s = 2. * PI / 10., b = (fract(a / s) - .5) * s; ao *= 1. - .7 * smoothstep(.06, .045, length(vec2(b * r, r - uDisc * .47))); ao *= mix(.45, 1., smoothstep(.0, .04, abs(q - .56))); }
    c = shade(n, v, base, .92, rough, ao) * mix(1., .30, shadow);
  } else if (uMat == 5) { // caliper: glossy red paint
    vec2 p = vObj.xy; float shadow = spokeShade(rot(-uSpin) * (p + lightSlide(uFace - vObj.z - .25)), .05), ang = vTag, q = r / uRb;
    float ao = mix(.55, 1., smoothstep(-.12, .12, vObj.z - uLip)), metal = 0., rough = .2, front = smoothstep(.3, .65, n.z);
    vec3 base = RED;
    for (int i = 0; i < 3; i++) { // piston housings, each with a machined plug
      float size = i == 0 ? .096 : i == 1 ? .089 : .081, d = length(vec2((ang - (i == 0 ? -.41 : i == 1 ? 0. : .40)) * .655, q - .655)) / size;
      ao *= 1. - .5 * smoothstep(1.34, 1.12, d) * smoothstep(1., 1.1, d);
      ao *= 1. - .62 * smoothstep(.055, .03, abs(d - .60)) * front;
      ao *= 1. - .85 * smoothstep(.20, .17, d) * front;
    }
    float bolt = length(vec2((abs(ang) - .675) * .655, q - .655)), cap = smoothstep(.0265, .0245, bolt) * front; // mounting bolts
    ao *= 1. - .6 * smoothstep(.038, .027, bolt) * (1. - cap) * front; base = mix(base, vec3(.55), cap); metal = cap; rough = mix(rough, .3, cap);
    ao *= 1. - .8 * smoothstep(.013, .011, bolt) * front;
    float bridge = smoothstep(.012, .009, abs(abs(ang) - .205)) * step(.752, q) * front; ao *= 1. - .7 * bridge; // joints in the bridge
    c = shade(n, v, base, metal, rough, ao) * mix(1., .42, shadow) + studio(reflect(-v, n), .03) * .035 * ao * (1. - shadow);
  } else c = vec3(.004) * (1. + 2. * n.y);
  c *= 1.12; c = c * (2.51 * c + .03) / (c * (2.43 * c + .59) + .14); // film-like tone curve
  o = vec4(pow(clamp(c, 0., 1.), vec3(1. / 2.2)), 1.);
}`;

// ---- shapes ----
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const RB = 2.3; // wheel radius the spokes' shading is worked out for

// Turns a grid of points into triangles, each vertex as x, y, z, tag and a normal.
function skin(grid, tag, out, scale = RB) {
  const real = (p) => [p[0] * scale, p[1] * scale, p[2]];
  const normal = (i, j) => {
    const a = real(grid[Math.min(i + 1, grid.length - 1)][j]), b = real(grid[Math.max(i - 1, 0)][j]), row = grid[i], c = real(row[Math.min(j + 1, row.length - 1)]), d = real(row[Math.max(j - 1, 0)]);
    return unit(cross(a.map((x, k) => x - b[k]), c.map((x, k) => x - d[k])));
  };
  const put = (i, j) => out.push(...grid[i][j], tag(i, j), ...normal(i, j), 0);
  for (let i = 0; i < grid.length - 1; i++) for (let j = 0; j < grid[0].length - 1; j++) { put(i, j); put(i + 1, j); put(i, j + 1); put(i, j + 1); put(i + 1, j); put(i + 1, j + 1); }
}

function spokes() {
  const out = [], rows = 30;
  for (const s of [-1, 1]) {
    const strips = [[], [], [], [], []];
    for (let i = 0; i <= rows; i++) {
      const y = mix(0.17, 0.992, i / rows), x = s * reach(y), w = half(y), z = mix(-0.4, -0.12, y * y), deep = mix(0.3, 0.24, y), b = 0.016;
      const at = (dx, dz) => [x + dx, y, z + dz];
      strips[0].push([at(-w * 1.12, -deep), at(-w * 1.03, -deep * 0.45), at(-w, -0.045)]);
      strips[1].push([at(-w, -0.045), at(-w + b, 0)]);
      strips[2].push([-1, -0.5, 0, 0.5, 1].map((t) => at((w - b) * t, -0.018 * (1 - t * t))));
      strips[3].push([at(w - b, 0), at(w, -0.045)]);
      strips[4].push([at(w, -0.045), at(w * 1.03, -deep * 0.45), at(w * 1.12, -deep)]);
    }
    strips.forEach((g, i) => skin(g, () => (i > 0 && i < 4 ? 1 : 0), out));
  }
  return out;
}

// A six-piston front caliper: three housings on the face you see, three behind the disc.
// Angles are in radians from its middle, and sizes are fractions of the wheel's radius.
const HOLD = Math.PI * 0.93, REACH = 0.76; // where it sits, and how far it wraps round each way
const POTS = [[-0.41, 0.096], [0, 0.089], [0.40, 0.081]], POT_AT = 0.655; // angle and radius of each housing
function caliper() {
  const grid = [], turns = [], rows = 120, face = 26, inner = 0.468, outer = 0.836, deep = 0.21;
  for (let i = 0; i <= rows; i++) {
    const g = mix(-REACH, REACH, i / rows), a = HOLD + g, e = Math.abs(g) / REACH;
    const end = Math.sqrt(Math.max(0, 1 - Math.pow(e, 16))), slim = 0.055 * smooth(0.72, 1, e); // the ends step in towards the mounting bolts
    const lo = mix(0.665, inner + slim, 0.4 + 0.6 * end), hi = mix(0.665, outer - slim * 0.6, 0.4 + 0.6 * end), z = deep * end;
    const line = [[lo, -z], [lo, 0], [lo, z * 0.72], [lo + 0.006, z * 0.86], [lo + 0.016, z * 0.95]];
    for (let j = 0; j <= face; j++) {
      const r = mix(lo + 0.028, hi - 0.034, j / face);
      const lift = Math.max(...POTS.map(([at, size]) => 1 - smooth(size * 0.80, size * 1.12, Math.hypot((g - at) * POT_AT, r - POT_AT))));
      line.push([r, z + 0.085 * lift * end]);
    }
    line.push([hi - 0.018, z * 0.95], [hi - 0.006, z * 0.84], [hi, z * 0.66], [hi, 0], [hi, -z]);
    grid.push(line.map(([r, h]) => [r * Math.cos(a), r * Math.sin(a), h])); turns.push(g);
  }
  const out = [];
  skin(grid, (i) => turns[i], out);
  return out;
}

// A smooth line through a few points.
function curve(points, steps) {
  const out = [], at = (i) => points[Math.min(points.length - 1, Math.max(0, i))];
  for (let i = 0; i < points.length - 1; i++) for (let k = 0; k < steps; k++) {
    const t = k / steps, [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    out.push([0, 1].map((n) => 0.5 * (2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t * t * t)));
  }
  out.push(points.at(-1));
  return out;
}

// Profiles for everything round, in real measurements: [material, tag, turns with the wheel, points].
function rounds({ width, bead, outer }) {
  const hw = width / 2, wall = outer - bead, lip = hw * 0.9, flange = bead + 0.175, disc = bead * 0.79, back = lip - 1.0;
  const tyre = curve([[flange - 0.06, lip - 0.09], [flange + 0.03, lip + 0.0], [bead + wall * 0.42, hw * 0.99], [bead + wall * 0.62, hw], [bead + wall * 0.82, hw * 0.95], [bead + wall * 0.94, hw * 0.86], [outer - 0.03, hw * 0.74], [outer, hw * 0.45], [outer + 0.008, 0]], 7);
  const mirror = tyre.slice(0, -1).reverse().map(([r, z]) => [r, -z]);
  return { lip, disc, back, list: [
    [0, 0, true, [...tyre, ...mirror]],
    [1, 0, true, curve([[flange - 0.05, lip - 0.12], [flange, lip - 0.03], [flange - 0.035, lip + 0.012], [flange - 0.085, lip - 0.015]], 6)],
    [1, 0, true, [[flange - 0.085, lip - 0.015], [bead + 0.02, lip - 0.05], [bead - 0.03, lip - 0.075]]],
    [1, 0, true, curve([[bead - 0.03, lip - 0.075], [bead - 0.12, lip - 0.2], [bead - 0.2, lip - 0.55], [bead - 0.24, -hw * 0.3], [bead - 0.22, -hw * 0.9]], 5)],
    [3, 0, true, curve([[bead * 0.085, lip - 0.42], [bead * 0.15, lip - 0.41], [bead * 0.2, lip - 0.43], [bead * 0.235, lip - 0.5], [bead * 0.245, lip - 0.72]], 5)],
    [3, 1, true, curve([[0, lip - 0.33], [bead * 0.05, lip - 0.335], [bead * 0.062, lip - 0.345]], 4)],
    [3, 1, true, curve([[bead * 0.062, lip - 0.335], [bead * 0.075, lip - 0.33], [bead * 0.088, lip - 0.36], [bead * 0.09, lip - 0.45]], 4)],
    [4, 0, true, curve([[0, back + 0.2], [disc * 0.4, back + 0.2], [disc * 0.52, back + 0.17], [disc * 0.555, back + 0.02]], 4)],
    [4, 0, true, [[disc * 0.56, back], [disc * 0.8, back], [disc * 0.995, back]]],
    [4, 0, true, [[disc * 0.995, back], [disc, back - 0.02], [disc, back - 0.28]]],
    [6, 0, true, [[0, back - 0.4], [bead * 0.6, back - 0.4], [bead - 0.1, back - 0.42]]],
  ] };
}

function strip(points, tag, out) {
  points.forEach((p, i) => {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    for (const side of [0, 1]) out.push(p[0], p[1], -(b[1] - a[1]) / l, (b[0] - a[0]) / l, side, tag, 0, 0);
  });
}

export function makeWheel(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'low-power' });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, text] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
    const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.warn('Wheel drawing unavailable:', gl.getShaderInfoLog(s)); return null; }
    gl.attachShader(program, s);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { console.warn('Wheel drawing unavailable:', gl.getProgramInfoLog(program)); return null; }
  gl.useProgram(program);
  const u = new Proxy({}, { get: (o, k) => (k in o ? o[k] : (o[k] = gl.getUniformLocation(program, k))) });
  const layer = (data) => {
    const vao = gl.createVertexArray(), buffer = gl.createBuffer();
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    if (data) gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    for (const i of [0, 1]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16); }
    return { vao, buffer, count: data ? data.length / 8 : 0 };
  };
  const spoke = layer(spokes()), brake = layer(caliper()), turned = layer(null);
  gl.enable(gl.DEPTH_TEST); gl.clearColor(0, 0, 0, 0);

  // Sidewall lettering, laid out flat and wrapped round by the shader.
  const sheet = document.createElement('canvas'), pen = sheet.getContext('2d'), texture = gl.createTexture();
  sheet.width = 4096; sheet.height = 128;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  let lettered = '';
  function letter(label, shape) {
    const lap = TAU * (shape.bead + 0.55 * (shape.outer - shape.bead)), band = 0.38 * (shape.outer - shape.bead);
    const key = `${label}|${(lap / band).toFixed(1)}`;
    if (key === lettered) return;
    lettered = key;
    pen.setTransform(1, 0, 0, 1, 0, 0); pen.fillStyle = '#000'; pen.fillRect(0, 0, 4096, 128);
    pen.fillStyle = '#fff'; pen.textAlign = 'center'; pen.textBaseline = 'middle';
    const stretch = (4096 / lap) / (128 / band); // keeps letters in proportion once wrapped
    const write = (text, at, size) => { pen.setTransform(stretch, 0, 0, 1, at * 4096, 66); pen.font = `700 ${size}px Bahnschrift, "DIN Alternate", "Roboto Condensed", "Arial Narrow", sans-serif`; pen.fillText(text, 0, 0); };
    for (const at of [0.125, 0.625]) write(label.split('').join('\u200a'), at, 118);
    for (const at of [0.375, 0.875]) write('RADIAL   TUBELESS', at, 62);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sheet); gl.generateMipmap(gl.TEXTURE_2D);
  }

  return function draw({ width, bead, outer, turn, glow, label }) {
    const box = canvas.clientWidth * Math.min(2, devicePixelRatio || 1) | 0;
    if (!box || gl.isContextLost()) return;
    if (canvas.width !== box) canvas.width = canvas.height = box;
    gl.viewport(0, 0, box, box); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const shape = { width, bead, outer }, { lip, disc, back, list } = rounds(shape), data = [], runs = [];
    for (const [mat, tag, , points] of list) { runs.push([mat, data.length / 8, points.length * 2]); strip(points, tag, data); }
    letter(label, shape);
    gl.uniform1f(u.uSpin, -turn * Math.PI / 180); gl.uniform1f(u.uRb, bead); gl.uniform1f(u.uR, outer); gl.uniform1f(u.uHw, width / 2);
    gl.uniform1f(u.uLip, lip); gl.uniform1f(u.uFace, lip); gl.uniform1f(u.uDisc, disc); gl.uniform1f(u.uScale, 4.25); gl.uniform1f(u.uYaw, -0.40); gl.uniform1f(u.uPitch, 0.06);
    gl.uniform3f(u.uGlow, ...glow); gl.uniform1f(u.uTurnOff, 0);
    gl.uniform1i(u.uMode, 0); gl.bindVertexArray(turned.vao); gl.bindBuffer(gl.ARRAY_BUFFER, turned.buffer); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
    for (const [mat, first, count] of runs) { gl.uniform1i(u.uMat, mat); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, first, count, LAPS); }
    gl.uniform1i(u.uMode, 1);
    gl.uniform1i(u.uMat, 2); gl.bindVertexArray(spoke.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, spoke.count, 5);
    gl.uniform1i(u.uMat, 5); gl.uniform1f(u.uTurnOff, 1); gl.uniform1f(u.uLip, back - 0.03); // the caliper stays put
    gl.bindVertexArray(brake.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, brake.count, 1);
  };
}
