/* What the two globes are made of. Each is one drawing program for the graphics
 * chip, run for every point of the picture; globe.js moves the globe and says
 * where the stations are. */

export const MOST = 48;               /* stations on the globe at once */

/* room: middle of the globe (x, y) and its radius. unit: how much of the design
 * one pixel covers, so wool and grain are the same size on every screen.
 * pins and tips: where each station touches the globe, and where its end hangs. */
const HEAD = `#extension GL_OES_standard_derivatives : enable
precision highp float;
uniform vec4 turn; uniform vec3 room; uniform float unit, time, beat, active; uniform int count, behind; uniform sampler2D map; uniform vec3 pins[${MOST}]; uniform vec3 tips[${MOST}];
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float hash3(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float noise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y), mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z); }
vec3 world(vec3 p) { float y = p.y * turn.z + p.z * turn.w, w = -p.y * turn.w + p.z * turn.z; return vec3(p.x * turn.x + w * turn.y, y, -p.x * turn.y + w * turn.x); }
float coast(vec3 w) { vec2 uv = vec2(atan(w.x, w.z) / 6.2831853 + .5, .5 - asin(clamp(w.y, -1., 1.)) / 3.1415927); return (texture2D(map, uv).r - .5) * 22.; }
float line(vec2 p, vec2 a, vec2 b, out float h) { vec2 q = p - a, d = b - a; h = clamp(dot(q, d) / max(dot(d, d), 1e-5), 0., 1.); return length(q - d * h); }
`;

