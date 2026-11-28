import { DefaultLoadingManager, Vector3, type BufferAttribute, type InstancedMesh, type Light, type LightShadow, type Mesh, type Object3D, type Scene, type WebGLRenderer } from 'three';

type ShadowLight = Light & { target?: Object3D; shadow: LightShadow };

/** Floats kept per caster: world matrix, effective visibility, instance-matrix and position versions. */
const STRIDE = 19;
/** A sun creeping across the sky only re-renders its map once it has turned this far (≈3 mm at the desk). */
const SUN_STEP_COS = Math.cos((0.08 * Math.PI) / 180);
const SCAN_EVERY = 30;
const WARMUP_FRAMES = 90;

/**
 * Re-renders shadow maps only when something they depend on changed, instead of every frame:
 * - a shadow-casting light moved, turned, or came on,
 * - a caster moved, appeared, disappeared, was re-instanced or re-shaped,
 * - textures finished loading (alpha cut-out leaves change their shadows),
 * - the first frames after start-up (late-arriving props).
 * The room is almost entirely static, so most frames skip every shadow pass. Call `check()` once
 * per frame right before the main render; the first render that frame consumes the flag, so nested
 * renders (water reflection, CRT internals, AO, env capture) never re-render shadows.
 */
export class ShadowScheduler {
  private casters: Mesh[] = [];
  private sig = new Float64Array(0);
  private lights: ShadowLight[] = [];
  private lightState = new Map<ShadowLight, { pos: Vector3; dir: Vector3; on: boolean }>();
  private frame = 0;
  private dirty = WARMUP_FRAMES;
  /** Frames on which at least one map was re-rendered (for diagnostics). */
  updates = 0;

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly scene: Scene,
  ) {
    renderer.shadowMap.autoUpdate = false;
    const mgr = DefaultLoadingManager;
    const prev = mgr.onLoad;
    mgr.onLoad = () => {
      prev?.();
      this.invalidate();
    };
    this.scan();
  }

  /** Force every map to re-render on the next couple of frames. */
  invalidate(frames = 2): void {
    this.dirty = Math.max(this.dirty, frames);
  }

  private scan(): void {
    const casters: Mesh[] = [];
    const lights: ShadowLight[] = [];
    this.scene.traverse((o) => {
      if ((o as Mesh).isMesh && o.castShadow) casters.push(o as Mesh);
      if ((o as Light).isLight && o.castShadow && (o as ShadowLight).shadow) lights.push(o as ShadowLight);
    });
    const same = casters.length === this.casters.length && casters.every((c, i) => c === this.casters[i]);
    if (!same) {
      this.casters = casters;
      this.sig = new Float64Array(casters.length * STRIDE);
      this.invalidate();
    }
    for (const l of lights) {
      l.shadow.autoUpdate = false;
      if (!this.lightState.has(l)) {
        this.lightState.set(l, { pos: new Vector3(Infinity, 0, 0), dir: new Vector3(), on: false });
        this.invalidate();
      }
    }
    this.lights = lights;
  }

  /** True when any caster changed since the last call (updates the stored signatures). */
  private castersChanged(): boolean {
    let changed = false;
    const s = this.sig;
    for (let i = 0; i < this.casters.length; i++) {
      const c = this.casters[i];
      const e = c.matrixWorld.elements;
      const o = i * STRIDE;
      for (let k = 0; k < 16; k++) {
        if (s[o + k] !== e[k]) {
          s[o + k] = e[k];
          changed = true;
        }
      }
      let vis = 1;
      for (let p: Object3D | null = c; p; p = p.parent) {
        if (!p.visible) {
          vis = 0;
          break;
        }
      }
      const inst = (c as unknown as InstancedMesh).isInstancedMesh ? (c as unknown as InstancedMesh).instanceMatrix.version + (c as unknown as InstancedMesh).count * 1e6 : 0;
      const pos = (c.geometry?.attributes.position as BufferAttribute | undefined)?.version ?? 0;
      if (s[o + 16] !== vis || s[o + 17] !== inst || s[o + 18] !== pos) {
        s[o + 16] = vis;
        s[o + 17] = inst;
        s[o + 18] = pos;
        changed = true;
      }
    }
    return changed;
  }

  check(): void {
    if (++this.frame % SCAN_EVERY === 0) this.scan();
    // World matrices as they will be drawn this frame.
    this.scene.updateMatrixWorld();
    const all = this.castersChanged() || this.dirty > 0;
    if (this.dirty > 0) this.dirty--;

    const pos = new Vector3();
    const dir = new Vector3();
    let any = false;
    for (const l of this.lights) {
      const st = this.lightState.get(l)!;
      let on = l.intensity > 0;
      for (let p: Object3D | null = l; p && on; p = p.parent) on = p.visible;
      pos.setFromMatrixPosition(l.matrixWorld);
      if (l.target) dir.setFromMatrixPosition(l.target.matrixWorld).sub(pos).normalize();
      const directional = (l as { isDirectionalLight?: boolean }).isDirectionalLight === true;
      const moved = directional
        ? dir.dot(st.dir) < SUN_STEP_COS
        : pos.distanceToSquared(st.pos) > 1e-8 || dir.dot(st.dir) < 0.999999;
      const turnedOn = on && !st.on;
      st.on = on;
      // A dark light keeps its old map; it is refreshed the moment it comes back on.
      if (on && (all || moved || turnedOn)) {
        l.shadow.needsUpdate = true;
        st.pos.copy(pos);
        st.dir.copy(dir);
        any = true;
      }
    }
    this.renderer.shadowMap.needsUpdate = any;
    if (any) this.updates++;
  }
}
