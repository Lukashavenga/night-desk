import {
  CatmullRomCurve3, Color, DoubleSide, Group, InstancedMesh, LatheGeometry, Mesh, MeshPhysicalMaterial, MeshStandardMaterial,
  Object3D, PlaneGeometry, SphereGeometry, TubeGeometry, Vector2, Vector3,
} from 'three';
import botanicalUrl from '../../assets/textures/botanical.png';
import { applyPbr } from '../render/texTools';

/**
 * Plants from a generated botanical atlas (3x3: ivy, pothos, orchid flowers), cut out with
 * alpha and given derived normals, so leaves read as real foliage instead of flat cards.
 */
let leafMat: MeshStandardMaterial | undefined;
function material(): MeshStandardMaterial {
  if (leafMat) return leafMat;
  leafMat = new MeshStandardMaterial({ alphaTest: 0.45, side: DoubleSide, roughness: 0.55 });
  applyPbr(leafMat, botanicalUrl, { normalStrength: 2.2, roughness: [0.45, 0.75], maxSize: 768 });
  // Light coming through leaves from the window: a little emissive self-light so backs aren't black.
  leafMat.emissive = new Color('#1c2a10');
  return leafMat;
}

/** Plane mapped to one atlas cell; origin at the leaf stem (bottom centre). */
function cardGeometry(cell: number, size: number, bend = 0.15): PlaneGeometry {
  const g = new PlaneGeometry(size, size, 4, 4);
  g.translate(0, size / 2, 0);
  const uv = g.attributes.uv;
  const pos = g.attributes.position;
  const cx = cell % 3;
  const cy = Math.floor(cell / 3);
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (cx + uv.getX(i)) / 3, 1 - (cy + 1 - uv.getY(i)) / 3);
    // Cup the leaf along its midrib and curl the tip back a little.
    const x = pos.getX(i) / (size / 2);
    const y = pos.getY(i) / size;
    pos.setZ(i, (x * x) * size * bend * 0.6 - y * y * size * bend * 0.5);
  }
  g.computeVertexNormals();
  return g;
}

interface Placement { pos: Vector3; dir: Vector3; up: Vector3; scale: number; roll: number }