export const GLOW = HEAD + `vec3 col;
const vec3 ICE = vec3(.42, .82, .86), MILK = vec3(1., .93, .83), PEACH = vec3(1., .66, .46), HOT = vec3(1., .33, .11);
void bulb(vec3 t, vec3 pin, float on, vec2 p, float g) {
  if (on < .5 && length(p - t.xy) > .45) { return; }
  vec3 b = pin;
  float rad = (.074 + on * (.045 + beat * .03)) * (1. + t.z * .12), d = 9., h = 0.;
  /* The one that's playing is a long soft feeler, curling up. The rest are buds. */
  vec2 bend = b.xy * 1.16 + vec2(-.16, .34), last = b.xy * .96;
  if (on > .5) {
    for (int k = 1; k < 9; k++) { float u = float(k) / 8., v; vec2 e = mix(mix(b.xy * .96, bend, u), mix(bend, t.xy, u), u); float m = line(p, last, e, v); if (m < d) { d = m; h = (float(k) - 1. + v) / 8.; } last = e; }
  } else { d = line(p, b.xy * .93, t.xy, h); }
  float thick = mix(mix(.085, .06, h), mix(.075, .047, h), on);
  float body = 1. - smoothstep(thick - .022, thick + .012, d + (g - .5) * .012), inside = sqrt(max(0., 1. - pow(min(d / thick, 1.), 2.)));
  col = mix(col * (1. - .42 * on * exp(-max(d - thick, 0.) * 16.)), col, 0.) + ICE * .1 * exp(-max(d - thick, 0.) * 22.);
  col = mix(col, mix(ICE * .95, mix(MILK, PEACH, .1 + h * .75), inside) * (.92 + g * .14) + on * .1, body * mix(.9, .98, on));
  float q = length(p - t.xy) / rad, z = sqrt(max(0., 1. - q * q));
  vec3 ember = mix(vec3(.86, .13, .06), mix(HOT, vec3(1., .6, .22), on * .6), smoothstep(.05, .8, z)) * (.94 + g * .14) + vec3(.25, .13, .05) * on * z;
  col += HOT * (.12 + on * (.3 + beat * .5)) * exp(-max(q - 1., 0.) * 1.6);
  col = mix(col, ember, 1. - smoothstep(.84, 1.08, q + (g - .5) * .1));
}
void main() {
  vec2 f = gl_FragCoord.xy * unit, p = (f - room.xy) / room.z;
  float g = hash(floor(f * .72) + floor(mod(time * 9., 7.)) * 13.), r = length(p);
  col = vec3(.002, .003, .006) + ICE * (.3 + beat * .1) * exp(-max(r - 1., 0.) * 5.2) * .55 + ICE * .06 * exp(-max(r - 1., 0.) * 1.6);
  if (r < 2.1) { for (int i = 0; i < ${MOST}; i++) { if (i >= behind) { break; } bulb(tips[i], pins[i], 1. - step(.5, abs(float(i) - active)), p, g); } }
  float z = sqrt(max(0., 1. - r * r));
  vec3 n = vec3(p, z);
  /* Milky glass: you see the land on this side, and the far side showing through. */
  float near = coast(world(normalize(n + 1e-4))), far = coast(world(normalize(vec3(p * .93, -z) + 1e-4)));
  float land = smoothstep(-2., 1.2, near + (g - .5) * 1.4), back = smoothstep(-6., 5., far + (g - .5) * 5.);
  vec3 c = mix(ICE * .8, vec3(.74, .93, .92), smoothstep(.05, .9, z));
  c = mix(c, PEACH * vec3(1., .86, .74), back * .38 * z * (1. - land));
  c = mix(c, mix(vec3(1., .8, .58), vec3(1., .56, .3), smoothstep(1.5, 10., near)), land * (.42 + .56 * z));
  c += vec3(1., .5, .24) * .24 * exp(-dot(p - vec2(.1, -.1), p - vec2(.1, -.1)) * 3.) * (.55 + beat * .9);
  /* Warmth pools under each feeler. */
  for (int i = 0; i < ${MOST}; i++) { if (i >= count) { break; } vec3 s = pins[i]; float on = 1. - step(.5, abs(float(i) - active)); if (s.z > 0.) { c += vec3(1., .42, .14) * (.1 + on * .4) * exp(-dot(n - s, n - s) * (60. - on * 34.)); } }
  c += ICE * pow(1. - z, 3.) * .55;
  c += vec3(1.) * .5 * exp(-dot((p - vec2(-.4, .58)) * vec2(7., 13.), (p - vec2(-.4, .58)) * vec2(7., 13.)));
  c *= .84 + g * (.2 + .16 * (1. - z));
  col = mix(col, c, .96 * (1. - smoothstep(.965, 1.018, r + (g - .5) * .035)));
  /* Back to front: they arrive in that order, the one that's playing last. */
  if (r < 2.1) { for (int i = 0; i < ${MOST}; i++) { if (i >= count) { break; } if (i >= behind) { bulb(tips[i], pins[i], 1. - step(.5, abs(float(i) - active)), p, g); } } }
  col = col / (.92 + .16 * max(col.r, max(col.g, col.b)));
  gl_FragColor = vec4(col + (hash(f + 3.) - .5) * .012, 1.);
}`;

