/** Sizes on the machine, in half-widths of its front. Shared by the shader and the paper. */
export const HALF_HEIGHT = 0.41;
export const SLOT_Y = -0.262;
export const SLOT_Z = 0.15;
export const PAD = { x: -0.655, y: 0.085, radius: 0.2 };
export const PAPER_HALF_WIDTH = 0.575;

const FRAGMENT = `#version 300 es
precision highp float;
out vec4 colour;
`;
const f = (n: number) => n.toFixed(4);

export const FULL_SCREEN = `#version 300 es
in vec2 corner;
void main() { gl_Position = vec4(corner, 0., 1.); }`;

/** The machine: a rounded black box found by marching along each ray, lit by a white studio. */
export const MACHINE = `${FRAGMENT}
uniform vec2 uCentre;      // of the machine, in canvas pixels
uniform float uUnit;       // half its width, in canvas pixels
uniform mat3 uTurn;
uniform vec2 uLamp;        // how far the studio lights have slid
uniform sampler2D uScreen, uPrint;
uniform vec3 uPad;         // reading so far, idle glow, accepted
const vec3 BLUE = vec3(.10, .17, 1.);
const float DEPTH = .165;
const vec2 PAD = vec2(${f(PAD.x)}, ${f(PAD.y)}), SCREEN = vec2(.255, .085), SCREEN_SIZE = vec2(.60, .215);
const vec2 SLOT = vec2(0., ${f(SLOT_Y)});

float roundRect(vec2 p, vec2 size, float r) {
  vec2 q = abs(p) - size + r;
  return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r;
}
float smoothMax(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.) / k;
  return max(a, b) + h * h * k * .25;
}
/** Distance to the machine: a domed box, minus the paper slot, minus the hollow for a fingertip. */
float machine(vec3 p) {
  float dome = .05 * (p.x * p.x * .8 + p.y * p.y * 2.4);
  vec2 w = vec2(roundRect(p.xy, vec2(1., ${f(HALF_HEIGHT)}), .185) + .095, abs(p.z + step(0., p.z) * dome) - DEPTH + .095);
  float d = min(max(w.x, w.y), 0.) + length(max(w, 0.)) - .095;
  float slot = max(roundRect(p.xy - SLOT, vec2(.618, .021), .02), .02 - p.z);
  d = smoothMax(d, -slot, .018);
  d = smoothMax(d, .62 - length(p - vec3(PAD, DEPTH + .5735)), .022);
  return d * .9;
}
vec3 normalAt(vec3 p) {
  vec2 e = vec2(.0012, -.0012);
  return normalize(e.xyy * machine(p + e.xyy) + e.yyx * machine(p + e.yyx) + e.yxy * machine(p + e.yxy) + e.xxx * machine(p + e.xxx));
}
/** A flat rectangular light, seen in direction d. */
float lamp(vec3 d, vec3 facing, vec3 up, vec2 size, float soft) {
  vec3 n = normalize(facing), side = normalize(cross(up, n)), top = cross(n, side);
  float t = dot(d, n);
  if (t <= .02) return 0.;
  vec2 q = abs(vec2(dot(d, side), dot(d, top)) / t) - size;
  return smoothstep(soft, -soft, max(q.x, q.y));
}
/** What a shiny surface sees: a pale wall, a dark floor, one large window and three softer strips. */
vec3 studio(vec3 d) {
  const vec3 LEAN = vec3(.22, 1., 0.);
  vec3 c = mix(vec3(.10, .105, .12), vec3(1.05), smoothstep(.12, -.45, d.z));
  c = mix(c, vec3(.55), .5 * smoothstep(.2, 1., d.y));
  vec3 at = vec3(-.62 + uLamp.x, .66 + uLamp.y, 1.), n = normalize(at);
  float bar = smoothstep(0., .012, abs(dot(d / dot(d, n), normalize(cross(LEAN, n))) - .03) - .012);
  c += lamp(d, at, LEAN, vec2(.46, .60), .012) * bar * mix(4.5, 18., smoothstep(-.42, .42, dot(d - n, vec3(-.5, .85, 0.))));
  c += 9. * lamp(d, vec3(1.05 + uLamp.x, .10 + uLamp.y * .5, 1.), LEAN, vec2(.05, .9), .03);
  c += 4. * lamp(d, vec3(.2, 1., .12), vec3(0., 0., 1.), vec2(1.6, .22), .12);
  c += 1.6 * lamp(d, vec3(0., -1., .32), vec3(0., 0., 1.), vec2(1.4, .3), .3);
  return c;
}
vec3 fingerPad(vec2 at, float r) {
  float ridges = texture(uPrint, at * .58 + .5).a * step(r, .98);
  float read = smoothstep(0., .16, uPad.x * 1.25 - r);
  vec3 idle = vec3(.50, .52, .58) * (.62 + .30 * uPad.y);
  vec3 glow = ridges * mix(idle, BLUE * 2.3 + .12, max(read, uPad.z));
  float ring = smoothstep(.05, 0., abs(r - 1.13));
  glow += ring * mix(vec3(.11), BLUE * 2.4 + .1, max(uPad.z, step(.001, uPad.x) * read));
  return glow + BLUE * .55 * uPad.z * smoothstep(1.3, .2, r);
}
vec3 surface(vec3 p, vec3 ray) {
  vec2 q = p.xy;
  vec3 normal = normalAt(p), body = vec3(.010, .0105, .013), glow = vec3(0.);
  float dish = 1., front = step(.025, p.z);
  if (front > 0. && roundRect(q - SCREEN, SCREEN_SIZE, .07) < 0.) {
    glow += texture(uScreen, (q - SCREEN) / SCREEN_SIZE * .5 + .5).rgb * 1.25;
    body *= .4;
  }
  vec2 onPad = (q - PAD) / .172;
  float r = length(onPad);
  if (front > 0. && r < 1.3) {
    glow += fingerPad(onPad, r);
    dish = smoothstep(1.02, 1.32, r);
  }
  float tearBar = step(abs(q.x), .618) * step(0., p.z) * smoothstep(.004, 0., abs(q.y - SLOT.y - .04) - .011);
  vec3 view = normalize(uTurn * ray), n = normalize(uTurn * normal);
  n = normalize(n + tearBar * vec3(0., .125 * sin(q.x * 520.) + .25, 0.));
  float fresnel = .048 + .952 * pow(1. - max(dot(n, -view), 0.), 5.);
  vec3 light = studio(reflect(view, n)) * mix(.22, 1., dish);
  vec3 c = body + glow + light * fresnel;
  c = mix(c, vec3(.30, .31, .33) * (.35 + .65 * light / (1. + light * .5)), tearBar * .9);
  c *= mix(.12, 1., smoothstep(0., .035, roundRect(q - SLOT, vec2(.632, .032), .03)));
  c = c / (1. + max(c - .8, 0.) * .8);
  return pow(clamp(c, 0., 1.), vec3(.9));
}
void main() {
  vec2 s = (gl_FragCoord.xy - uCentre) / uUnit;
  mat3 back = transpose(uTurn);
  vec3 eye = back * vec3(0., 0., 6.), ray = normalize(back * vec3(s, -6.));

  float far = roundRect(s + vec2(.02, .17), vec2(.93, ${f(HALF_HEIGHT - 0.06)}), .2), near = roundRect(s + vec2(0., .05), vec2(.965, ${f(HALF_HEIGHT - 0.03)}), .2);
  float shadow = .20 * smoothstep(.34, -.22, far) + .20 * smoothstep(.10, -.06, near);
  vec4 c = vec4(vec3(.06, .07, .10) * shadow, shadow);

  if (roundRect(s, vec2(1.15, .58), .2) < 0.) {
    float t = 5.55, nearest = 9.;
    bool hit = false;
    for (int i = 0; i < 72; i++) {
      float d = machine(eye + ray * t);
      nearest = min(nearest, d);
      if (d < .0008) { hit = true; break; }
      t += d;
      if (t > 6.6) break;
    }
    float cover = hit ? 1. : clamp(1. - nearest * uUnit * .9, 0., 1.); // softens the outline
    if (cover > 0.) c = mix(c, vec4(surface(eye + ray * min(t, 6.2), ray), 1.), cover);
  }
  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5; // hides colour steps
  c.rgb += grain / 255. * c.a;
  colour = c;
}`;

