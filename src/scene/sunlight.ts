import * as THREE from 'three';

/**
 * Daylight for the realistic day ("Day"): where the sun stands, how warm and strong it is, the
 * clouds that pass over it, and the shader parts that use them.
 *
 * - The sun walks a plausible path over the hub's clock: morning to afternoon and back, slowly,
 *   so the sun patches under the roof lights creep across the floor instead of jumping. `?sun=<hour>`
 *   holds it at one hour (useful for screenshots).
 * - Its colour follows its height (a colour temperature: warm when low, about 5500 K high).
 * - Clouds: the sky's own cloud field, read where each roof light looks at the sun, dims that
 *   roof light's sun (its patch on the floor and its light shaft) as a cloud drifts over.
 * - Baked bounce light (see probes.ts): the light from the hall's own surfaces, read per pixel
 *   from a grid of probes, shapes the flat light from all round (hemisphere light and
 *   environment): each spot gets it in the ratio of its probes' light to the hall's average.
 * - Soft sun patch edges: the baked sun shadow is read with a penumbra that grows with the gap
 *   between the shadow's caster and the spot it falls on (the roof edge far above the floor gives
 *   a wide soft edge; a crate on the floor a sharp one).
 *
 * Nothing here changes Minimal or Night: the shader parts are switched by uniforms that are only
 * on in Day, and the soft shadow only applies when the light's shadow radius asks for it.
 */

const D2R = Math.PI / 180;
/** A latitude in north-west Europe and a spring / late-summer day (the sun's declination). */
const LAT = 52 * D2R;
const DECL = 12 * D2R;
/** The hall's long side (x) does not run exactly east–west: turned this far (the sun crosses it at a slant). */
const HALL_YAW = 18 * D2R;
/** The sun's day here: from MORNING to EVENING and back. */
const MORNING = 8.75;
const EVENING = 16.25;
/** Hub minutes for a whole swing (there and back): at 120 BPM, about 6 minutes of watching, so the patches visibly travel. */
const SWING = 180;
/** The hub clock starts at 10:00 on the sun's clock (rising towards noon). */
const START = 10;

function param(name: string): string | null {
  if (typeof location === 'undefined') return null;
  return new URLSearchParams(location.search).get(name);
}

/** Options from the address: `?sun=<hour>` pins the sun, `?gi=0` leaves out the baked bounce light. */
export const sunOptions = {
  hour: (() => {
    const v = param('sun');
    if (v === null || v === '') return null;
    const h = Number(v);
    return Number.isFinite(h) ? Math.min(Math.max(h, 6), 19) : null;
  })(),
  gi: param('gi') !== '0',
};

/** The sun's hour for `min` hub minutes since the hub opened (pinned by `?sun=`). */
export function sunHour(min: number): number {
  if (sunOptions.hour !== null) return sunOptions.hour;
  const mid = (MORNING + EVENING) / 2;
  const half = (EVENING - MORNING) / 2;
  // A smooth swing (cosine), started where it reads START.
  const p0 = Math.acos(Math.min(1, Math.max(-1, (mid - START) / half)));
  return mid - half * Math.cos(p0 + (2 * Math.PI * min) / SWING);
}

/** Unit vector towards the sun at `hour` (x east-ish along the hall, z south, y up). */
export function sunDirection(hour: number, out = new THREE.Vector3()): THREE.Vector3 {
  const H = (hour - 12) * 15 * D2R;
  const up = Math.sin(LAT) * Math.sin(DECL) + Math.cos(LAT) * Math.cos(DECL) * Math.cos(H);
  const east = -Math.cos(DECL) * Math.sin(H);
  const north = Math.cos(LAT) * Math.sin(DECL) - Math.sin(LAT) * Math.cos(DECL) * Math.cos(H);
  // Compass to hall: east along +x, north along −z, then the hall's own turn.
  const c = Math.cos(HALL_YAW);
  const s = Math.sin(HALL_YAW);
  const x = east * c - north * s;
  const z = -(north * c + east * s);
  return out.set(x, Math.max(up, 0.05), z).normalize();
}

