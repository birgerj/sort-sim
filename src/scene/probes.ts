import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { SUN } from './sunlight';

/**
 * Baked bounce light for the realistic day: a grid of light probes over the floor plan.
 *
 * Every probe looks all round (six small pictures, a cube) at the hall as it is drawn in Day, with
 * the baked sun shadow: the sun patches on the floor, the teal sorter, the orange scan tunnels,
 * the dark under the loop. What it sees is boiled down to nine numbers per colour (L2 spherical
 * harmonics: light from every direction, as smooth as diffuse light is), already turned into the
 * light that falls on a surface facing any way. The grid is kept as a small 3D texture (x, z and
 * two heights) that lit materials read with seven filtered look-ups per pixel (`sunlit` in
 * sunlight.ts), together with the average over the hall (`SUN.uGiRef`): a spot is lit by the
 * hall's light from all round in the ratio of its own probes to that average.
 *
 * The pictures are drawn a few per frame, within a time budget, so the bake never holds up a
 * frame for long; a new bake fades in over the old one. Probes outside the hall, or that see
 * almost nothing (inside a solid machine), take their neighbours' light instead, so the walls do
 * not leak the dark (or the daylight) of the outside in.
 */

/** Pixels per cube face: plenty for light that is this smooth. */
const FACE = 16;
/** Probes per read-back (rows of the picture strip). */
const ROWS = 12;
/** How strongly the differences between probes show (1: as captured; less softens them). */
const CONTRAST = 1;
/** Groups of four numbers per probe (27 used: 9 coefficients × RGB). */
const GROUPS = 7;

export interface ProbeGrid {
  /** First probe (x, z) and the spacing (metres). */
  x0: number;
  z0: number;
  step: number;
  nx: number;
  nz: number;
  /** The two heights. */
  ys: [number, number];
  /** True where a probe stands inside the hall. */
  inside: (x: number, z: number) => boolean;
}

/** Hooks round each picture: put the sky where the probe is, hide what should not be seen. */
export interface ProbeHooks {
  before(pos: THREE.Vector3): void;
  after(): void;
}

interface Face {
  q: THREE.Quaternion;
  dirs: Float32Array;
}

/** Per texel of a face: its direction (in the face camera's frame) and solid angle. */
function faceTexels(): { dirs: Float32Array; w: Float32Array } {
  const dirs = new Float32Array(FACE * FACE * 3);
  const w = new Float32Array(FACE * FACE);
  for (let py = 0; py < FACE; py++) {
    for (let px = 0; px < FACE; px++) {
      const u = ((px + 0.5) / FACE) * 2 - 1;
      const v = ((py + 0.5) / FACE) * 2 - 1;
      const l = Math.hypot(u, v, 1);
      const i = py * FACE + px;
      dirs[i * 3] = u / l;
      dirs[i * 3 + 1] = v / l;
      dirs[i * 3 + 2] = -1 / l;
      w[i] = 4 / (FACE * FACE) / Math.pow(1 + u * u + v * v, 1.5);
    }
  }
  return { dirs, w };
}

/** The spherical-harmonics basis (the order the shader reads). */
function basis(x: number, y: number, z: number, out: Float32Array): void {
  out[0] = 0.282095;
  out[1] = 0.488603 * y;
  out[2] = 0.488603 * z;
  out[3] = 0.488603 * x;
  out[4] = 1.092548 * x * y;
  out[5] = 1.092548 * y * z;
  out[6] = 0.315392 * (3 * z * z - 1);
  out[7] = 1.092548 * x * z;
  out[8] = 0.546274 * (x * x - y * y);
}
/** Radiance to irradiance: the cosine lobe per band. */
const BAND = [Math.PI, (2 * Math.PI) / 3, (2 * Math.PI) / 3, (2 * Math.PI) / 3, Math.PI / 4, Math.PI / 4, Math.PI / 4, Math.PI / 4, Math.PI / 4];

export class ProbeBaker {
  readonly grid: ProbeGrid;
  /** The 3D texture the materials read (see `SUN.uGiMap`). */
  readonly texture: THREE.Data3DTexture;
  /** Per probe: 27 irradiance coefficients (normalised, see `finish`). */
  private shown: Float32Array;
  private from: Float32Array;
  private to: Float32Array | null = null;
  private fade = 1;
  private readonly half: Uint16Array<ArrayBuffer>;
  /** Probes that took their own pictures (inside the hall and not blocked). */
  private inside: Uint8Array;
  private readonly count: number;

  private readonly cam = new THREE.PerspectiveCamera(90, 1, 0.05, 70);
  private readonly faces: Face[] = [];
  private readonly texW: Float32Array;
  private readonly strip: THREE.WebGLRenderTarget;
  private readonly readT: THREE.WebGLRenderTarget;
  private readonly copy: FullScreenQuad;
  private readonly pixels: Float32Array;
  private readonly y = new Float32Array(9);

