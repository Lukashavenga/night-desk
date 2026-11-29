import { Box3, PerspectiveCamera, Vector3, type Mesh } from 'three';

interface Pose {
  pos: Vector3;
  target: Vector3;
  drift: number;
}

const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));

/** Critically damped spring (SmoothDamp): eases toward `goal` without overshoot, stable at any frame rate. */
class Spring {
  x = 0;
  private v = 0;
  constructor(private readonly smooth: number) {}
  step(goal: number, dt: number): number {
    const w = 2 / this.smooth;
    const k = w * dt;
    const exp = 1 / (1 + k + 0.48 * k * k + 0.235 * k * k * k);
    const change = this.x - goal;
    const temp = (this.v + w * change) * dt;
    this.v = (this.v - w * temp) * exp;
    this.x = goal + (change + temp) * exp;
    return this.x;
  }
}

/** Mouse/tilt parallax: a few centimetres of shift plus a degree or two of yaw/pitch toward the cursor. */
const PARALLAX = { shiftX: 0.04, shiftY: 0.022, yaw: 0.028, pitch: 0.016, focused: 0.15 };

/**
 * Fixed hero framing with a slow drift, plus smooth tweens to and from a monitor close-up.
 */
export class HeroCamera {
  readonly camera: PerspectiveCamera;
  readonly basePos = new Vector3(0.02, 1.42, 2.2);
  readonly baseTarget = new Vector3(-0.06, 1.24, -0.2);
  drift = 1;
  /** Drift used when returning to the hero shot (0 for still screenshots). */
  homeDrift = 1;
  private readonly home: Pose;
  private pos = new Vector3();
  private target = new Vector3();
  private tween?: { from: Pose; to: Pose; start: number; dur: number; done?: () => void };
  private focused?: { screen: Mesh; fill: number; shift: number };
  /** Parallax strength: 0 until `attachParallax` (so `?still` shots stay put), 0 under prefers-reduced-motion. */
  parallax = 0;
  /** Set while a full-screen UI (the Project Board) covers the scene: parallax eases out. */
  overlay = false;
  /** Where the cursor (or device tilt) points, -1..1 on each axis; 0,0 is centre. */
  private readonly look = { x: 0, y: 0 };
  private readonly lookX = new Spring(0.45);
  private readonly lookY = new Spring(0.45);
  private weight = 0;
  private lastT?: number;
  private readonly fwd = new Vector3();
  private readonly right = new Vector3();
  private readonly up = new Vector3();

  constructor(aspect: number) {
    this.camera = new PerspectiveCamera(38, aspect, 0.05, 1500);
    this.home = { pos: this.basePos.clone(), target: this.baseTarget.clone(), drift: 1 };
    this.fitAspect(aspect);
    this.update(0);
  }

  get isFocused(): boolean {
    return !!this.focused;
  }

  private portrait?: boolean;

  /**
   * Landscape keeps the classic hero framing. Tall/portrait screens (e.g. a 2K monitor on its
   * side) get their own composition: posters and neon above, the CRT stack in the middle, the
   * desk and the chair with its blanket in the foreground.
   */
  fitAspect(aspect: number): void {
    this.camera.aspect = aspect;
    const portrait = aspect < 0.8;
    if (portrait !== this.portrait) {
      this.portrait = portrait;
      // Both framings sit a little below the top row of screens and look almost level, so the CRT stack towers
      // (as in the DUSK reference) while the props on the desk's right stay clear of the chair's top roll.
      // Portrait stands a step to the right and lower (seated eye height), so the chair and its throw swing up
      // into the bottom-right corner by parallax; its narrower lens (below) makes the CRT wall the central mass.
      if (portrait) {
        this.home.pos.set(0.22, 1.29, 2.4);
        this.home.target.set(-0.02, 1.21, -0.3);
      } else {
        this.home.pos.set(0.04, 1.34, 2.72);
        this.home.target.set(-0.01, 1.31, -0.2);
      }
      if (!this.focused && !this.tween) {
        this.basePos.copy(this.home.pos);
        this.baseTarget.copy(this.home.target);
      }
    }
    // Tan of the horizontal half-angle. Tall screens and phones are zoomed in (~15% from the old portrait lens) so
    // the wall art, the CRT wall and the chair fill the frame instead of the ceiling and the dark floor, while the
    // outer CRTs still fit across the width.
    const halfWidth = portrait ? 0.315 : aspect < 1 ? 0.42 : 0.58;
    const vfov = 2 * Math.atan(halfWidth / aspect) * (180 / Math.PI);
    this.camera.fov = Math.max(36, vfov);
    this.camera.updateProjectionMatrix();
    // Keep a focused screen framed after a resize.
    if (this.focused && !this.tween) {
      const p = this.poseFor(this.focused.screen, this.focused.fill, this.focused.shift);
      this.basePos.copy(p.pos);
      this.baseTarget.copy(p.target);
    }
  }