/** The colour of a black body at `k` kelvin, as a linear colour scaled to its brightest channel. */
export function kelvin(k: number, out = new THREE.Color()): THREE.Color {
  const t = k / 100;
  const r = t <= 66 ? 255 : 329.698727446 * Math.pow(t - 60, -0.1332047592);
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * Math.pow(t - 60, -0.0755148492);
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  const cl = (v: number) => Math.min(Math.max(v, 0), 255) / 255;
  return out.setRGB(cl(r), cl(g), cl(b), THREE.SRGBColorSpace);
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/** The sun at an hour: direction, colour (temperature from its height) and strength (0…1 of noon's). */
export interface Sun {
  hour: number;
  dir: THREE.Vector3;
  /** Elevation in degrees. */
  elev: number;
  kelvin: number;
  colour: THREE.Color;
  power: number;
}

export function sunAt(hour: number, out?: Sun): Sun {
  const o = out ?? { hour, dir: new THREE.Vector3(), elev: 0, kelvin: 0, colour: new THREE.Color(), power: 1 };
  o.hour = hour;
  sunDirection(hour, o.dir);
  o.elev = Math.asin(o.dir.y) / D2R;
  // Low sun is warm (the air reddens it); high, a little under 5500 K reads neutral in a hall.
  o.kelvin = 3300 + 2200 * smooth(8, 45, o.elev);
  kelvin(o.kelvin, o.colour);
  o.power = 0.72 + 0.28 * smooth(12, 50, o.elev);
  return o;
}

// ---------- clouds ----------

/**
 * Height of the cloud layer for the clouds' shadows (scene units). The sky dome draws the clouds as
 * if very far away; for their shadows they hang lower, so a cloud's shadow takes some seconds to
 * cross the hall and the roof lights darken one after another, not all at once.
 */
export const CLOUD_H = 260;

function hash(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function noise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy);
  const b = hash(ix + 1, iy);
  const c = hash(ix, iy + 1);
  const d = hash(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
/** The same five octaves as the sky shader (roof.ts). */
export function fbm(x: number, y: number): number {
  let a = 0.5;
  let s = 0;
  for (let k = 0; k < 5; k++) {
    s += a * noise(x, y);
    x *= 2.03;
    y *= 2.03;
    a *= 0.5;
  }
  return s;
}

/**
 * How much cloud lies between the roof at (x, z) and the sun (0 clear … 1 thick), with `time` the
 * sky's own clock (roof.ts `uTime`). Softer at the edge than the drawn clouds: a shadow slides in.
 */
export function cloudOver(x: number, z: number, dir: THREE.Vector3, time: number): number {
  const k = 0.9 / Math.max(dir.y, 0.08);
  const u = dir.x * k + time * 0.012 + (x / CLOUD_H) * 0.9;
  const v = dir.z * k + time * 0.004 + (z / CLOUD_H) * 0.9;
  return smooth(0.47, 0.6, fbm(u * 0.55, v * 0.55));
}

// ---------- shared uniforms ----------

/** How many roof lights the shaders know about (two rows). */
export const MAX_SKY = 24;

/** All the uniforms shared by every material that takes the sun (and the light shafts). */
export const SUN = {
  /** 1 while the realistic day shows (cloud dimming and the bounce light), else 0. */
  uSunOn: { value: 0 },
  /** Towards the sun (unit). */
  uSunUp: { value: new THREE.Vector3(0.4, 0.75, 0.5).normalize() },
  /** Ceiling height. */
  uRoofY: { value: 11 },
  /** Roof light rows: first x, step, the z between the rows, count per row. */
  uSky: { value: new THREE.Vector4(0, 20, 0, 1) },
  /** The two rows' z. */
  uSkyZ: { value: new THREE.Vector2(-20, 20) },
  /** Half the opening (x, z). */
  uSkyHalf: { value: new THREE.Vector2(3, 1.8) },
  /** Per roof light: how much of its sun gets through (1 clear … about 0.2 under a thick cloud). */
  uSkyDim: { value: new Array<number>(MAX_SKY).fill(1) },
  /** The same over all of them (for the sun that falls in anywhere else). */
  uSkyMean: { value: 1 },
  /** The hall's floor plan (x0, x1, z0, z1) and its wing's; outside them the sun is `uOutside` of its strength. */
  uHall: { value: new THREE.Vector4(-1e4, 1e4, -1e4, 1e4) },
  uWing: { value: new THREE.Vector4(0, 0, 0, 0) },
  uOutside: { value: 1 },
  /** Light shafts: how far the foot of a shaft lies from under its roof light (x, z). */
  uShift: { value: new THREE.Vector2() },
  /** Light shafts: brightness (follows the sun's power and the look). */
  uShaft: { value: 0.18 },
  /** How much of the bounce light (probes) shapes the light from all round (0…1). */
  uGi: { value: 0 },
  /**
   * The light from all round, as a share (1). The probes take their pictures with it turned
   * down, so what they see is mostly the daylight that really comes in (the sky through the
   * roof lights, the sun patches and what they light) and their differences show where it goes.
   */
  uAmb: { value: 1 },
  uGiMap: { value: null as THREE.Data3DTexture | null },
  /** The probes' average (nine RGB coefficients): what the hall's flat ambient light stands for. */
  uGiRef: { value: Array.from({ length: 9 }, () => new THREE.Vector3()) },
  /** Probe grid: first probe (x, z), one over the spacing (x, z). */
  uGiBox: { value: new THREE.Vector4(0, 0, 1, 1) },
  /** Probe grid size (x, z). */
  uGiN: { value: new THREE.Vector2(1, 1) },
  /** Heights of the two probe layers. */
  uGiY: { value: new THREE.Vector2(1, 4) },
};

/** Where the roof lights are (for the cloud dimming). */
export function setSkylights(lights: { x: number; z: number }[], roofY: number, halfW: number, halfD: number): void {
  const xs = [...new Set(lights.map((l) => l.x))].sort((a, b) => a - b);
  const zs = [...new Set(lights.map((l) => l.z))].sort((a, b) => a - b);
  SUN.uRoofY.value = roofY;
  SUN.uSky.value.set(xs[0]!, xs.length > 1 ? xs[1]! - xs[0]! : 1, (zs[0]! + zs[zs.length - 1]!) / 2, xs.length);
  SUN.uSkyZ.value.set(zs[0]!, zs[zs.length - 1]!);
  SUN.uSkyHalf.value.set(halfW, halfD);
}

/** Index of a roof light in `uSkyDim` (row by row, as the shader finds it). */
export function skyIndex(x: number, z: number): number {
  const s = SUN.uSky.value;
  const i = Math.min(Math.max(Math.round((x - s.x) / s.y), 0), s.w - 1);
  return i + (z > s.z ? s.w : 0);
}

// ---------- shader parts ----------

const LIGHTS_BEGIN = (() => {
  let s = THREE.ShaderChunk.lights_fragment_begin;
  const dir = 'getDirectionalLightInfo( directionalLight, directLight );';
  if (!s.includes(dir)) throw new Error('sunlight: three.js light chunk changed');
  return s.replace(dir, `${dir}\n\t\tdirectLight.color *= sunDim();`);
})();

const FRAG_HEAD = /* glsl */ `
uniform float uSunOn;
uniform vec3 uSunUp;
uniform float uRoofY;
uniform vec4 uSky;
uniform vec2 uSkyZ;
uniform vec2 uSkyHalf;
uniform float uSkyDim[${MAX_SKY}];
uniform float uSkyMean;
uniform vec4 uHall;
uniform vec4 uWing;
uniform float uOutside;
uniform float uGi;
uniform float uAmb;
uniform highp sampler3D uGiMap;
uniform vec3 uGiRef[9];
uniform vec4 uGiBox;
uniform vec2 uGiN;
uniform vec2 uGiY;
varying vec3 vSunW;

// The sun through the roof light above this spot: dimmed by the cloud over that roof light.
float sunDim() {
  if (uSunOn < 0.5) return 1.0;
  // Outside the hall (trailers, the yard through a door): the sun at the old, gentler strength,
  // since what shades a trailer's inside (its own roof) moves and is not in the baked shadow.
  vec2 w = vSunW.xz;
  bool inHall = (w.x > uHall.x && w.x < uHall.y && w.y > uHall.z && w.y < uHall.w) || (w.x > uWing.x && w.x < uWing.y && w.y > uWing.z && w.y < uWing.w);
  if (!inHall) return uOutside;
  vec2 q = vSunW.xz + uSunUp.xz / max(uSunUp.y, 0.05) * (uRoofY - vSunW.y);
  float row = q.y > uSky.z ? 1.0 : 0.0;
  float fi = clamp(floor((q.x - uSky.x) / uSky.y + 0.5), 0.0, uSky.w - 1.0);
  vec2 c = vec2(uSky.x + fi * uSky.y, mix(uSkyZ.x, uSkyZ.y, row));
  vec2 d = abs(q - c) - uSkyHalf;
  float inside = 1.0 - smoothstep(0.0, 0.8, max(d.x, d.y));
  return mix(uSkyMean, uSkyDim[int(fi + row * uSky.w)], inside);
}

// Irradiance from nine coefficients per colour (L2 spherical harmonics, already convolved with
// the cosine lobe), in the order the probes store them.
vec3 shEval(vec3 c0, vec3 c1, vec3 c2, vec3 c3, vec3 c4, vec3 c5, vec3 c6, vec3 c7, vec3 c8, vec3 n) {
  vec3 r = c0 * 0.282095;
  r += c1 * 0.488603 * n.y;
  r += c2 * 0.488603 * n.z;
  r += c3 * 0.488603 * n.x;
  r += c4 * 1.092548 * n.x * n.y;
  r += c5 * 1.092548 * n.y * n.z;
  r += c6 * 0.315392 * (3.0 * n.z * n.z - 1.0);
  r += c7 * 1.092548 * n.x * n.z;
  r += c8 * 0.546274 * (n.x * n.x - n.y * n.y);
  return max(r, vec3(0.0));
}

// Irradiance from the probe grid round this spot.
vec3 giIrr(vec3 n) {
  vec2 g = clamp((vSunW.xz - uGiBox.xy) * uGiBox.zw, vec2(0.0), uGiN - 1.0) + 0.5;
  float w = clamp((vSunW.y - uGiY.x) / (uGiY.y - uGiY.x), 0.0, 1.0) * 0.5 + 0.25;
  float tw = 1.0 / (7.0 * uGiN.x);
  float v = g.y / uGiN.y;
  vec4 t0 = texture(uGiMap, vec3(g.x * tw, v, w));
  vec4 t1 = texture(uGiMap, vec3((g.x + uGiN.x) * tw, v, w));
  vec4 t2 = texture(uGiMap, vec3((g.x + 2.0 * uGiN.x) * tw, v, w));
  vec4 t3 = texture(uGiMap, vec3((g.x + 3.0 * uGiN.x) * tw, v, w));
  vec4 t4 = texture(uGiMap, vec3((g.x + 4.0 * uGiN.x) * tw, v, w));
  vec4 t5 = texture(uGiMap, vec3((g.x + 5.0 * uGiN.x) * tw, v, w));
  vec4 t6 = texture(uGiMap, vec3((g.x + 6.0 * uGiN.x) * tw, v, w));
  return shEval(t0.rgb, vec3(t0.a, t1.rg), vec3(t1.ba, t2.r), t2.gba, t3.rgb, vec3(t3.a, t4.rg), vec3(t4.ba, t5.r), t5.gba, t6.rgb, n);
}

// The hall's light from all round (hemisphere light and environment) is the same everywhere;
// the probes say how this spot differs from the hall's average, facing this way: brighter by a
// sun patch, darker in a corner or under the loop, tinted by a coloured machine close by.
void giApply(inout vec3 irr, inout vec3 ibl, vec3 nView) {
  irr *= uAmb;
  ibl *= uAmb;
  if (uGi < 0.001) return;
  vec3 n = inverseTransformDirection(nView, viewMatrix);
  vec3 ref = shEval(uGiRef[0], uGiRef[1], uGiRef[2], uGiRef[3], uGiRef[4], uGiRef[5], uGiRef[6], uGiRef[7], uGiRef[8], n);
  vec3 k = clamp(giIrr(n) / max(ref, vec3(1e-3)), 0.45, 2.5);
  k = mix(vec3(1.0), k, uGi);
  irr *= k;
  ibl *= k;
}
`;

/**
 * Lets a lit material take the Day sun: cloud dimming on the key light and the probes' bounce
 * light on the light from all round. Off (no change at all) outside Day.
 */
export function sunlit(m: THREE.MeshStandardMaterial): void {
  if (m.userData.sunlit) return;
  m.userData.sunlit = true;
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    Object.assign(sh.uniforms, SUN);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSunW;').replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      {
        vec4 sunP = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          sunP = instanceMatrix * sunP;
        #endif
        vSunW = (modelMatrix * sunP).xyz;
      }`,
    );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <lights_pars_begin>', `#include <lights_pars_begin>\n${FRAG_HEAD}`)
      .replace('#include <lights_fragment_begin>', LIGHTS_BEGIN)
      .replace('#include <lights_fragment_end>', 'giApply(irradiance, iblIrradiance, geometryNormal);\n#include <lights_fragment_end>');
  };
  const key = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => `${key()}-sun`;
}

