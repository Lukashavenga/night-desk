import { BufferAttribute, Color, LatheGeometry, Vector2, type BufferGeometry } from 'three';

/** Teardrop flame with a blue root, a hot white-yellow core and an orange tip (vertex coloured). */
export function flameGeometry(h: number, r: number): BufferGeometry {
  const pts: Vector2[] = [];
  for (let i = 0; i <= 14; i++) {
    const k = i / 14; // 0 bottom, 1 tip
    const rad = r * Math.sin(Math.PI * Math.pow(k, 0.62)) * (1 - 0.35 * k);
    pts.push(new Vector2(Math.max(0, rad), k * h));
  }
  const geo = new LatheGeometry(pts, 14);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const blue = new Color('#3a5cff').multiplyScalar(0.7);
  const core = new Color('#fff1c8').multiplyScalar(3.2);
  const tip = new Color('#ff8a24').multiplyScalar(2.2);
  const c = new Color();
  for (let i = 0; i < pos.count; i++) {
    const k = pos.getY(i) / h;
    if (k < 0.18) c.copy(blue).lerp(core, k / 0.18);
    else c.copy(core).lerp(tip, Math.min(1, (k - 0.18) / 0.7));
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new BufferAttribute(col, 3));
  return geo;
}