  /** The bake under way: next probe and face, probes waiting in the strip, the sums so far. */
  private job: { next: number; face: number; inStrip: number[]; sh: Float32Array; valid: Uint8Array; started: number; work: number; frames: number } | null = null;
  /** Timing of the last bake (ms of work, ms from start to end, frames). */
  last: { work: number; wall: number; frames: number; probes: number; longest: number } | null = null;
  private longest = 0;

  constructor(grid: ProbeGrid) {
    this.grid = grid;
    this.count = grid.nx * grid.nz * 2;
    this.shown = new Float32Array(this.count * 27);
    this.from = new Float32Array(this.count * 27);
    this.half = new Uint16Array(GROUPS * 4 * this.count);
    this.inside = new Uint8Array(this.count);
    this.texture = new THREE.Data3DTexture(this.half, GROUPS * grid.nx, grid.nz, 2);
    this.texture.format = THREE.RGBAFormat;
    this.texture.type = THREE.HalfFloatType;
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter;
    this.texture.wrapS = this.texture.wrapT = this.texture.wrapR = THREE.ClampToEdgeWrapping;
    this.texture.unpackAlignment = 1;
    this.texture.needsUpdate = true;

    const t = faceTexels();
    this.texW = t.w;
    // Six faces: the camera looks down −z of its own frame; turn it to each axis.
    const look: [THREE.Vector3, THREE.Vector3][] = [
      [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)],
      [new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0)],
      [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1)],
      [new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1)],
      [new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0)],
      [new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0)],
    ];
    const m = new THREE.Matrix4();
    for (const [dir, up] of look) {
      m.lookAt(new THREE.Vector3(), dir, up);
      const q = new THREE.Quaternion().setFromRotationMatrix(m);
      const dirs = new Float32Array(t.dirs.length);
      const v = new THREE.Vector3();
      for (let i = 0; i < FACE * FACE; i++) {
        v.set(t.dirs[i * 3]!, t.dirs[i * 3 + 1]!, t.dirs[i * 3 + 2]!).applyQuaternion(q);
        dirs[i * 3] = v.x;
        dirs[i * 3 + 1] = v.y;
        dirs[i * 3 + 2] = v.z;
      }
      this.faces.push({ q, dirs });
    }
    // Drawn as the hall is (half floats, linear light, no tone mapping), copied to full floats to read back.
    this.strip = new THREE.WebGLRenderTarget(FACE * 6, FACE * ROWS, { type: THREE.HalfFloatType, depthBuffer: true });
    this.readT = new THREE.WebGLRenderTarget(FACE * 6, FACE * ROWS, { type: THREE.FloatType, depthBuffer: false });
    this.copy = new FullScreenQuad(
      new THREE.ShaderMaterial({
        uniforms: { tMap: { value: this.strip.texture } },
        vertexShader: 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: 'uniform sampler2D tMap;\nvarying vec2 vUv;\nvoid main() { gl_FragColor = texture2D(tMap, vUv); }',
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.pixels = new Float32Array(FACE * 6 * FACE * ROWS * 4);
  }

  /** World position of probe `i` (layer-major: all of layer 0, then layer 1). */
  private probePos(i: number, out: THREE.Vector3): THREE.Vector3 {
    const g = this.grid;
    const layer = Math.floor(i / (g.nx * g.nz));
    const r = i - layer * g.nx * g.nz;
    const iz = Math.floor(r / g.nx);
    const ix = r - iz * g.nx;
    return out.set(g.x0 + ix * g.step, g.ys[layer]!, g.z0 + iz * g.step);
  }

  get baking(): boolean {
    return this.job !== null;
  }

  /** Starts a new bake (the old light stays until it is done). */
  start(now: number): void {
    this.job = { next: 0, face: 0, inStrip: [], sh: new Float32Array(this.count * 27), valid: new Uint8Array(this.count), started: now, work: 0, frames: 0 };
    this.longest = 0;
  }

  /**
   * Draws pictures for up to `budget` ms (at least one), reads back full strips. True when a bake
   * finished in this call (its light then starts to fade in).
   */
  step(renderer: THREE.WebGLRenderer, scene: THREE.Scene, layers: THREE.Layers, hooks: ProbeHooks, budget: number, now: number): boolean {
    const j = this.job;
    if (!j) return false;
    if (this.pending) this.collect(renderer);
    const t0 = performance.now();
    j.frames++;
    const keep = { target: renderer.getRenderTarget(), auto: renderer.autoClear };
    renderer.autoClear = true;
    this.cam.layers.mask = layers.mask;
    const pos = new THREE.Vector3();
    let done = false;
    let drew = false;
    while (!done && (!drew || performance.now() - t0 < budget)) {
      if (j.next >= this.count) {
        if (j.inStrip.length) this.readStrip(renderer, j);
        done = true;
        break;
      }
      this.probePos(j.next, pos);
      if (!this.grid.inside(pos.x, pos.z)) {
        j.next++;
        continue;
      }
      const row = j.inStrip.length;
      const f = j.face;
      this.cam.position.copy(pos);
      this.cam.quaternion.copy(this.faces[f]!.q);
      this.cam.updateMatrixWorld(true);
      hooks.before(pos);
      this.strip.viewport.set(f * FACE, row * FACE, FACE, FACE);
      this.strip.scissor.copy(this.strip.viewport);
      this.strip.scissorTest = true;
      renderer.setRenderTarget(this.strip);
      renderer.render(scene, this.cam);
      hooks.after();
      drew = true;
      if (++j.face === 6) {
        j.face = 0;
        j.inStrip.push(j.next);
        j.next++;
        if (j.inStrip.length === ROWS) {
          // A full strip is read back at the start of the next frame (`collect`), when the GPU has
          // long finished drawing it: reading it now would wait for this whole frame.
          this.pending = true;
          break;
        }
      }
    }
    this.strip.scissorTest = false;
    renderer.setRenderTarget(keep.target);
    renderer.autoClear = keep.auto;
    const spent = performance.now() - t0;
    j.work += spent;
    this.longest = Math.max(this.longest, spent);
    if (!done) return false;
    this.finish(j, now);
    return true;
  }

  /** A full strip waits to be read back. */
  private pending = false;

  /** Reads back a strip drawn in an earlier frame (call early in a frame). */
  collect(renderer: THREE.WebGLRenderer): void {
    const j = this.job;
    if (!this.pending || !j) return;
    this.pending = false;
    const t0 = performance.now();
    const keep = renderer.getRenderTarget();
    this.readStrip(renderer, j);
    renderer.setRenderTarget(keep);
    const spent = performance.now() - t0;
    j.work += spent;
    this.longest = Math.max(this.longest, spent);
  }

  /** Copies the strip to full floats, reads it back and adds every probe's pictures up. */
  private readStrip(renderer: THREE.WebGLRenderer, j: NonNullable<ProbeBaker['job']>): void {
    renderer.setRenderTarget(this.readT);
    this.copy.render(renderer);
    renderer.readRenderTargetPixels(this.readT, 0, 0, FACE * 6, FACE * ROWS, this.pixels);
    const W = FACE * 6;
    const y = this.y;
    j.inStrip.forEach((probe, row) => {
      const sh = j.sh.subarray(probe * 27, probe * 27 + 27);
      let seen = 0;
      for (let f = 0; f < 6; f++) {
        const dirs = this.faces[f]!.dirs;
        for (let py = 0; py < FACE; py++) {
          for (let px = 0; px < FACE; px++) {
            const ti = py * FACE + px;
            const o = ((row * FACE + py) * W + f * FACE + px) * 4;
            const r = this.pixels[o]!;
            const g = this.pixels[o + 1]!;
            const b = this.pixels[o + 2]!;
            if (!(r + g + b < 1e4)) continue;
            const w = this.texW[ti]!;
            seen += (r + g + b) * w;
            basis(dirs[ti * 3]!, dirs[ti * 3 + 1]!, dirs[ti * 3 + 2]!, y);
            for (let k = 0; k < 9; k++) {
              const c = y[k]! * w;
              sh[k * 3] = sh[k * 3]! + r * c;
              sh[k * 3 + 1] = sh[k * 3 + 1]! + g * c;
              sh[k * 3 + 2] = sh[k * 3 + 2]! + b * c;
            }
          }
        }
      }
      for (let k = 0; k < 9; k++) for (let c = 0; c < 3; c++) sh[k * 3 + c] = sh[k * 3 + c]! * BAND[k]!;
      j.valid[probe] = seen > 0 ? 1 : 0;
    });
    j.inStrip.length = 0;
  }

  /**
   * The bake is in: drop probes that see far less than those round them (they stand in or against
   * something solid), fill them and those outside the hall from their neighbours, strengthen the
   * differences between probes a little (CONTRAST) and scale so the hall's mean irradiance is 1
   * (the shader only uses the ratio to the mean, so the exposure stays as it was).
   */
  private finish(j: NonNullable<ProbeBaker['job']>, now: number): void {
    const g = this.grid;
    const n = this.count;
    const sh = j.sh;
    const lum = (p: number) => Math.max(0, 0.2126 * sh[p * 27]! + 0.7152 * sh[p * 27 + 1]! + 0.0722 * sh[p * 27 + 2]!) * 0.282095;
    const per = g.nx * g.nz;
    const valid = j.valid;
    // Dark probes, against the median of their layer.
    for (let layer = 0; layer < 2; layer++) {
      const ls: number[] = [];
      for (let i = layer * per; i < (layer + 1) * per; i++) if (valid[i]) ls.push(lum(i));
      ls.sort((a, b) => a - b);
      const med = ls[Math.floor(ls.length / 2)] ?? 0;
      for (let i = layer * per; i < (layer + 1) * per; i++) if (valid[i] && lum(i) < 0.12 * med) valid[i] = 0;
    }
    // Fill the gaps from the neighbours, ring by ring (the other layer counts as a neighbour last).
    const known = Uint8Array.from(valid);
    for (let pass = 0; pass < g.nx + g.nz; pass++) {
      const add: [number, number[]][] = [];
      for (let i = 0; i < n; i++) {
        if (known[i]) continue;
        const layer = Math.floor(i / per);
        const r = i - layer * per;
        const iz = Math.floor(r / g.nx);
        const ix = r - iz * g.nx;
        const nb: number[] = [];
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]] as const) {
          const x = ix + dx;
          const z = iz + dz;
          if (x < 0 || z < 0 || x >= g.nx || z >= g.nz) continue;
          const k = layer * per + z * g.nx + x;
          if (known[k]) nb.push(k);
        }
        if (!nb.length && known[(1 - layer) * per + r]) nb.push((1 - layer) * per + r);
        if (nb.length) add.push([i, nb]);
      }
      if (!add.length) break;
      for (const [i, nb] of add) {
        for (let c = 0; c < 27; c++) {
          let s = 0;
          for (const k of nb) s += sh[k * 27 + c]!;
          sh[i * 27 + c] = s / nb.length;
        }
        known[i] = 1;
      }
    }
    // Mean over the probes inside; then each probe's difference from it a little stronger (CONTRAST).
    let mean = 0;
    let cnt = 0;
    for (let i = 0; i < n; i++) if (valid[i]) (mean += lum(i)), cnt++;
    mean = cnt ? mean / cnt : 1;
    const out = new Float32Array(n * 27);
    for (let i = 0; i < n; i++) {
      const l = Math.max(lum(i), 1e-6);
      const s = mean > 0 ? Math.pow(l / mean, CONTRAST - 1) / mean : 0;
      for (let c = 0; c < 27; c++) out[i * 27 + c] = sh[i * 27 + c]! * s;
    }
    this.from.set(this.shown);
    this.to = out;
    this.inside = Uint8Array.from(valid);
    this.fade = this.last ? 0 : 0.999;
    this.last = { work: j.work, wall: now - j.started, frames: j.frames, probes: cnt, longest: this.longest };
    this.job = null;
  }

  /** True once a bake has come in. */
  get ready(): boolean {
    return this.last !== null;
  }

  /** Fades the newest bake in over `secs` (uploads now and then while it does). */
  update(dt: number, secs = 8): void {
    if (!this.to) return;
    const before = this.fade;
    this.fade = Math.min(1, this.fade + dt / secs);
    // (Upload about four times a second while fading, and at the end.)
    if (this.fade < 1 && Math.floor(before * secs * 4) === Math.floor(this.fade * secs * 4)) return;
    const t = this.fade;
    for (let i = 0; i < this.shown.length; i++) this.shown[i] = this.from[i]! + (this.to[i]! - this.from[i]!) * t;
    if (t >= 1) this.to = null;
    this.upload();
    // The average over the probes inside (the reference the shader divides by).
    const ref = SUN.uGiRef.value;
    for (const v of ref) v.set(0, 0, 0);
    let n = 0;
    for (let i = 0; i < this.count; i++) {
      if (!this.inside[i]) continue;
      n++;
      for (let k = 0; k < 9; k++) ref[k]!.x += this.shown[i * 27 + k * 3]!, ref[k]!.y += this.shown[i * 27 + k * 3 + 1]!, ref[k]!.z += this.shown[i * 27 + k * 3 + 2]!;
    }
    if (n) for (const v of ref) v.multiplyScalar(1 / n);
  }

  private upload(): void {
    const g = this.grid;
    const W = GROUPS * g.nx;
    const per = g.nx * g.nz;
    const h = this.half;
    const toHalf = THREE.DataUtils.toHalfFloat;
    for (let i = 0; i < this.count; i++) {
      const layer = Math.floor(i / per);
      const r = i - layer * per;
      const iz = Math.floor(r / g.nx);
      const ix = r - iz * g.nx;
      for (let c = 0; c < GROUPS * 4; c++) {
        const grp = c >> 2;
        const o = ((layer * g.nz + iz) * W + grp * g.nx + ix) * 4 + (c & 3);
        h[o] = toHalf(c < 27 ? this.shown[i * 27 + c]! : 0);
      }
    }
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.strip.dispose();
    this.readT.dispose();
    this.copy.dispose();
    this.texture.dispose();
  }
}
