// Instancing for repeated models (robots, people, forklifts, roll cages).
//
// A model is still built as a hierarchy of groups, so it can be animated as
// before (a robot's top, a worker's arms), but its parts are invisible proxy
// objects. Every frame, each proxy's world matrix is copied into one
// InstancedMesh per geometry + material (+ tint): all robot bodies, all wheels,
// all heads... are drawn with a single draw call each.
import * as THREE from 'three';

interface Batch {
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
  proxies: THREE.Object3D[];
  colors: (THREE.Color | null)[];
  mesh: THREE.InstancedMesh | null;
  noInk: boolean;
  /** Per part: where it was last drawn (place and two terms of its turn), and whether it has moved since it was first drawn. */
  last: Float32Array | null;
  moved: Uint8Array | null;
  /** Per part: 1 when it belongs to something that can move (worked out once, see `onlyStill`). */
  mobile: Uint8Array | null;
  /** The whole batch must be sent again (its matrices were rewritten outside `update`). */
  full: boolean;
}

/** The matrix elements compared to see whether a part moved: its place, and two that change with any turn. */
const WATCHED = [12, 13, 14, 0, 10];

const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

export class Batcher {
  private batches = new Map<string, Batch>();
  private list: Batch[] = [];

  constructor(private root: THREE.Object3D) {}

  /**
   * Add a part: returns an (invisible) proxy, already attached to `parent`.
   * With `color`, the part is tinted per instance (use a white material).
   */
  add(geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D, color?: THREE.ColorRepresentation, noInk = false): THREE.Object3D {
    const key = `${geo.uuid}|${mat.uuid}|${noInk ? 1 : 0}`;
    let b = this.batches.get(key);
    if (!b) {
      b = { geo, mat, proxies: [], colors: [], mesh: null, noInk, last: null, moved: null, mobile: null, full: false };
      this.batches.set(key, b);
      this.list.push(b);
    }
    const p = new THREE.Object3D();
    p.userData.batched = true;
    if (noInk) p.userData.noInk = true;
    parent.add(p);
    b.proxies.push(p);
    b.colors.push(color === undefined ? null : new THREE.Color(color));
    if (b.mesh) throw new Error('Batcher: add() after build()');
    return p;
  }

  /** Create the instanced meshes (once all parts are added). */
  build(): void {
    for (const b of this.list) {
      const m = new THREE.InstancedMesh(b.geo, b.mat, b.proxies.length);
      m.frustumCulled = false;
      // (Rewritten in part most frames.)
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (b.colors.some((c) => c)) {
        b.colors.forEach((c, i) => m.setColorAt(i, c ?? new THREE.Color(1, 1, 1)));
      }
      if (b.noInk) m.userData.noInk = true;
      b.mesh = m;
      this.root.add(m);
    }
  }

  /** Count of draw calls the batches replace (for the docs and checks). */
  stats(): { batches: number; parts: number } {
    return { batches: this.list.length, parts: this.list.reduce((a, b) => a + b.proxies.length, 0) };
  }

  /**
   * Bring the scene graph's world matrices up to date (the one walk per frame: the scene's
   * own automatic update is off) and copy the proxies' world matrices. Call after the models
   * are posed, just before drawing.
   *
   * Only what changed goes to the graphics card: a batch whose parts all stand where they stood
   * (a parked forklift, roll cages between pushes, machine parts) is not sent again, and for the
   * others only the stretch from the first to the last changed part. (Sending every matrix of
   * every batch every frame was a few hundred kilobytes a frame for the most part unchanged.)
   *
   * The instances are not packed by what the camera sees: the same meshes cast the sun's shadow
   * (live, round the camera, and the baked one over the whole hall), are drawn for the ink lines
   * and the baked shade, and the parts' order is their identity (colours, `onlyStill`).
   */
  update(): void {
    this.root.updateMatrixWorld();
    const hidden = HIDDEN.elements;
    for (const b of this.list) {
      const m = b.mesh;
      if (!m) continue;
      const first = !b.last;
      const last = (b.last ??= new Float32Array(b.proxies.length * WATCHED.length));
      const moved = (b.moved ??= new Uint8Array(b.proxies.length));
      const arr = m.instanceMatrix.array as Float32Array;
      let lo = -1;
      let hi = -1;
      const n = b.proxies.length;
      for (let i = 0; i < n; i++) {
        const p = b.proxies[i]!;
        const shown = this.shown(p);
        const e = shown ? p.matrixWorld.elements : hidden;
        const o16 = i * 16;
        let k = 0;
        while (k < 16 && arr[o16 + k] === e[k]) k++;
        if (k < 16) {
          for (; k < 16; k++) arr[o16 + k] = e[k]!;
          if (lo < 0) lo = i;
          hi = i;
        }
        // Has it moved since it was last in sight? (Being hidden for a while is not moving.)
        if (!shown) continue;
        let o = i * WATCHED.length;
        let differs = false;
        for (const w of WATCHED) {
          if (Math.abs(last[o]! - e[w]!) > 1e-4) differs = true;
          last[o++] = e[w]!;
        }
        if (differs && !first && !moved[i] && this.frames > 2) {
          moved[i] = 1;
          this.flips++;
        }
      }
      if (b.full) {
        // (Everything was rewritten by `onlyStill`: the whole batch goes once more.)
        b.full = false;
        m.instanceMatrix.clearUpdateRanges();
        m.instanceMatrix.needsUpdate = true;
      } else if (lo >= 0) {
        m.instanceMatrix.addUpdateRange(lo * 16, (hi - lo + 1) * 16);
        m.instanceMatrix.needsUpdate = true;
      }
    }
    this.frames++;
  }

  /**
   * How many parts have been seen moving for the first time: when this number grows, something
   * that stood still until now turned out to be movable.
   */
  flips = 0;
  private frames = 0;

  /** The instanced meshes the parts are drawn with. */
  meshes(): THREE.InstancedMesh[] {
    return this.list.flatMap((b) => (b.mesh ? [b.mesh] : []));
  }

  /**
   * For a picture of what stands still (the baked shade): hides every part that has moved, and
   * every part of something `mobile` says can move even if it has not yet. Returns the way back.
   */
  onlyStill(mobile: (part: THREE.Object3D) => boolean): () => void {
    for (const b of this.list) {
      const m = b.mesh;
      if (!m) continue;
      const mob = (b.mobile ??= Uint8Array.from(b.proxies, (p) => (mobile(p) ? 1 : 0)));
      b.proxies.forEach((_, i) => {
        if (mob[i] || b.moved?.[i]) m.setMatrixAt(i, HIDDEN);
      });
      m.instanceMatrix.clearUpdateRanges();
      m.instanceMatrix.needsUpdate = true;
    }
    return () => {
      for (const b of this.list) {
        const m = b.mesh;
        if (!m) continue;
        b.proxies.forEach((p, i) => m.setMatrixAt(i, this.shown(p) ? p.matrixWorld : HIDDEN));
        m.instanceMatrix.clearUpdateRanges();
        m.instanceMatrix.needsUpdate = true;
        b.full = true;
      }
    };
  }

  /** Visible all the way up to the scene (and still attached)? */
  private shown(o: THREE.Object3D): boolean {
    let x: THREE.Object3D | null = o;
    while (x) {
      if (!x.visible) return false;
      if (x === this.root) return true;
      x = x.parent;
    }
    return false;
  }
}
