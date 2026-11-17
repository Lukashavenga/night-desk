import { Box3, PerspectiveCamera, Vector3, type Mesh } from 'three';

/** Fixed hero framing with a slow, non-repeating-looking drift. */
export class HeroCamera {
  readonly camera: PerspectiveCamera;
  readonly basePos = new Vector3(0.02, 1.42, 2.2);
  readonly baseTarget = new Vector3(-0.06, 1.17, -0.2);
  private pos = new Vector3();
  private target = new Vector3();
  drift = 1;

  constructor(aspect: number) {
    this.camera = new PerspectiveCamera(38, aspect, 0.05, 1500);
    this.fitAspect(aspect);
    this.update(0);
  }

  /** Narrow viewports pull back so the whole desk stays in frame. */
  fitAspect(aspect: number): void {
    this.camera.aspect = aspect;
    // Landscape: fixed vertical FOV. Narrow screens: widen so the CRT wall keeps its width
    // (edges of the outer CRTs may crop slightly on phones).
    const minHalfWidth = aspect < 1 ? 0.42 : 0.58; // tan of the horizontal half-angle
    const vfov = 2 * Math.atan(minHalfWidth / aspect) * (180 / Math.PI);
    this.camera.fov = Math.max(36, vfov);
    this.camera.updateProjectionMatrix();
  }

  update(t: number): void {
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

  /** Debug framing (?cam=<projectId>): look straight at a screen so it fills ~85% of the view height. */
  frameScreen(screen: Mesh): void {
    screen.updateWorldMatrix(true, false);
    const box = new Box3().setFromObject(screen);
    const center = box.getCenter(new Vector3());
    const normal = new Vector3(0, 0, 1).transformDirection(screen.matrixWorld);
    screen.geometry.computeBoundingBox();
    const h = screen.geometry.boundingBox!.max.y - screen.geometry.boundingBox!.min.y;
    const dist = h / 0.85 / 2 / Math.tan((this.camera.fov * Math.PI) / 360);
    this.basePos.copy(center).addScaledVector(normal, dist);
    this.baseTarget.copy(center);
    this.drift = 0;
    this.update(0);
  }
}
