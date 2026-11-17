import {
  AdditiveBlending, BoxGeometry, CanvasTexture, CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshBasicMaterial,
  MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, Shape,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { crtDims, type CrtVariant } from './layout';
import { blob } from '../props/contactShadows';
import { palette } from './palette';

const caseMats: Record<CrtVariant, MeshPhysicalMaterial> = {
  beige: new MeshPhysicalMaterial({ color: palette.crtBeige, roughness: 0.48, clearcoat: 0.15, clearcoatRoughness: 0.5 }),
  putty: new MeshPhysicalMaterial({ color: palette.crtPutty, roughness: 0.52, clearcoat: 0.1, clearcoatRoughness: 0.6 }),
  grey: new MeshPhysicalMaterial({ color: palette.crtGrey, roughness: 0.42, clearcoat: 0.2, clearcoatRoughness: 0.4 }),
  slate: new MeshPhysicalMaterial({ color: palette.crtSlate, roughness: 0.45, clearcoat: 0.2, clearcoatRoughness: 0.4 }),
  // Translucent purple plastic look (iMac-era); light glows through via emissive + sheen.
  violet: new MeshPhysicalMaterial({
    color: palette.crtViolet, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.08, sheen: 0.6, sheenColor: '#d0a0ff',
    emissive: palette.crtViolet, emissiveIntensity: 0.28, transparent: true, opacity: 0.94,
  }),
};
const bezelMat = new MeshStandardMaterial({ color: '#16130f', roughness: 0.62 });
const ventMat = new MeshStandardMaterial({ color: '#0b0a09', roughness: 0.9 });
const knobMat = new MeshStandardMaterial({ color: '#22201d', roughness: 0.35, metalness: 0.2 });
const glassMat = new MeshPhysicalMaterial({
  color: '#000000', roughness: 0.07, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.6,
  transparent: true, depthWrite: false, blending: AdditiveBlending,
});
let stickyMat: MeshStandardMaterial | undefined;

function stickyMaterial(): MeshStandardMaterial {
  if (stickyMat) return stickyMat;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = palette.sticky;
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = 'rgba(0,0,0,0.07)';
  ctx.fillRect(0, 0, 256, 40);
  ctx.fillStyle = '#26245e';
  ctx.font = 'bold 70px "Segoe Print", "Comic Sans MS", cursive';
  ctx.textAlign = 'center';
  ctx.translate(128, 120);
  ctx.rotate(-0.12);
  ctx.fillText('raid', 0, 0);
  ctx.fillText('fri!', 6, 72);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  stickyMat = new MeshStandardMaterial({ map: tex, roughness: 0.85 });
  return stickyMat;
}

const BRANDS: Record<CrtVariant, string> = { beige: 'ZENTRA', putty: 'TRINIVOX', grey: 'NOVATEK', slate: 'MITSUVA', violet: 'iVIOLET' };
const badgeCache = new Map<string, MeshStandardMaterial>();

/** Small silver brand badge above the tube. */
function badgeMaterial(variant: CrtVariant): MeshStandardMaterial {
  let m = badgeCache.get(variant);
  if (m) return m;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 48;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = variant === 'beige' || variant === 'putty' ? '#6d665a' : '#c9ccd2';
  ctx.font = 'italic bold 34px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(BRANDS[variant], 128, 26);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  m = new MeshStandardMaterial({ map: t, transparent: true, metalness: 0.6, roughness: 0.35 });
  badgeCache.set(variant, m);
  return m;
}

/** Engraved name plate on the chin. */
export function plateTexture(name: string): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 96);
  g.addColorStop(0, '#e6dfcc');
  g.addColorStop(1, '#bfb69f');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 96);
  ctx.strokeStyle = '#5d5546';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 504, 88);
  ctx.fillStyle = '#211d17';
  ctx.font = 'bold 50px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name.toUpperCase(), 256, 52, 470);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function roundedRect(s: Shape, x: number, y: number, w: number, h: number, r: number): Shape {
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/** Pillow-shaped tube face: a plane bulged toward the viewer. */
function tubeGeometry(w: number, h: number, bulge: number): PlaneGeometry {
  const geo = new PlaneGeometry(w, h, 32, 24);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = (pos.getX(i) / w) * 2;
    const y = (pos.getY(i) / h) * 2;
    pos.setZ(i, bulge * (1 - x * x * 0.9) * (1 - y * y * 0.9));
  }
  geo.computeVertexNormals();
  return geo;
}

/** Rear tube housing: flat bottom, tapering top and sides. Front at z=0, extends to -depth. */
function housingGeometry(w: number, h: number, depth: number): BoxGeometry {
  const geo = new BoxGeometry(1, 1, 1, 1, 1, 1);
  geo.translate(0, 0.5, -0.5);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getZ(i) < -0.5) {
      pos.setX(i, pos.getX(i) * 0.6);
      pos.setY(i, pos.getY(i) * 0.64);
    }
  }
  geo.scale(w, h, depth);
  geo.computeVertexNormals();
  return geo;
}

export interface CrtBuild {
  group: Group;
  screen: Mesh;
  glass: Mesh;
  sticky: Mesh;
  plate: Mesh<PlaneGeometry, MeshStandardMaterial>;
  powerLed: Mesh<BoxGeometry, MeshBasicMaterial>;
  hddLed: Mesh<BoxGeometry, MeshBasicMaterial>;
  caseHeight: number;
  caseDepth: number;
}

