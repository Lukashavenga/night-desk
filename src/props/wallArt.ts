import { DoubleSide, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, BoxGeometry } from 'three';
import { applyPbr } from '../render/texTools';

/**
 * A paper poster taped to the wall: slight wave, curled bottom corner, masking tape strips.
 * `surface(x)` is the height of whatever the paper lies on at local x (e.g. a moulding or pilaster it is taped across);
 * the paper follows it, bridging gaps in straight runs the way stiff paper does.
 */
export function tapedPoster(url: string, w: number, h: number, surface: (x: number) => number = () => 0): Group {
  const g = new Group();
  const geo = new PlaneGeometry(w, h, 48, 16);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / w + 0.5;
    const y = p.getY(i) / h + 0.5;
    const wave = Math.sin(y * 9) * 0.0012 + Math.sin(x * 7 + 1) * 0.001;
    const curl = Math.max(0, (x - 0.78) / 0.22) * Math.max(0, (0.2 - y) / 0.2);
    p.setZ(i, surface(p.getX(i)) + wave + curl * curl * 0.03);
  }
  geo.computeVertexNormals();
  const mat = new MeshStandardMaterial({ roughness: 0.82, side: DoubleSide });
  applyPbr(mat, url, { normalStrength: 0.8, roughness: [0.7, 0.9] });
  const paper = new Mesh(geo, mat);
  paper.castShadow = true;
  paper.receiveShadow = true;
  g.add(paper);
  const tape = new MeshStandardMaterial({ color: '#e8dcbc', roughness: 0.7, transparent: true, opacity: 0.88 });
  for (const [x, y, r] of [[-w / 2 + 0.01, h / 2 - 0.01, 0.7], [w / 2 - 0.01, h / 2 - 0.01, -0.7], [-w / 2 + 0.01, -h / 2 + 0.01, -0.6]] as const) {
    const t = new Mesh(new PlaneGeometry(0.05, 0.016), tape);
    t.position.set(x, y, surface(x) + 0.003);
    t.rotation.z = r;
    g.add(t);
  }
  g.name = 'poster';
  return g;
}

/** A small framed print leaning against the wall on a shelf. Origin at the bottom edge. */
export function leaningFrame(url: string, w: number, h: number, color = '#141014'): Group {
  const inner = new Group();
  const wood = new MeshPhysicalMaterial({ color, roughness: 0.4, clearcoat: 0.6 });
  const b = 0.014;
  for (const [pw, ph, x, y] of [[w, b, 0, h - b / 2], [w, b, 0, b / 2], [b, h, -w / 2 + b / 2, h / 2], [b, h, w / 2 - b / 2, h / 2]]) {
    const m = new Mesh(new BoxGeometry(pw, ph, 0.014), wood);
    m.position.set(x, y, 0);
    m.castShadow = true;
    inner.add(m);
  }
  const mat = new MeshStandardMaterial({ roughness: 0.6 });
  applyPbr(mat, url, { normalStrength: 0.6, roughness: [0.55, 0.8] });
  const art = new Mesh(new PlaneGeometry(w - b * 2, h - b * 2), mat);
  art.position.set(0, h / 2, 0.004);
  const glass = new Mesh(new PlaneGeometry(w - b * 2, h - b * 2), new MeshPhysicalMaterial({ color: '#000', roughness: 0.05, transparent: true, opacity: 0.12, clearcoat: 1 }));
  glass.position.set(0, h / 2, 0.008);
  inner.add(art, glass);
  inner.rotation.x = -0.14; // lean back against the wall
  const g = new Group();
  g.add(inner);
  g.name = 'leaning_frame';
  return g;
}

export { framedArt, framedPrint } from './frames';