export const PAPER_VERTEX = `#version 300 es
in vec3 position, normal;
in vec2 place;             // across the paper 0..1, and pixels up from the bottom edge
uniform vec2 uView, uShift;
uniform vec3 uEye;
out vec2 vPlace;
out vec3 vNormal;
void main() {
  float nearer = uEye.z / (uEye.z - position.z);
  vec2 s = uEye.xy + (position.xy - uEye.xy) * nearer + uShift;
  gl_Position = vec4(s.x / uView.x * 2. - 1., 1. - s.y / uView.y * 2., 0., 1.);
  vPlace = place;
  vNormal = normal;
}`;

export const PAPER = `${FRAGMENT}
in vec2 vPlace;
in vec3 vNormal;
uniform sampler2D uInk;
uniform vec4 uSize;        // width, full length, length out of the slot, 1 when torn off
uniform float uFade;
void main() {
  float x = vPlace.x * uSize.x, y = vPlace.y;
  float teeth = abs(fract(x / 7.) - .5) * 8.;
  float edge = min(y - teeth, uSize.y - y - teeth * uSize.w);
  float cover = clamp(edge / (fwidth(y) + .01) + .5, 0., 1.);
  vec3 n = normalize(vNormal);
  bool back = n.z < 0.;
  if (back) n = -n;
  vec3 ink = back ? vec3(.93) : texture(uInk, vec2(vPlace.x, y / uSize.y)).rgb;
  float light = .60 + .47 * dot(n, normalize(vec3(-.42, -.52, .75)));
  light += .05 * pow(max(dot(n, normalize(vec3(-.2, -.25, 1.))), 0.), 30.);
  light *= mix(.5, 1., smoothstep(0., 26., uSize.z - y)); // darker just under the slot
  vec3 c = ink * mix(vec3(.86, .88, .93), vec3(1.), clamp(light, 0., 1.)) * min(light, 1.03);
  colour = vec4(min(c, 1.), 1.) * cover * uFade;
}`;

export const PAPER_SHADOW = `${FRAGMENT}
in vec2 vPlace;
in vec3 vNormal;
uniform vec4 uSize;
uniform float uFade;
void main() {
  float d = max((abs(vPlace.x - .5) - .5) * uSize.x, max(-vPlace.y, vPlace.y - uSize.z));
  float s = (.16 * smoothstep(26., -26., d) + .07 * smoothstep(6., -6., d)) * uFade;
  colour = vec4(vec3(.06, .07, .10) * s, s);
}`;
