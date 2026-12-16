// Light for the realistic day look ("Day"): what makes the hall read as a photographed space
// rather than objects lit in a void.
//
// - The hall's own reflection: once the Day hall is built, a cube camera in the middle of the
//   hall takes a picture all round (people, parcels and vehicles hidden), and every lit surface
//   reflects that instead of a generic room. The picture is "box projected": a reflection is
//   looked up where the reflected ray meets the hall's walls, floor or roof, not as if the walls
//   were infinitely far away, so a floor reflects the wall next to it in the right place.
// - Specular anti-aliasing: where the surface's normal changes faster than a pixel (fine relief,
//   rounded edges, far away), a sharp highlight would flicker; the roughness is widened by as much.
// - Height fog: a faint haze that thickens towards the roof and gives the long hall its depth.
// - The floor's finish: sealed concrete with a thin clear coat (less of it where wheels have worn
//   it), no repeat to be seen in its picture, wet patches where the scrubber has been, and on
//   quality high a planar reflection in the coat.
// - Dust motes drifting in the shafts of daylight.
//
// Everything is gated by `REAL` (realDay.ts), so the drawn day and the night are untouched.
import * as THREE from 'three';
import { REAL } from './realDay';
import { RL_D, RL_W, type RoofLight } from './roof';

/** The hall's box for the box projection, and where the cube picture was taken. */
export const PROBE = {
  on: { value: 0 },
  min: { value: new THREE.Vector3() },
  max: { value: new THREE.Vector3() },
  pos: { value: new THREE.Vector3() },
  /**
   * Gain on the picture's diffuse and specular light: the look was set up with a bright generic
   * room, and the hall's own picture (lit by the same lamps) is darker; this keeps the exposure.
   */
  gain: { value: new THREE.Vector2(1.8, 1.4) },
};

/** Height fog: density at the floor and at the roof (per metre), the roof's height and the haze's colour. */
export const HAZE = {
  floor: { value: 0.0012 },
  roof: { value: 0.006 },
  top: { value: 11 },
  color: { value: new THREE.Color(0xd9d3c8) },
};

/** World position from the view position (both shaders have vViewPosition and viewMatrix). */
const WORLD_POS = /* glsl */ `(vec4(-vViewPosition, 0.0) * viewMatrix).xyz + cameraPosition`;

/** The cube picture's reflection, box projected (patched into three's own IBL lookup). */
const BOX_PROJECTED = THREE.ShaderChunk.envmap_physical_pars_fragment
  .replace('return PI * envMapColor.rgb * envMapIntensity;', 'return PI * envMapColor.rgb * envMapIntensity * (uProbeOn > 0.5 ? uProbeGain.x : 1.0);')
  .replace('return envMapColor.rgb * envMapIntensity;', 'return envMapColor.rgb * envMapIntensity * (uProbeOn > 0.5 ? uProbeGain.y : 1.0);')
  .replace(
  'reflectVec = inverseTransformDirection( reflectVec, viewMatrix );',
  `reflectVec = inverseTransformDirection( reflectVec, viewMatrix );
  if (uProbeOn > 0.5) {
    vec3 bpP = ${WORLD_POS};
    // Only for surfaces inside the box (the wing and the yard keep the plain lookup).
    if (all(greaterThan(bpP, uProbeMin - 0.05)) && all(lessThan(bpP, uProbeMax + 0.05))) {
      vec3 bpR = reflectVec;
      vec3 bpT = max((uProbeMax - bpP) / bpR, (uProbeMin - bpP) / bpR);
      float bpD = min(min(bpT.x, bpT.y), bpT.z);
      vec3 bpDir = normalize(bpP + bpR * bpD - uProbePos);
      // Rough surfaces gather from a wide cone: the correction matters less there.
      reflectVec = normalize(mix(bpDir, bpR, roughness * roughness));
    }
  }`,
);

/**
 * The Day lighting patch for a lit material: box-projected reflections of the hall, specular
 * anti-aliasing and height fog. Every material that takes `bevel` takes this too (same
 * programs shared), and the hall's own surfaces.
 */