// ---------- soft sun shadows ----------

/**
 * The baked sun shadow with a penumbra: the light's `shadow.radius` above 1.5 turns it on and says
 * how wide (texels of blur per unit of shadow depth between caster and receiver). The live
 * shadows keep radius 1 and the stock filter.
 */
export const SOFT_SUN_RADIUS = 45;

(() => {
  const key = '#elif defined( SHADOWMAP_TYPE_PCF_SOFT )';
  let s = THREE.ShaderChunk.shadowmap_pars_fragment;
  const at = s.indexOf(key);
  const end = s.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )');
  if (at < 0 || end < 0) throw new Error('sunlight: three.js shadow chunk changed');
  const body = s.slice(at + key.length, end);
  // The stock filter, on a grid `sz` texels wide (1: the stock filter itself).
  const scaled = body
    .replace('float dx = texelSize.x;', 'texelSize *= sz;\n\t\t\tfloat dx = texelSize.x;')
    .replace('vec2 f = fract( uv * shadowMapSize + 0.5 );', 'vec2 f = fract( uv * shadowMapSize / sz + 0.5 );');
  if (scaled === body) throw new Error('sunlight: three.js soft shadow filter changed');
  const soft = `${key}
			float sz = 1.0;
			if ( shadowRadius > 1.5 ) {
				// Find the casters round this spot (five taps) and how far above it they are.
				vec2 ts = vec2( 1.0 ) / shadowMapSize;
				float sum = 0.0, n = 0.0;
				for ( int k = 0; k < 5; k ++ ) {
					vec2 o = k == 0 ? vec2( 0.0 ) : vec2( k < 3 ? 1.0 : - 1.0, ( k == 1 || k == 3 ) ? 1.0 : - 1.0 ) * 3.5;
					float d = unpackRGBAToDepth( texture2D( shadowMap, shadowCoord.xy + o * ts ) );
					if ( d < shadowCoord.z ) { sum += d; n += 1.0; }
				}
				if ( n > 0.5 ) sz = clamp( ( shadowCoord.z - sum / n ) * shadowRadius, 1.0, 4.0 );
			}
${scaled}`;
  THREE.ShaderChunk.shadowmap_pars_fragment = s.slice(0, at) + soft + s.slice(end);
})();