  /**
   * Camera pose that looks straight at a screen. `fill` is the fraction of the view the
   * screen should cover; `shift` moves it up to leave room for the details overlay.
   */
  private poseFor(screen: Mesh, fill: number, shift: number): Pose {
    screen.updateWorldMatrix(true, false);
    const center = new Box3().setFromObject(screen).getCenter(new Vector3());
    const normal = new Vector3(0, 0, 1).transformDirection(screen.matrixWorld);
    const up = new Vector3(0, 1, 0).transformDirection(screen.matrixWorld);
    screen.geometry.computeBoundingBox();
    const bb = screen.geometry.boundingBox!;
    const h = bb.max.y - bb.min.y;
    const w = bb.max.x - bb.min.x;
    const tanV = Math.tan((this.camera.fov * Math.PI) / 360);
    const tanH = tanV * this.camera.aspect;
    const dist = Math.max(h / fill / 2 / tanV, w / Math.min(0.92, fill * 1.3) / 2 / tanH);
    const visH = 2 * dist * tanV;
    const offset = up.clone().multiplyScalar(-visH * shift);
    return {
      pos: center.clone().addScaledVector(normal, dist).add(offset),
      target: center.clone().add(offset),
      drift: 0,
    };
  }

  /** Tween in until the screen fills the view (above the overlay). */
  focus(screen: Mesh, now: number, opts: { fill?: number; shift?: number; instant?: boolean } = {}): void {
    const fill = opts.fill ?? 0.64;
    const shift = opts.shift ?? 0.15;
    this.focused = { screen, fill, shift };
    this.startTween(this.poseFor(screen, fill, shift), now, opts.instant ? 0 : 1.1);
  }

  /** Tween back to the hero shot. */
  unfocus(now: number, done?: () => void): void {
    this.focused = undefined;
    this.startTween({ pos: this.home.pos.clone(), target: this.home.target.clone(), drift: this.homeDrift }, now, 1.0, done);
  }

  /** Debug framing (?cam=<projectId>): straight at a screen, ~85% of the view, no overlay space. */
  frameScreen(screen: Mesh): void {
    this.focus(screen, 0, { fill: 0.85, shift: 0, instant: true });
    this.update(0);
  }

