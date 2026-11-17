import { CanvasTexture, DoubleSide, Group, Mesh, MeshStandardMaterial, PlaneGeometry, RepeatWrapping, SRGBColorSpace } from 'three';
import type { SkyState } from '../time/skyState';

export interface WindowRect { x0: number; x1: number; y0: number; y1: number }

export interface Curtains {
  group: Group;
  /** Called every frame with the sky state (e.g. for backlit translucency). */
  applySky(s: SkyState): void;
}

/**
 * Curtains either side of the window. `wallZ` is the inner face of the back wall; the window
 * opening is `win` (world metres, y up, room faces +z).
 */
export function buildCurtains(win: WindowRect, wallZ: number): Curtains {
  const g = new Group();
  g.name = 'curtains';
  const linen = document.createElement('canvas');
  linen.width = linen.height = 256;
  const lctx = linen.getContext('2d')!;
  lctx.fillStyle = '#5e4a52';
  lctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 256; i += 2) {
    lctx.fillStyle = 'rgba(80,60,40,' + (0.04 + Math.random() * 0.05) + ')';
    lctx.fillRect(0, i, 256, 1);
    lctx.fillStyle = 'rgba(255,255,255,' + (0.03 + Math.random() * 0.04) + ')';
    lctx.fillRect(i, 0, 1, 256);
  }
  const linenTex = new CanvasTexture(linen);
  linenTex.colorSpace = SRGBColorSpace;
  linenTex.wrapS = linenTex.wrapT = RepeatWrapping;
  linenTex.repeat.set(3, 6);
  const curtainMat = new MeshStandardMaterial({ map: linenTex, roughness: 0.95, side: DoubleSide, emissive: '#000000' });
  const curtain = (width: number, x: number, folds: number, seed: number) => {
    const h = win.y1 - win.y0 + 0.25;
    const geo = new PlaneGeometry(width, h, 60, 30);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) / width + 0.5;
      const v = p.getY(i) / h + 0.5;
      const depth = 0.045 + 0.015 * (1 - v);
      const z = Math.sin(u * folds * Math.PI * 2 + seed) * depth + Math.sin(u * folds * 5.1 + seed * 2) * 0.006;
      const gather = 1 - v * 0.12;
      p.setXYZ(i, p.getX(i) * gather, p.getY(i), z + (1 - v) * 0.03);
    }
    geo.computeVertexNormals();
    const m = new Mesh(geo, curtainMat);
    m.position.set(x, win.y0 + h / 2 - 0.02, wallZ + 0.06);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  };
  curtain(0.34, win.x0 + 0.08, 3.5, 0.4);
  curtain(0.3, win.x1 + 0.06, 3, 1.7);
  return {
    group: g,
    applySky(s) {
      curtainMat.emissive.copy(s.horizon).lerp(s.glow, 0.4).multiplyScalar(0.05 * (1 - s.night) + 0.01);
    },
  };
}