/** Instanced cards for a set of placements, spread across the given atlas cells. */
function cards(cells: number[], size: number, places: Placement[], tint?: Color[]): Group {
  const g = new Group();
  const per = cells.map(() => [] as Placement[]);
  places.forEach((p, i) => per[i % cells.length].push(p));
  const o = new Object3D();
  cells.forEach((cell, ci) => {
    const list = per[ci];
    if (!list.length) return;
    const mesh = new InstancedMesh(cardGeometry(cell, size), material(), list.length);
    list.forEach((p, i) => {
      o.position.copy(p.pos);
      o.up.copy(p.up);
      o.lookAt(p.pos.clone().add(p.dir));
      o.rotateZ(p.roll);
      o.scale.setScalar(p.scale);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
      mesh.setColorAt(i, tint ? tint[(i + ci) % tint.length] : new Color(1, 1, 1));
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
  });
  return g;
}

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

const stemMat = new MeshStandardMaterial({ color: '#4a5a2a', roughness: 0.7 });

/** Ivy vines with real leaf cutouts, leaves facing the room. */
export function realIvy(curves: Vector3[][], leavesPerMeter = 55): Group {
  const g = new Group();
  const r = rng(17);
  const places: Placement[] = [];
  for (const pts of curves) {
    const curve = new CatmullRomCurve3(pts);
    g.add(new Mesh(new TubeGeometry(curve, 80, 0.0022, 5, false), new MeshStandardMaterial({ color: '#3d2c1c', roughness: 0.8 })));
    const n = Math.round(curve.getLength() * leavesPerMeter);
    for (let i = 0; i < n; i++) {
      const u = (i + r() * 0.6) / n;
      const p = curve.getPointAt(u);
      const t = curve.getTangentAt(u);
      const side = i % 2 ? 1 : -1;
      // Leaf hangs off the vine to alternate sides, face toward +z (room) with jitter.
      const off = new Vector3(-t.y, t.x, 0).normalize().multiplyScalar(side * 0.012);
      places.push({
        pos: p.clone().add(off),
        dir: new Vector3((r() - 0.5) * 0.6, (r() - 0.5) * 0.5 - 0.2, 1),
        up: new Vector3(side * 0.6 + (r() - 0.5) * 0.6, -0.2 - r() * 0.8, 0),
        scale: 0.7 + r() * 0.6 * (1 - u * 0.3),
        roll: 0,
      });
    }
  }
  const tints = [new Color(1, 1, 1), new Color(0.85, 0.92, 0.85), new Color(1.05, 1.0, 0.9), new Color(0.8, 0.85, 0.8)];
  g.add(cards([0, 1, 2], 0.055, places, tints));
  g.name = 'ivy';
  return g;
}

/** Golden pothos in a terracotta pot, vines trailing over the edge. */
export function pothos(): Group {
  const g = new Group();
  const pot = new Mesh(
    new LatheGeometry([[0, 0], [0.05, 0], [0.058, 0.004], [0.068, 0.095], [0.074, 0.1], [0.074, 0.11], [0.066, 0.11], [0.06, 0.1], [0, 0.098]].map(([x, y]) => new Vector2(x, y)), 40),
    new MeshPhysicalMaterial({ color: '#b8653a', roughness: 0.82 }),
  );
  pot.castShadow = true;
  pot.receiveShadow = true;
  g.add(pot);
  g.add(new Mesh(new LatheGeometry([[0, 0.1], [0.064, 0.1]].map(([x, y]) => new Vector2(x, y)), 32), new MeshStandardMaterial({ color: '#2a1c12', roughness: 1 })));
  const r = rng(29);
  const places: Placement[] = [];
  for (let v = 0; v < 7; v++) {
    const a = (v / 7) * Math.PI * 2 + r() * 0.5;
    const trailing = v % 2 === 0;
    const len = trailing ? 0.35 + r() * 0.2 : 0.14 + r() * 0.08;
    const pts: Vector3[] = [new Vector3(Math.cos(a) * 0.02, 0.1, Math.sin(a) * 0.02)];
    const out = new Vector3(Math.cos(a), 0, Math.sin(a));
    if (trailing) {
      pts.push(out.clone().multiplyScalar(0.08).setY(0.14), out.clone().multiplyScalar(0.11).setY(0.08), out.clone().multiplyScalar(0.12).setY(0.1 - len * 0.6), out.clone().multiplyScalar(0.14).setY(0.1 - len));
    } else {
      pts.push(out.clone().multiplyScalar(0.04).setY(0.16), out.clone().multiplyScalar(0.07).setY(0.1 + len));
    }
    const curve = new CatmullRomCurve3(pts);
    g.add(new Mesh(new TubeGeometry(curve, 30, 0.0018, 5, false), stemMat));
    const n = Math.round(curve.getLength() / 0.05);
    for (let i = 1; i <= n; i++) {
      const u = i / (n + 0.3);
      const p = curve.getPointAt(u);
      places.push({
        pos: p,
        dir: out.clone().multiplyScalar(0.6).add(new Vector3((r() - 0.5) * 0.5, 0.4 + r() * 0.3, 0.6)),
        up: new Vector3((r() - 0.5) * 0.4, 1, 0).add(out.clone().multiplyScalar(0.6)),
        scale: 0.6 + r() * 0.5 * (1 - u * 0.4),
        roll: (r() - 0.5) * 0.8,
      });
    }
  }
  g.add(cards([3, 4, 5], 0.075, places));
  g.name = 'pothos';
  return g;
}

/** Phalaenopsis orchid: glazed pot, strap leaves, arching spike of flowers and buds. */
export function orchid(): Group {
  const g = new Group();
  const pot = new Mesh(
    new LatheGeometry([[0, 0], [0.042, 0], [0.05, 0.01], [0.055, 0.1], [0.058, 0.108], [0.052, 0.108], [0, 0.1]].map(([x, y]) => new Vector2(x, y)), 40),
    new MeshPhysicalMaterial({ color: '#efe9e0', roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.08 }),
  );
  pot.castShadow = true;
  pot.receiveShadow = true;
  g.add(pot);
  g.add(new Mesh(new LatheGeometry([[0, 0.1], [0.05, 0.1]].map(([x, y]) => new Vector2(x, y)), 32), new MeshStandardMaterial({ color: '#5a4a2a', roughness: 1 })));
  // Broad strap leaves from pothos cells, squashed and stretched.
  const leafGeo = new PlaneGeometry(0.06, 0.13, 3, 6);
  leafGeo.translate(0, 0.065, 0);
  const lp = leafGeo.attributes.position;
  for (let i = 0; i < lp.count; i++) {
    const x = lp.getX(i) / 0.03;
    const y = lp.getY(i) / 0.13;
    lp.setZ(i, x * x * 0.008 + y * y * 0.05);
  }
  leafGeo.computeVertexNormals();
  const leafM = new MeshPhysicalMaterial({ color: '#2f5a26', roughness: 0.35, clearcoat: 0.6, side: DoubleSide });
  for (let i = 0; i < 4; i++) {
    const l = new Mesh(leafGeo, leafM);
    l.position.set(0, 0.1, 0);
    l.rotation.set(-1.0 - i * 0.08, (i / 4) * Math.PI * 2 + 0.3, 0);
    l.castShadow = true;
    g.add(l);
  }
  // Flower spike
  const spike = new CatmullRomCurve3([new Vector3(0.0, 0.1, 0), new Vector3(0.01, 0.28, -0.01), new Vector3(0.04, 0.38, 0.01), new Vector3(0.11, 0.41, 0.03), new Vector3(0.17, 0.37, 0.05)]);
  g.add(new Mesh(new TubeGeometry(spike, 40, 0.0022, 6, false), new MeshStandardMaterial({ color: '#4a5a2a', roughness: 0.6 })));
  g.add(new Mesh(new TubeGeometry(new CatmullRomCurve3([new Vector3(0, 0.1, 0), new Vector3(0, 0.3, 0)]), 4, 0.0016, 5, false), new MeshStandardMaterial({ color: '#6a5a3a' })));
  const places: Placement[] = [];
  const r = rng(41);
  for (let i = 0; i < 6; i++) {
    const u = 0.42 + i * 0.1;
    const p = spike.getPointAt(Math.min(0.97, u));
    places.push({
      pos: p.clone().add(new Vector3(0, -0.012, 0.012)),
      dir: new Vector3((r() - 0.5) * 0.4, -0.05, 1),
      up: new Vector3((r() - 0.5) * 0.3, 1, 0),
      scale: 1 - i * 0.06,
      roll: (r() - 0.5) * 0.4,
    });
  }
  const flowers = cards([6, 7, 8], 0.07, places);
  flowers.children.forEach((c) => c.translateY(-0.035)); // centre the flower on its stalk point
  g.add(flowers);
  const bud = new MeshPhysicalMaterial({ color: '#d68aac', roughness: 0.4, clearcoat: 0.6 });
  for (const u of [0.985, 0.995]) {
    const b = new Mesh(new SphereGeometry(0.006, 12, 8), bud);
    b.position.copy(spike.getPointAt(u));
    b.scale.set(1, 1.3, 1);
    g.add(b);
  }
  g.name = 'orchid';
  return g;
}
