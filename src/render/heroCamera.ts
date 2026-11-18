import { Box3, PerspectiveCamera, Vector3, type Mesh } from 'three';

interface Pose {
  pos: Vector3;
  target: Vector3;
  drift: number;
}

const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);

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
      // Both framings look a little down over the desk so the props on its right sit above the chair's top roll
      // in screen space: the chair frames the bottom-right corner without hiding the D20, clock or headphones.
      // Portrait stands a step to the right and a little lower (seated eye height), so the chair and its throw swing
      // up into the frame by parallax, over the desk front, like the reference composition.
      if (portrait) {
        this.home.pos.set(0.3, 1.34, 2.4);
        this.home.target.set(0.02, 1.21, -0.3);
      } else {
        this.home.pos.set(0.04, 1.42, 2.72);
        this.home.target.set(-0.01, 1.24, -0.2);
      }
      if (!this.focused && !this.tween) {
        this.basePos.copy(this.home.pos);
        this.baseTarget.copy(this.home.target);
      }
    }
    // Tan of the horizontal half-angle. Tall screens get a little more, so the crown and the chair both fit;
    // very narrow phones stay tighter so the CRT wall doesn't shrink.
    const halfWidth = portrait ? (aspect < 0.5 ? 0.32 : 0.35) : aspect < 1 ? 0.42 : 0.58;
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
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.target);
  }
}