  /**
   * Let the view follow the mouse (or, on touch screens, the device tilt where the browser reports it without a
   * permission prompt). Returns to centre when the cursor leaves the window; off under prefers-reduced-motion.
   */
  attachParallax(el: HTMLElement): void {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => (this.parallax = reduce.matches ? 0 : 1);
    apply();
    reduce.addEventListener('change', apply);
    const centre = () => ((this.look.x = 0), (this.look.y = 0));
    el.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      const r = el.getBoundingClientRect();
      this.look.x = clamp1(((e.clientX - r.left) / r.width) * 2 - 1);
      this.look.y = clamp1(1 - ((e.clientY - r.top) / r.height) * 2);
    });
    document.addEventListener('pointerout', (e) => !e.relatedTarget && centre());
    addEventListener('blur', centre);
    if (!matchMedia('(hover: none)').matches) return;
    // Touch: tilt relative to how the device is being held (a slowly re-centring baseline).
    let base: { x: number; y: number } | undefined;
    addEventListener('deviceorientation', (e) => {
      if (e.beta == null || e.gamma == null) return;
      const a = screen.orientation?.angle ?? 0;
      const [x, y] = a === 90 ? [e.beta, -e.gamma] : a === 270 ? [-e.beta, e.gamma] : [e.gamma, e.beta];
      base ??= { x, y };
      base.x += (x - base.x) * 0.006;
      base.y += (y - base.y) * 0.006;
      this.look.x = clamp1((x - base.x) / 15);
      this.look.y = clamp1((base.y - y) / 15);
    });
  }

  private startTween(to: Pose, now: number, dur: number, done?: () => void): void {
    const from = { pos: this.basePos.clone(), target: this.baseTarget.clone(), drift: this.drift };
    if (dur <= 0) {
      this.basePos.copy(to.pos);
      this.baseTarget.copy(to.target);
      this.drift = to.drift;
      this.tween = undefined;
      done?.();
      return;
    }
    this.tween = { from, to, start: now, dur, done };
  }

  /** Shift and turn the drifting pose toward the (spring-smoothed) look point, scaled down in close-ups. */
  private applyParallax(t: number): void {
    const dt = this.lastT === undefined ? 0 : Math.min(0.1, Math.max(0, t - this.lastT));
    this.lastT = t;
    const goal = this.overlay ? 0 : this.parallax * (this.focused ? PARALLAX.focused : 1);
    this.weight += (goal - this.weight) * (1 - Math.exp(-dt / 0.35));
    const x = this.lookX.step(this.look.x, dt) * this.weight;
    const y = this.lookY.step(this.look.y, dt) * this.weight;
    if (Math.abs(x) + Math.abs(y) < 1e-6) return;
    const dist = this.fwd.subVectors(this.target, this.pos).length();
    this.fwd.divideScalar(dist);
    this.right.set(-this.fwd.z, 0, this.fwd.x).normalize();
    this.up.crossVectors(this.right, this.fwd);
    // Shift the eye, then swing the target a little further the same way so the view yaws/pitches toward the cursor.
    const sx = x * PARALLAX.shiftX;
    const sy = y * PARALLAX.shiftY;
    this.pos.addScaledVector(this.right, sx).addScaledVector(this.up, sy);
    this.target
      .addScaledVector(this.right, sx + x * PARALLAX.yaw * dist)
      .addScaledVector(this.up, sy + y * PARALLAX.pitch * dist);
  }

  update(t: number): void {
    const tw = this.tween;
    if (tw) {
      const k = Math.min(1, Math.max(0, (t - tw.start) / tw.dur));
      const e = ease(k);
      this.basePos.lerpVectors(tw.from.pos, tw.to.pos, e);
      this.baseTarget.lerpVectors(tw.from.target, tw.to.target, e);
      this.drift = tw.from.drift + (tw.to.drift - tw.from.drift) * e;
      if (k >= 1) {
        this.tween = undefined;
        tw.done?.();
      }
    }
    const d = this.drift;
    this.pos.set(
      this.basePos.x + d * (Math.sin(t * 0.071) * 0.07 + Math.sin(t * 0.023) * 0.04),
      this.basePos.y + d * Math.sin(t * 0.053 + 1.3) * 0.03,
      this.basePos.z + d * Math.sin(t * 0.031 + 0.4) * 0.05,
    );
    this.target.set(
      this.baseTarget.x + d * Math.sin(t * 0.043 + 2.0) * 0.025,
      this.baseTarget.y + d * Math.sin(t * 0.037) * 0.015,
      this.baseTarget.z,
    );
    this.applyParallax(t);
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.target);
  }
}
