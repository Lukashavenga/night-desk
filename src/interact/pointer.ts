import { Raycaster, Vector2, type Camera, type Intersection, type Object3D } from 'three';

export interface Clickable {
  /** Objects whose hits count for this target. */
  objects: Object3D[];
  onClick(hit: Intersection): void;
  onHover?(hovered: boolean): void;
  /** Called on every pointer move with the current hit (undefined when it leaves). */
  onMove?(hit: Intersection | undefined): void;
}

/** Hover + click picking for interactive props. */
export class Pointer {
  private readonly ray = new Raycaster();
  private readonly ndc = new Vector2();
  private readonly targets: Clickable[] = [];
  private hovered?: Clickable;
  private down?: { x: number; y: number; time: number };
  /** Click that hit no interactive object. */
  onMiss?: () => void;

  constructor(private readonly el: HTMLElement, private readonly camera: Camera) {
    el.addEventListener('pointermove', (e) => this.move(e));
    el.addEventListener('pointerdown', (e) => (this.down = { x: e.clientX, y: e.clientY, time: performance.now() }));
    el.addEventListener('pointerup', (e) => this.up(e));
    el.addEventListener('pointerleave', () => {
      this.hovered?.onMove?.(undefined);
      this.setHover(undefined);
    });
  }

  add(target: Clickable): void {
    this.targets.push(target);
  }

  private pick(e: PointerEvent): { target: Clickable; hit: Intersection } | undefined {
    const r = this.el.getBoundingClientRect();
    this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera);
    let best: { target: Clickable; hit: Intersection } | undefined;
    for (const target of this.targets) {
      const hits = this.ray.intersectObjects(target.objects, true);
      if (hits[0] && (!best || hits[0].distance < best.hit.distance)) best = { target, hit: hits[0] };
    }
    return best;
  }

  private move(e: PointerEvent): void {
    if (e.pointerType === 'touch') return;
    const p = this.pick(e);
    if (this.hovered !== p?.target) this.hovered?.onMove?.(undefined);
    this.setHover(p?.target);
    p?.target.onMove?.(p.hit);
  }

  private up(e: PointerEvent): void {
    const d = this.down;
    this.down = undefined;
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8 || performance.now() - d.time > 600) return;
    const p = this.pick(e);
    if (p) p.target.onClick(p.hit);
    else this.onMiss?.();
  }

  private setHover(t: Clickable | undefined): void {
    if (t === this.hovered) return;
    this.hovered?.onHover?.(false);
    this.hovered = t;
    t?.onHover?.(true);
    this.el.style.cursor = t ? 'pointer' : '';
  }
}