/**
 * Procedural CRT. Origin is the bottom-centre of the front face; +z faces the viewer.
 * The tube face is a separate mesh named screen_<projectId>; a glass layer over it adds
 * environment reflections.
 */
export function buildCrt(projectId: string, screenW: number, variant: CrtVariant): CrtBuild {
  const g = new Group();
  g.name = `crt_${projectId}`;
  const { screenH: sh, top, chin, caseW, caseH, depth } = crtDims(screenW);
  const sw = screenW;
  const shellD = caseW * 0.3;
  const mat = caseMats[variant];
  const r = Math.min(0.018, caseW * 0.04);

  const shell = new Mesh(new RoundedBoxGeometry(caseW, caseH, shellD, 3, r), mat);
  shell.position.set(0, caseH / 2, -shellD / 2);
  shell.name = `case_${projectId}`;
  const housing = new Mesh(housingGeometry(caseW * 0.92, caseH * 0.94, depth - shellD), mat);
  housing.position.set(0, 0.002, -shellD + 0.001);

  // Vent slots on top of the housing.
  const vents = new Group();
  for (let i = 0; i < 7; i++) {
    const v = new Mesh(new BoxGeometry(caseW * 0.5, 0.002, 0.006), ventMat);
    v.position.set(0, caseH * 0.94 * (1 - 0.36 * (i + 1) / 8) + 0.0015, -shellD - (depth - shellD) * ((i + 1) / 9));
    vents.add(v);
  }

  // Recessed bezel: a frame with a rounded opening, bevelled inward toward the tube.
  const ow = sw * 1.12;
  const oh = sh * 1.14;
  const outer = roundedRect(new Shape(), -ow / 2, -oh / 2, ow, oh, sw * 0.05);
  const hole = roundedRect(new Shape(), -sw / 2, -sh / 2, sw, sh, sw * 0.07);
  outer.holes.push(hole);
  const bezelGeo = new ExtrudeGeometry(outer, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.004, bevelSegments: 3, curveSegments: 10 });
  const bezel = new Mesh(bezelGeo, bezelMat);
  bezel.position.set(0, chin + sh / 2, 0.0);
  bezel.receiveShadow = true;

  const bulge = sw * 0.032;
  const tube = tubeGeometry(sw, sh, bulge);
  const screen = new Mesh(tube);
  screen.position.set(0, chin + sh / 2, 0.0012);
  screen.name = `screen_${projectId}`;
  screen.userData.projectId = projectId;
  // Per-CRT copy so a zoomed-in tube can fade its reflections out.
  const glass = new Mesh(tube, glassMat.clone());
  glass.position.set(0, chin + sh / 2, 0.0024);
  glass.renderOrder = 2;

  // Chin: name plate, knobs, power + HDD LEDs.
  const plate = new Mesh(new PlaneGeometry(sw * 0.46, sw * 0.086), new MeshStandardMaterial({ roughness: 0.35, metalness: 0.25 }));
  plate.position.set(-sw * 0.06, chin * 0.46, 0.0015);
  plate.name = `plate_${projectId}`;
  const knobGeo = new CylinderGeometry(chin * 0.11, chin * 0.12, 0.012, 20);
  knobGeo.rotateX(Math.PI / 2);
  const knob1 = new Mesh(knobGeo, knobMat);
  knob1.position.set(sw * 0.28, chin * 0.46, 0.006);
  const knob2 = knob1.clone();
  knob2.position.x = sw * 0.36;
  const ledGeo = new BoxGeometry(0.008, 0.004, 0.003);
  const powerLed = new Mesh(ledGeo, new MeshBasicMaterial({ color: '#40ff70', toneMapped: false }));
  powerLed.position.set(sw * 0.45, chin * 0.56, 0.0015);
  const hddLed = new Mesh(ledGeo, new MeshBasicMaterial({ color: '#ffa020', toneMapped: false }));
  hddLed.position.set(sw * 0.45, chin * 0.36, 0.0015);

  const stickySize = Math.min(0.08, sw * 0.27);
  const sticky = new Mesh(new PlaneGeometry(stickySize, stickySize), stickyMaterial());
  sticky.position.set(caseW / 2 - stickySize * 0.6, chin + sh + top * 0.1, 0.014);
  sticky.rotation.z = -0.14;
  sticky.name = `sticky_${projectId}`;
  sticky.visible = false;

  // Brand badge above the tube, side vents on the shell.
  const badge = new Mesh(new PlaneGeometry(sw * 0.3, sw * 0.056), badgeMaterial(variant));
  badge.position.set(-sw * 0.3, chin + sh + top * 0.45, 0.0016);
  const sideVents = new Group();
  for (const side of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const v = new Mesh(new BoxGeometry(0.002, 0.004, shellD * 0.55), ventMat);
      v.position.set(side * (caseW / 2 + 0.0005), caseH * 0.35 + i * caseH * 0.07, -shellD * 0.5);
      sideVents.add(v);
    }
  }
  g.add(badge, sideVents);
  // Contact shadow under the case.
  const contact = blob(caseW * 1.2, depth * 1.15, 0.6);
  contact.position.set(0, 0.0015, -depth / 2);
  g.add(contact);

  for (const m of [shell, housing, knob1, knob2]) {
    m.castShadow = true;
    m.receiveShadow = true;
  }
  plate.receiveShadow = true;
  sticky.castShadow = true;
  g.add(shell, housing, vents, bezel, screen, glass, plate, knob1, knob2, powerLed, hddLed, sticky);
  return { group: g, screen, glass, sticky, plate, powerLed, hddLed, caseHeight: caseH, caseDepth: depth };
}