export const TUFT = HEAD + `/* Wool: thousands of cut ends, each a little lighter or darker, in clumps. */
float pile(vec3 w, float s) { return noise(w * s) * .5 + noise(w * s * 2.1 + 7.) * .32 + hash3(floor(w * s * 2.6)) * .26; }
void main() {
  vec2 f = gl_FragCoord.xy * unit, p = (f - room.xy) / room.z;
  float weave = .5 + .5 * sin(f.x * .75) * sin(f.y * .75), board = noise(vec3(f * .02, 3.));
  vec3 col = vec3(.937, .886, .8) * (.955 + .035 * weave + .03 * board);
  /* Stop motion: between pictures the wool gets brushed by fingers; time counts them. */
  vec3 boil = (vec3(hash(vec2(time, 1.)), hash(vec2(time, 2.)), hash(vec2(time, 3.))) - .5) * step(.5, time);
  float ang = atan(p.y, p.x) + boil.x * .02, r = length(p) + (noise(vec3(cos(ang) * 2.6, sin(ang) * 2.6, 1.)) - .5) * .045 + (noise(vec3(cos(ang) * 38., sin(ang) * 38., 5. + boil.y * 1.6)) - .5) * .018;
  float fall = length(p - vec2(.035, -.065)) ;
  col *= 1. - .42 * (1. - smoothstep(.9, 1.13, fall));
  if (r < 1.035) {
    vec3 n = vec3(p, sqrt(max(.0004, 1. - min(dot(p, p), .9996)))), w = world(normalize(n)), w2 = world(normalize(vec3(p + vec2(-.014, .02), n.z)));
    vec3 wb = w + boil * .012;
    float fuzz = (noise(w * 34. + boil * .9) - .5) * 1.5 + (noise(w * 90. + boil * 2.2) - .5) * .9;
    float sd = coast(w) + fuzz, shade = coast(w2) + fuzz;
    float wool = pile(wb, 62.), brush = noise(w * 4.5) - .5;
    vec3 sea = mix(vec3(.72, .4, .41), vec3(.98, .72, .69), wool) * (1. + brush * .13);
    vec3 land = mix(vec3(.1, .27, .15), vec3(.42, .66, .36), wool) * (1. + brush * .2);
    vec3 trim = mix(vec3(.7, .58, .43), vec3(1., .94, .82), pile(wb, 74.));
    /* Land stands proud of the sea, edged in cream, with a groove cut between. */
    vec3 c = sea * (1. - .5 * smoothstep(-4.2, -2., shade) * (1. - smoothstep(-2.4, -1.6, sd)));
    c = mix(c, trim, smoothstep(-2.3, -1.9, sd));
    float roll2 = clamp((sd + 2.1) / 2.7, 0., 1.);
    c *= mix(1., .74 + .36 * sin(roll2 * 3.14), step(-2.1, sd) * step(sd, .6));
    c = mix(c, land * (.62 + .38 * smoothstep(.5, 2.2, sd)), smoothstep(.4, .75, sd));
    float lit = coast(world(normalize(vec3(p + vec2(-.012, .014), n.z)))) - coast(world(normalize(vec3(p - vec2(-.012, .014), n.z))));
    c *= 1. - clamp(lit, -2.5, 2.5) * .055 * smoothstep(-3., -1., sd);
    /* Bound edge. */
    vec3 rim = mix(vec3(.26, .13, .15), vec3(.62, .3, .3), pile(vec3(p * 1.4, 2.), 60.));
    c = mix(c, mix(vec3(.68, .55, .4), vec3(1., .93, .8), pile(vec3(p * 1.4, 1.), 60.)), smoothstep(.945, .955, r));
    c = mix(c, rim, smoothstep(.995, 1.005, r));
    c *= 1. - .22 * smoothstep(.0, 1.3, length(p - vec2(-.35, .4))) ;
    c *= 1. - .35 * (smoothstep(.93, .95, r) - smoothstep(.95, .97, r));
    col = mix(col, c * 1.1, 1. - smoothstep(1.018, 1.032, r));
    /* Stations are pom-poms. */
    for (int i = 0; i < ${MOST}; i++) {
      if (i >= count) { break; }
      vec3 s = pins[i];
      if (s.z < .12) { continue; }
      float on = 1. - step(.5, abs(float(i) - active)), rad = .05 + on * (.05 + beat * .022);
      vec2 q = (p - s.xy) / rad;
      if (dot(q, q) > 4.) { continue; }
      float a = atan(q.y, q.x), m = length(q), hair = (noise(vec3(cos(a) * 9., sin(a) * 9., float(i) * 3. + boil.x * 5.)) - .5) * .34 + (hash(floor(vec2(a * 30. + boil.y * 3., float(i)))) - .5) * .16;
      col *= 1. - .5 * (1. - smoothstep(.75, 1.45, length(q - vec2(.22, -.34))));
      float zz = sqrt(max(0., 1. - m * m * .8)), strand = noise(vec3(q * 7., float(i))) * .6 + noise(vec3(a * 16., m * 5., float(i))) * .5;
      vec3 yarn = mix(vec3(.94, .66, .14), vec3(.86, .2, .18), on);
      yarn *= (.5 + .55 * strand) * (.62 + .55 * max(0., dot(vec3(q * .8, zz), vec3(-.4, .55, .73)))) * 1.5;
      col = mix(col, yarn, 1. - smoothstep(.95, 1.06, m + hair));
    }
  }
  /* The lamp is never quite as bright twice. */
  gl_FragColor = vec4(col * (1. + boil.z * .035), 1.);
}`;