export function hallLight(m: THREE.MeshStandardMaterial): void {
  if (m.userData.hallLight) return;
  m.userData.hallLight = true;
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    sh.uniforms.uProbeOn = PROBE.on;
    sh.uniforms.uProbeMin = PROBE.min;
    sh.uniforms.uProbeMax = PROBE.max;
    sh.uniforms.uProbePos = PROBE.pos;
    sh.uniforms.uProbeGain = PROBE.gain;
    sh.uniforms.uHazeFloor = HAZE.floor;
    sh.uniforms.uHazeRoof = HAZE.roof;
    sh.uniforms.uHazeTop = HAZE.top;
    sh.uniforms.uHazeCol = HAZE.color;
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <envmap_physical_pars_fragment>',
        `uniform float uProbeOn;
        uniform vec3 uProbeMin;
        uniform vec3 uProbeMax;
        uniform vec3 uProbePos;
        uniform vec2 uProbeGain;
        uniform float hlReal;
        uniform float uHazeFloor;
        uniform float uHazeRoof;
        uniform float uHazeTop;
        uniform vec3 uHazeCol;
        ${BOX_PROJECTED}`,
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
        if (hlReal > 0.001) {
          // Specular anti-aliasing (Kaplanyan): the spread of the shading normal over the pixel,
          // and the shortening of a mip-mapped normal map (Toksvig), widen the highlight.
          vec3 saDx = dFdx(normal);
          vec3 saDy = dFdy(normal);
          float saVar = 0.25 * (dot(saDx, saDx) + dot(saDy, saDy));
          #ifdef USE_NORMALMAP_TANGENTSPACE
            float saLen = length(texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0);
            saVar += clamp((1.0 - saLen) / max(saLen, 0.05), 0.0, 1.0) * min(1.0, dot(normalScale, normalScale) * 0.5);
          #endif
          float saA = material.roughness * material.roughness;
          float saA2 = clamp(saA * saA + min(2.0 * saVar, 0.18) * hlReal, 0.0, 1.0);
          material.roughness = sqrt(sqrt(saA2));
        }`,
      )
      .replace(
        '#include <fog_fragment>',
        `#include <fog_fragment>
        if (hlReal > 0.001) {
          // Height fog: the haze thickens linearly with height, so the optical depth along the
          // view ray is its length times the density at the ray's mean height.
          vec3 hzP = ${WORLD_POS};
          float hzY = clamp(0.5 * (hzP.y + cameraPosition.y), 0.0, uHazeTop) / uHazeTop;
          float hzK = length(vViewPosition) * mix(uHazeFloor, uHazeRoof, hzY * hzY);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, uHazeCol, (1.0 - exp(-hzK)) * hlReal);
        }`,
      );
    // (Named apart from the other patches' uReal: each declares its own.)
    sh.uniforms.hlReal = REAL;
  };
  const key = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => `${key()}-hl`;
}

/** Floor uniforms: the planar reflection (quality high), the wet map and how far the trail has dried. */
export const FLOOR_FX = {
  planarOn: { value: 0 },
  planar: { value: null as THREE.Texture | null },
  planarMat: { value: new THREE.Matrix4() },
  planarPx: { value: new THREE.Vector2(1 / 512, 1 / 288) },
  wet: { value: null as THREE.Texture | null },
  /** Where the wet map lies: x0, z0, 1/width, 1/depth (metres). */
  wetBox: { value: new THREE.Vector4(0, 0, 0, 0) },
  /** 0 just wet … 1 dry: the scrubber's trail dries from its rim inwards. */
  dry: { value: 1 },
};

/**
 * The hall floor's finish (a MeshPhysicalMaterial with a clear coat): sealed, power-trowelled
 * concrete has a thin glossy coat that wheels wear dull; wet patches are darker and mirror-like.
 *
 * The floor's picture covers a tile of 2 × 2 slabs; to hide the repeat, every slab takes one of
 * the tile's four slabs, turned a quarter, half or three quarters and maybe mirrored (32 ways).
 * Slabs meet at saw-cut joints, so the change of picture falls on a joint and shows no seam.
 * `slabsPerUv` is how many slabs one unit of the picture's coordinates covers.
 */
export function floorFinish(m: THREE.MeshPhysicalMaterial, slabsPerUv = 2): void {
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    sh.uniforms.ffReal = REAL;
    sh.uniforms.uPlanarOn = FLOOR_FX.planarOn;
    sh.uniforms.uPlanar = FLOOR_FX.planar;
    sh.uniforms.uPlanarMat = FLOOR_FX.planarMat;
    sh.uniforms.uPlanarPx = FLOOR_FX.planarPx;
    sh.uniforms.uWet = FLOOR_FX.wet;
    sh.uniforms.uWetBox = FLOOR_FX.wetBox;
    sh.uniforms.uDry = FLOOR_FX.dry;
    const sample = (tex: string, uv: string) => `textureGrad(${tex}, ffUv(${uv}), ffDx, ffDy)`;
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float ffReal;
        uniform float uPlanarOn;
        uniform sampler2D uPlanar;
        uniform mat4 uPlanarMat;
        uniform vec2 uPlanarPx;
        uniform sampler2D uWet;
        uniform vec4 uWetBox;
        uniform float uDry;
        float ffHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 15731.743); }
        float ffNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(ffHash(i), ffHash(i + vec2(1.0, 0.0)), f.x), mix(ffHash(i + vec2(0.0, 1.0)), ffHash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        // The slab's own choice of picture: turn (0…3 quarters), mirror, and which slab of the tile.
        vec2 ffDx;
        vec2 ffDy;
        vec2 ffUv(vec2 uv) {
          vec2 s = uv * ${slabsPerUv.toFixed(1)};
          vec2 cell = floor(s);
          vec2 f = s - cell - 0.5;
          vec2 dx = dFdx(s);
          vec2 dy = dFdy(s);
          float turn = floor(ffHash(cell) * 4.0);
          float flip = step(0.5, ffHash(cell + 7.1));
          vec2 src = floor(vec2(ffHash(cell + 3.3), ffHash(cell + 5.9)) * 2.0);
          if (flip > 0.5) { f.x = -f.x; dx.x = -dx.x; dy.x = -dy.x; }
          for (int k = 0; k < 3; k++) {
            if (float(k) < turn) { f = vec2(-f.y, f.x); dx = vec2(-dx.y, dx.x); dy = vec2(-dy.y, dy.x); }
          }
          ffDx = dx / ${slabsPerUv.toFixed(1)};
          ffDy = dy / ${slabsPerUv.toFixed(1)};
          return (src + f + 0.5) / ${slabsPerUv.toFixed(1)};
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `vec3 ffP = (vec4(-vViewPosition, 0.0) * viewMatrix).xyz + cameraPosition;
        float ffWet = 0.0;
        if (ffReal > 0.001 && uWetBox.z > 0.0) {
          vec2 wuv = (ffP.xz - uWetBox.xy) * uWetBox.zw;
          if (wuv.x > 0.0 && wuv.x < 1.0 && wuv.y > 0.0 && wuv.y < 1.0) {
            vec2 w = texture2D(uWet, wuv).rg;
            // A ragged rim: the trail dries from its edge inwards, the puddles keep theirs.
            float n = ffNoise(ffP.xz * 3.0) * 0.6 + ffNoise(ffP.xz * 11.0) * 0.4;
            float trail = smoothstep(0.06 + 0.9 * uDry, 0.16 + 0.9 * uDry, w.r * (0.8 + 0.4 * n));
            float pool = smoothstep(0.42, 0.5, w.g * (0.7 + 0.6 * n));
            ffWet = max(trail, pool) * ffReal;
          }
        }
        #ifdef USE_MAP
          vec4 sampledDiffuseColor = ${sample('map', 'vMapUv')};
          diffuseColor *= sampledDiffuseColor;
        #endif
        // Wet concrete is darker: the water fills the pores.
        diffuseColor.rgb *= 1.0 - 0.45 * ffWet;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = roughness;
        #ifdef USE_ROUGHNESSMAP
          roughnessFactor *= ${sample('roughnessMap', 'vRoughnessMapUv')}.g;
        #endif
        roughnessFactor = mix(roughnessFactor, 0.08, ffWet);`,
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          // The coat is dullest where the floor is roughest (the wheel ways and the stains), and
          // gone where the picture says the concrete is worn bare; water is a perfect coat.
          float ffCoat = smoothstep(1.0, 0.55, roughnessFactor);
          material.clearcoat = mix(material.clearcoat * ffCoat, 1.0, ffWet) * ffReal;
          material.clearcoatRoughness = mix(material.clearcoatRoughness, 0.0525, ffWet);
        #endif`,
      )
      .replace(
        '#include <lights_fragment_maps>',
        `#include <lights_fragment_maps>
        #ifdef USE_CLEARCOAT
          if (uPlanarOn > 0.5) {
            // The planar reflection in the coat, blurred by the coat's roughness (5 taps in a cross).
            vec4 pc = uPlanarMat * vec4(ffP, 1.0);
            vec2 puv = pc.xy / pc.w;
            if (pc.w > 0.0 && puv.x > 0.0 && puv.x < 1.0 && puv.y > 0.0 && puv.y < 1.0) {
              vec2 pr = uPlanarPx * (1.0 + 40.0 * material.clearcoatRoughness);
              vec3 ps = texture2D(uPlanar, puv).rgb * 2.0;
              ps += texture2D(uPlanar, puv + vec2(pr.x, 0.0)).rgb;
              ps += texture2D(uPlanar, puv - vec2(pr.x, 0.0)).rgb;
              ps += texture2D(uPlanar, puv + vec2(0.0, pr.y)).rgb;
              ps += texture2D(uPlanar, puv - vec2(0.0, pr.y)).rgb;
              // Fades out towards the picture's edge, where the reflection has nothing to show.
              vec2 pe = min(puv, 1.0 - puv);
              float pk = smoothstep(0.0, 0.06, min(pe.x, pe.y));
              clearcoatRadiance = mix(clearcoatRadiance, ps / 6.0, pk);
            }
          }
        #endif`,
      );
  };
  const key = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => `${key()}-floor${slabsPerUv}`;
}

