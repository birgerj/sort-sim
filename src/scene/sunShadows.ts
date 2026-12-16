import * as THREE from 'three';
import { SUN, MAX_SKY } from './sunlight';

/**
 * Sun shadows for what moves, in Day. The baked sun shadow leaves out people, forklifts, robots
 * and roll cages (they would have to be drawn into it every frame); they keep their soft contact
 * shadow. Where one of them stands in a sun patch, this adds the long shadow it throws away from
 * the sun: a soft ellipse on the floor, as long as the thing is tall over the tangent of the sun's
 * height. The patch itself is the mask: each pixel of a shadow checks (as the lit materials do)
 * whether the sun falls there through a roof light, and how much a cloud dims it, so a shadow ends
 * where the patch ends. One draw call for all of them.
 */

const MAX = 96;

export interface SunCaster {
  obj: THREE.Object3D;
  /** Contact shadow size (across, along): a hint for the width. */
  w: number;
  d: number;
  /** Height, measured the first time it is needed. */
  h?: number;
}

const VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vW;
void main() {
  vUv = uv;
  vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const FRAG = /* glsl */ `
uniform vec3 uSunUp;
uniform float uRoofY;
uniform vec4 uSky;
uniform vec2 uSkyZ;
uniform vec2 uSkyHalf;
uniform float uSkyDim[${MAX_SKY}];
uniform float uStrength;
varying vec2 vUv;
varying vec3 vW;
void main() {
  // An ellipse along the shadow, darkest near the feet.
  vec2 e = vec2((vUv.x - 0.5) * 2.0, (vUv.y - 0.5) * 2.0);
  float shape = 1.0 - smoothstep(0.55, 1.0, length(e));
  shape *= mix(1.0, 0.55, vUv.y);
  // Is this spot in a sun patch? Up along the sun to the roof: inside a roof light's opening?
  vec2 q = vW.xz + uSunUp.xz / max(uSunUp.y, 0.05) * (uRoofY - vW.y);
  float row = q.y > uSky.z ? 1.0 : 0.0;
  float fi = clamp(floor((q.x - uSky.x) / uSky.y + 0.5), 0.0, uSky.w - 1.0);
  vec2 c = vec2(uSky.x + fi * uSky.y, mix(uSkyZ.x, uSkyZ.y, row));
  vec2 d = abs(q - c) - uSkyHalf;
  float lit = (1.0 - smoothstep(-0.25, 0.25, max(d.x, d.y))) * uSkyDim[int(fi + row * uSky.w)];
  float a = uStrength * shape * lit;
  if (a < 0.004) discard;
  gl_FragColor = vec4(0.0, 0.0, 0.0, a);
}
`;

export class MoverShadows {
  readonly mesh: THREE.InstancedMesh;
  private readonly strength = { value: 0.5 };
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly box = new THREE.Box3();
  private readonly y = new THREE.Vector3(0, 1, 0);

  constructor() {
    // A flat quad: across x (−0.5…0.5), along z (0…1) from the feet.
    const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5);
    // (Plane uv y runs against z after the turn: flip it so 0 is at the feet.)
    const uv = g.attributes.uv!;
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...SUN, uStrength: this.strength },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.InstancedMesh(g, mat, MAX);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
    this.mesh.userData.noInk = true;
    this.mesh.userData.noAo = true;
  }

  /** Writes a shadow for every caster standing in (or near) a sun patch. `on` false hides them all. */
  update(casters: Iterable<SunCaster>, on: boolean, patches: { x: number; z: number }[], halfW: number, halfD: number, dir: THREE.Vector3, power: number): void {
    const im = this.mesh;
    if (!on) {
      im.count = 0;
      return;
    }
    this.strength.value = 0.42 * power;
    const horiz = Math.hypot(dir.x, dir.z);
    // Shadows point away from the sun, along the floor.
    const ax = -dir.x / (horiz || 1);
    const az = -dir.z / (horiz || 1);
    const yaw = Math.atan2(ax, az);
    this.q.setFromAxisAngle(this.y, yaw);
    const slope = horiz / Math.max(dir.y, 0.05);
    let n = 0;
    for (const c of casters) {
      if (n >= MAX) break;
      const o = c.obj;
      if (!o.visible || !o.parent) continue;
      const e = o.matrixWorld.elements;
      const x = e[12]!;
      const y = e[13]!;
      const z = e[14]!;
      // (On the floor only: not up on the balcony or in a trailer bed.)
      if (y > 0.4 || y < -0.2) continue;
      if (c.h === undefined) {
        this.box.setFromObject(o);
        const h = this.box.isEmpty() ? 0 : this.box.max.y - this.box.min.y;
        c.h = h > 0.2 && h < 4 ? h : c.w * c.d < 1 ? 1.7 : 1;
      }
      const len = c.h * slope;
      let near = false;
      for (const pt of patches) {
        if (Math.abs(x - pt.x) < halfW + len && Math.abs(z - pt.z) < halfD + len) {
          near = true;
          break;
        }
      }
      if (!near) continue;
      const wide = Math.min(c.w, c.d) * 0.75;
      // Start a little behind the feet, so the shadow grows out from under them.
      this.p.set(x - ax * wide * 0.3, 0.032, z - az * wide * 0.3);
      this.s.set(wide, 1, len + wide * 0.5);
      this.m.compose(this.p, this.q, this.s);
      im.setMatrixAt(n++, this.m);
    }
    im.count = n;
    if (n) im.instanceMatrix.needsUpdate = true;
  }
}
