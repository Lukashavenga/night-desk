import {
  BoxGeometry, CanvasTexture, Group, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace,
} from 'three';
import { crtDims, type CrtVariant } from './layout';
import { palette } from './palette';

const caseMats: Record<CrtVariant, MeshStandardMaterial> = {
  beige: new MeshStandardMaterial({ color: palette.crtBeige, roughness: 0.55 }),
  putty: new MeshStandardMaterial({ color: palette.crtPutty, roughness: 0.6 }),
  grey: new MeshStandardMaterial({ color: palette.crtGrey, roughness: 0.5 }),
  slate: new MeshStandardMaterial({ color: palette.crtSlate, roughness: 0.5 }),
  // Stand-in for the translucent purple case; real transmission comes with the models.
  violet: new MeshStandardMaterial({ color: palette.crtViolet, roughness: 0.25, emissive: palette.crtViolet, emissiveIntensity: 0.35 }),
};
const bezelMat = new MeshStandardMaterial({ color: palette.bezelInner, roughness: 0.7 });
let stickyMat: MeshStandardMaterial | undefined;

function stickyMaterial(): MeshStandardMaterial {
  if (stickyMat) return stickyMat;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = palette.sticky;
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = 'rgba(0,0,0,0.08)';
  ctx.fillRect(0, 0, 128, 22);
  ctx.fillStyle = '#2a2a6a';
  ctx.font = 'bold 40px "Segoe Print", "Comic Sans MS", cursive';
  ctx.textAlign = 'center';
  ctx.translate(64, 80);
  ctx.rotate(-0.12);
  ctx.fillText('YOU!', 0, 0);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  stickyMat = new MeshStandardMaterial({ map: tex, roughness: 0.85 });
  return stickyMat;
}

/** Engraved name plate on the chin. */
export function plateTexture(name: string): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 48;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#d9d2c0';
  ctx.fillRect(0, 0, 256, 48);
  ctx.strokeStyle = '#6d6556';
  ctx.lineWidth = 3;
  ctx.strokeRect(2, 2, 252, 44);
  ctx.fillStyle = '#26221c';
  ctx.font = 'bold 26px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name.toUpperCase(), 128, 26, 236);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

/** Pillow-shaped tube face: a plane bulged toward the viewer. */
function tubeGeometry(w: number, h: number): PlaneGeometry {
  const geo = new PlaneGeometry(w, h, 24, 18);
  const pos = geo.attributes.position;
  const bulge = w * 0.035;
  for (let i = 0; i < pos.count; i++) {
    const x = (pos.getX(i) / w) * 2;
    const y = (pos.getY(i) / h) * 2;
    pos.setZ(i, bulge * (1 - x * x * 0.85) * (1 - y * y * 0.85));
  }
  geo.computeVertexNormals();
  return geo;
}

/** Rear tube housing: flat bottom, tapering top and sides. Front at z=0, extends to -depth. */
function housingGeometry(w: number, h: number, depth: number): BoxGeometry {
  const geo = new BoxGeometry(1, 1, 1);
  geo.translate(0, 0.5, -0.5);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getZ(i) < -0.5) {
      pos.setX(i, pos.getX(i) * 0.58);
      pos.setY(i, pos.getY(i) * 0.62);
    }
  }
  geo.scale(w, h, depth);
  geo.computeVertexNormals();
  return geo;
}

export interface CrtBuild {
  group: Group;
  screen: Mesh;
  sticky: Mesh;
  plate: Mesh<PlaneGeometry, MeshStandardMaterial>;
  caseHeight: number;
  caseDepth: number;
}

/**
 * Placeholder CRT. Origin is the bottom-centre of the front face; +z faces the viewer.
 * The tube face is a separate mesh named screen_<projectId>.
 */
export function buildCrt(projectId: string, screenW: number, variant: CrtVariant): CrtBuild {
  const g = new Group();
  g.name = `crt_${projectId}`;
  const { screenH: sh, top, chin, caseW, caseH, depth } = crtDims(screenW);
  const sw = screenW;
  const shellD = caseW * 0.3;
  const mat = caseMats[variant];

  const shell = new Mesh(new BoxGeometry(caseW, caseH, shellD), mat);
  shell.position.set(0, caseH / 2, -shellD / 2);
  shell.name = `case_${projectId}`;
  const housing = new Mesh(housingGeometry(caseW * 0.94, caseH * 0.95, depth - shellD), mat);
  housing.position.set(0, 0, -shellD);

  // Recessed dark surround behind the tube face.
  const bezel = new Mesh(new PlaneGeometry(sw * 1.08, sh * 1.1), bezelMat);
  bezel.position.set(0, chin + sh / 2, 0.001);

  const screen = new Mesh(tubeGeometry(sw, sh));
  screen.position.set(0, chin + sh / 2, 0.002);
  screen.name = `screen_${projectId}`;
  screen.userData.projectId = projectId;

  // Name plate centred on the chin, a knob to the right.
  const plate = new Mesh(new PlaneGeometry(sw * 0.5, sw * 0.094), new MeshStandardMaterial({ roughness: 0.45, metalness: 0.2 }));
  plate.position.set(0, chin * 0.48, 0.002);
  plate.name = `plate_${projectId}`;
  const knob = new Mesh(new BoxGeometry(chin * 0.2, chin * 0.2, 0.01), bezelMat);
  knob.position.set(sw * 0.44, chin * 0.48, 0.005);

  const stickySize = Math.min(0.075, sw * 0.28);
  const sticky = new Mesh(new PlaneGeometry(stickySize, stickySize), stickyMaterial());
  sticky.position.set(caseW / 2 - stickySize * 0.55, chin + sh + top * 0.15, 0.012);
  sticky.rotation.z = -0.16;
  sticky.name = `sticky_${projectId}`;
  sticky.visible = false;

  for (const m of [shell, housing, knob]) {
    m.castShadow = true;
    m.receiveShadow = true;
  }
  plate.receiveShadow = true;
  sticky.castShadow = true;
  g.add(shell, housing, bezel, screen, plate, knob, sticky);
  return { group: g, screen, sticky, plate, caseHeight: caseH, caseDepth: depth };
}