/**
 * Wet floor as a picture of the floor plan: red is the scrubber's fresh trail (soft, highest
 * along its middle, so it dries from the rim inwards), green the puddles that stay. Drawn only
 * when the trail changes; the floor reads it (`floorFinish`).
 */
export class WetMap {
  readonly target: THREE.WebGLRenderTarget;
  private readonly scene = new THREE.Scene();
  private readonly cam: THREE.OrthographicCamera;
  private readonly trail: THREE.InstancedMesh;
  private readonly source: THREE.InstancedMesh;
  private drawn = -1;

  constructor(x0: number, z0: number, x1: number, z1: number, pxPerM: number, trail: THREE.InstancedMesh, pools: [number, number, number, number, number][]) {
    const w = Math.ceil((x1 - x0) * pxPerM);
    const h = Math.ceil((z1 - z0) * pxPerM);
    // (Two channels of bytes: 3 MB for the whole hall at 8 texels a metre.)
    this.target = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, format: THREE.RGFormat });
    this.target.texture.minFilter = THREE.LinearFilter;
    // Looking straight up from under the floor: the picture's x is world x, its y world z.
    this.cam = new THREE.OrthographicCamera(x0, x1, z1, z0, -10, 10);
    this.cam.position.set(0, -1, 0);
    this.cam.up.set(0, 0, 1);
    this.cam.lookAt(0, 0, 0);
    this.cam.updateMatrixWorld();
    FLOOR_FX.wetBox.value.set(x0, z0, 1 / (x1 - x0), 1 / (z1 - z0));
    FLOOR_FX.wet.value = this.target.texture;
    const blobMat = (channel: THREE.Vector3) =>
      new THREE.ShaderMaterial({
        uniforms: { uCh: { value: channel } },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            vec4 p = vec4(position, 1.0);
            #ifdef USE_INSTANCING
              p = instanceMatrix * p;
            #endif
            gl_Position = projectionMatrix * viewMatrix * modelMatrix * p;
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uCh;
          varying vec2 vUv;
          void main() {
            // Highest along the middle (x runs across a trail piece), soft at the ends.
            vec2 d = abs(vUv - 0.5) * 2.0;
            float v = (1.0 - smoothstep(0.0, 1.0, d.x)) * (1.0 - smoothstep(0.4, 1.0, d.y));
            gl_FragColor = vec4(uCh * v, 1.0);
          }`,
        blending: THREE.CustomBlending,
        blendEquation: THREE.MaxEquation,
        depthTest: false,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
    // The trail: the scrubber's own instances (same matrices), as wide as its squeegee: the
    // drawn day's sheen is a metre wide, the water band about 75 cm.
    const t = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.75, 0.4), blobMat(new THREE.Vector3(1, 0, 0)), trail.instanceMatrix.count);
    t.instanceMatrix = trail.instanceMatrix;
    t.frustumCulled = false;
    this.trail = t;
    this.source = trail;
    this.scene.add(t);
    // The puddles: soft ovals (x, z, length, width, turn).
    const pm = blobMat(new THREE.Vector3(0, 1, 0));
    const pg = new THREE.PlaneGeometry(1, 1);
    for (const [x, z, l, wd, a] of pools) {
      const p = new THREE.Mesh(pg, pm);
      p.position.set(x, 0, z);
      p.rotation.set(-Math.PI / 2, 0, a);
      p.scale.set(l, wd, 1);
      p.updateMatrixWorld();
      this.scene.add(p);
    }
    this.scene.matrixWorldAutoUpdate = false;
  }

  /** Draw again if the trail has changed. */
  update(renderer: THREE.WebGLRenderer): void {
    const n = this.source.count;
    const v = this.source.instanceMatrix.version + n * 1e6;
    if (v === this.drawn) return;
    this.drawn = v;
    this.trail.count = n;
    // The scrubber is part of a group that may stand elsewhere: its world matrix carries over.
    this.trail.matrixWorld.copy(this.source.matrixWorld);
    const was = renderer.getRenderTarget();
    const clear = renderer.getClearColor(new THREE.Color());
    const alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(this.target);
    renderer.setClearColor(0x000000, 1);
    renderer.clear(true, false, false);
    renderer.render(this.scene, this.cam);
    renderer.setRenderTarget(was);
    renderer.setClearColor(clear, alpha);
  }
}

/**
 * The hall's reflection picture (see the top of this file). `capture` takes all six faces at
 * once; `step` takes one face per call and swaps the new picture in after the sixth, so a
 * fresh picture costs one extra (small) scene render per frame for a few frames.
 */
export class HallProbe {
  private readonly cube: THREE.WebGLCubeRenderTarget;
  private readonly cam: THREE.CubeCamera;
  private readonly pmrem: THREE.PMREMGenerator;
  private env: THREE.WebGLRenderTarget | null = null;
  private face = -1;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    pos: THREE.Vector3,
    min: THREE.Vector3,
    max: THREE.Vector3,
    size = 256,
  ) {
    this.cube = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false });
    this.cam = new THREE.CubeCamera(0.3, 400, this.cube);
    this.cam.position.copy(pos);
    // (CubeCamera only points its six cameras on its first update(): done here, as faces are drawn one by one.)
    this.cam.coordinateSystem = renderer.coordinateSystem;
    this.cam.updateCoordinateSystem();
    this.cam.updateMatrixWorld(true);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    PROBE.pos.value.copy(pos);
    PROBE.min.value.copy(min);
    PROBE.max.value.copy(max);
  }

  /** The current picture (null until the first capture). */
  get texture(): THREE.Texture | null {
    return this.env?.texture ?? null;
  }

  /** Whether a capture is under way. */
  get busy(): boolean {
    return this.face >= 0;
  }

  /** Take all six faces now and make the picture. */
  capture(scene: THREE.Scene, hide: () => () => void): THREE.Texture {
    const back = hide();
    for (let f = 0; f < 6; f++) this.renderFace(scene, f);
    back();
    return this.finish();
  }

  /** Start a capture spread over the next frames. */
  begin(): void {
    this.face = 0;
  }

  /** One face per call; gives the new picture after the last, else null. */
  step(scene: THREE.Scene, hide: () => () => void): THREE.Texture | null {
    if (this.face < 0) return null;
    const back = hide();
    this.renderFace(scene, this.face);
    back();
    if (++this.face < 6) return null;
    this.face = -1;
    return this.finish();
  }

  private renderFace(scene: THREE.Scene, f: number): void {
    const r = this.renderer;
    const cam = this.cam.children[f] as THREE.PerspectiveCamera;
    const was = r.getRenderTarget();
    const wasFace = r.getActiveCubeFace();
    const wasMip = r.getActiveMipmapLevel();
    const xr = r.xr.enabled;
    r.xr.enabled = false;
    r.setRenderTarget(this.cube, f);
    r.render(scene, cam);
    r.setRenderTarget(was, wasFace, wasMip);
    r.xr.enabled = xr;
  }

  private finish(): THREE.Texture {
    const old = this.env;
    this.env = this.pmrem.fromCubemap(this.cube.texture);
    old?.dispose();
    return this.env.texture;
  }
}

/**
 * Dust in the daylight: specks that drift in the shafts under the roof lights and catch the sun,
 * one draw call. They live in the shafts' own space (across, along, height), so they follow the
 * shafts' slant (`uShift`, the shaft's sideways shift from roof to floor); a speck wanders on a
 * slow loop that takes four bars, and twinkles as it turns.
 */
export function dustMotes(lights: RoofLight[], roofY: number, shift: { value: THREE.Vector2 }, strength: { value: number }, perLight = 400): THREE.Points {
  let s = 91;
  const r = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  const n = lights.length * perLight;
  const base = new Float32Array(n * 3);
  const shaft = new Float32Array(n * 3);
  const phase = new Float32Array(n * 2);
  let k = 0;
  for (const l of lights) {
    for (let i = 0; i < perLight; i++, k++) {
      base[k * 3] = l.x;
      base[k * 3 + 1] = 0;
      base[k * 3 + 2] = l.z;
      // Across the shaft (−0.5…0.5 of its width and depth) and up it (0 floor … 1 roof), denser low down.
      shaft[k * 3] = r() - 0.5;
      shaft[k * 3 + 1] = r() - 0.5;
      shaft[k * 3 + 2] = 0.08 + 0.8 * Math.pow(r(), 1.3);
      phase[k * 2] = r();
      phase[k * 2 + 1] = 0.5 + r();
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(base, 3));
  g.setAttribute('shaft', new THREE.BufferAttribute(shaft, 3));
  g.setAttribute('phase', new THREE.BufferAttribute(phase, 2));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uBar: { value: 0 },
      // How far the foot of a shaft lies from under its roof light: shared with the shafts, so it follows the sun.
      uShift: shift,
      uSize: { value: new THREE.Vector3(RL_W, roofY, RL_D) },
      // Pixels per metre at one metre away (set from the screen by the scene).
      uScale: { value: 800 },
      uCol: { value: new THREE.Color(1.0, 0.95, 0.85) },
      // The shafts' brightness (follows the sun's power): the specks only shine as much as the beam.
      uStrength: strength,
      uReal: REAL,
    },
    vertexShader: /* glsl */ `
      attribute vec3 shaft;
      attribute vec2 phase;
      uniform float uBar;
      uniform vec2 uShift;
      uniform vec3 uSize;
      uniform float uScale;
      varying float vA;
      void main() {
        // A slow loop of four bars per speck (each its own start and pace), a little sink and rise.
        float t = (uBar / 4.0) * phase.y + phase.x;
        float a = 6.2832 * t;
        vec3 q = shaft + vec3(0.07 * sin(a), 0.07 * cos(a * 0.7 + 1.3), 0.012 * sin(a * 0.5 + 2.0));
        vec3 p = position;
        p.x += q.x * uSize.x + uShift.x * (1.0 - q.z);
        p.z += q.y * uSize.z + uShift.y * (1.0 - q.z);
        p.y = q.z * uSize.y;
        // Only inside the shaft: fades towards its sides, and like the shaft, under the roof most.
        vec2 side = 1.0 - smoothstep(0.32, 0.5, abs(q.xy));
        float tw = 0.55 + 0.45 * sin(a * 3.0 + phase.x * 20.0);
        vA = side.x * side.y * smoothstep(0.05, 0.25, q.z) * tw;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        // Specks that catch the sun look bigger than they are (about 2 cm); at least a pixel, and a
        // pixel-sized speck far off gets fainter instead.
        float px = uScale * 0.02 / max(-mv.z, 0.1);
        vA *= clamp(px, 0.25, 1.0);
        gl_PointSize = clamp(px, 1.0, 4.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uCol;
      uniform float uReal;
      uniform float uStrength;
      varying float vA;
      void main() {
        vec2 d = gl_PointCoord - 0.5;
        float f = 1.0 - smoothstep(0.2, 0.5, length(d));
        gl_FragColor = vec4(uCol * (0.7 * vA * f * uReal * clamp(uStrength / 0.18, 0.0, 1.5)), 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const p = new THREE.Points(g, mat);
  p.frustumCulled = false;
  p.userData.noInk = true;
  p.renderOrder = 6;
  return p;
}
