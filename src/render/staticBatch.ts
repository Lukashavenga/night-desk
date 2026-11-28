import { Matrix4, Mesh, Object3D, type BufferGeometry, type Material } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Static batching: merges the meshes of a subtree that share a material into one mesh per material,
 * in the subtree root's space. The room is almost entirely static, but built from ~1,200 small meshes;
 * on phones the per-draw CPU cost (not the pixels) is what limits the frame rate, so collapsing them
 * cuts draw calls by more than half with an identical picture.
 *
 * Left alone (drawn as before):
 * - anything under a skipped object, or flagged `userData.dynamic` (animated or toggled parts),
 * - hidden subtrees (they may be switched on later), transparent materials (they need sorting),
 *   instanced/skinned/morphed meshes, multi-material meshes, meshes with children (their children
 *   are still batched), mirrored transforms, and meshes with a custom onBeforeRender (CRT screens).
 * Raycasting still resolves to the root's subtree, so a click on a merged part still finds its group.
 */
export interface BatchOptions {
  /** Objects whose whole subtree is left untouched (clickable or animated groups). */
  skip?: Iterable<Object3D>;
  /** Names whose subtree is left untouched. */
  skipNames?: string[];
}

const baseBeforeRender = Object3D.prototype.onBeforeRender;

function signature(m: Mesh): string | undefined {
  const mat = m.material as Material;
  if (Array.isArray(m.material) || mat.transparent) return undefined;
  const g = m.geometry as BufferGeometry;
  if (!g.attributes.position || Object.keys(g.morphAttributes).length) return undefined;
  if (g.drawRange.start !== 0 || g.drawRange.count !== Infinity) return undefined;
  if (m.onBeforeRender !== baseBeforeRender || m.frustumCulled === false) return undefined;
  if (m.matrixWorld.determinant() < 0) return undefined;
  const attrs = Object.keys(g.attributes).sort().map((k) => {
    const a = g.attributes[k] as { itemSize: number; normalized: boolean; array: ArrayLike<number> };
    return `${k}:${a.itemSize}:${a.normalized ? 1 : 0}:${a.array.constructor.name}`;
  }).join(',');
  return [mat.uuid, m.castShadow ? 1 : 0, m.receiveShadow ? 1 : 0, m.renderOrder, m.layers.mask, g.index ? 'i' : 'n', attrs].join('|');
}

/** Returns how many meshes were merged away. */
export function batchStatic(root: Object3D, opts: BatchOptions = {}): number {
  const skip = new Set(opts.skip ?? []);
  const skipNames = new Set(opts.skipNames ?? []);
  root.updateMatrixWorld(true);
  const inv = new Matrix4().copy(root.matrixWorld).invert();
  const groups = new Map<string, Mesh[]>();
  const visit = (o: Object3D) => {
    for (const c of o.children) {
      if (!c.visible || skip.has(c) || skipNames.has(c.name) || c.userData.dynamic) continue;
      const m = c as Mesh;
      const isPlainMesh = m.isMesh && !(m as { isInstancedMesh?: boolean }).isInstancedMesh && !(m as { isSkinnedMesh?: boolean }).isSkinnedMesh;
      if (isPlainMesh && c.children.length === 0) {
        const key = signature(m);
        if (key) {
          const list = groups.get(key);
          if (list) list.push(m);
          else groups.set(key, [m]);
        }
      } else {
        visit(c);
      }
    }
  };
  visit(root);

  let removed = 0;
  const local = new Matrix4();
  for (const meshes of groups.values()) {
    if (meshes.length < 2) continue;
    const geos = meshes.map((m) => {
      const g = m.geometry.clone();
      g.applyMatrix4(local.multiplyMatrices(inv, m.matrixWorld));
      return g;
    });
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    merged.computeBoundingSphere();
    const first = meshes[0];
    const batch = new Mesh(merged, first.material);
    batch.name = 'batch';
    batch.castShadow = first.castShadow;
    batch.receiveShadow = first.receiveShadow;
    batch.renderOrder = first.renderOrder;
    batch.layers.mask = first.layers.mask;
    batch.userData.batched = meshes.length;
    root.add(batch);
    for (const m of meshes) m.removeFromParent();
    removed += meshes.length - 1;
  }
  return removed;
}
