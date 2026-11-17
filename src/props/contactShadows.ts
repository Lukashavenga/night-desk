import { Box3, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3, type Object3D, type Scene } from 'three';
import { blobTexture } from '../render/texTools';

const box = new Box3();
const size = new Vector3();
const center = new Vector3();

/** A soft blob shadow plane (old-school contact shadow) of the given footprint. */
export function blob(w: number, d: number, opacity = 0.5): Mesh {
  const geo = new PlaneGeometry(w, d);
  geo.rotateX(-Math.PI / 2);
  const m = new Mesh(geo, new MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, opacity, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.renderOrder = 1;
  m.name = 'contact_shadow';
  return m;
}

/** Drops a blob under each named object, sized from its world footprint. */
export function addContactShadows(scene: Scene, names: string[], scale = 1.35, opacity = 0.5): void {
  scene.updateMatrixWorld(true);
  for (const name of names) {
    const obj: Object3D | undefined = scene.getObjectByName(name);
    if (!obj) continue;
    box.setFromObject(obj, true);
    if (box.isEmpty()) continue;
    box.getSize(size);
    box.getCenter(center);
    const b = blob(Math.max(0.03, size.x * scale), Math.max(0.03, size.z * scale), opacity);
    b.position.set(center.x, box.min.y + 0.0015, center.z);
    scene.add(b);
  }
}
