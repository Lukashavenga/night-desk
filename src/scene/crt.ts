import {
  AdditiveBlending, BoxGeometry, CanvasTexture, CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshBasicMaterial,
  MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, RepeatWrapping, SRGBColorSpace, Shape, TorusGeometry,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { crtDims, type CrtModel, type CrtVariant } from './layout';
import { blob } from '../props/contactShadows';
import { palette } from './palette';

const BASE: Record<CrtVariant, { color: string; rough: number; coat: number }> = {
  beige: { color: palette.crtBeige, rough: 0.5, coat: 0.12 },
  putty: { color: palette.crtPutty, rough: 0.55, coat: 0.1 },
  grey: { color: palette.crtGrey, rough: 0.44, coat: 0.18 },
  slate: { color: palette.crtSlate, rough: 0.46, coat: 0.18 },
  violet: { color: palette.crtViolet, rough: 0.2, coat: 1 },
  black: { color: '#1b1a1d', rough: 0.36, coat: 0.35 },
};

/** Shared grime: yellowing blotches, scuffs, drips and darker edges (multiplied over the case colour). */
let grimeTex: CanvasTexture | undefined;
function grime(): CanvasTexture {
  if (grimeTex) return grimeTex;
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 512, 512);
  let s = 7;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 70; i++) {
    const x = r() * 512;
    const y = r() * 512;
    const rad = 20 + r() * 90;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    const warm = r() > 0.5;
    g.addColorStop(0, warm ? 'rgba(150,120,70,0.13)' : 'rgba(60,50,40,0.1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = r() > 0.5 ? 'rgba(40,30,20,0.12)' : 'rgba(255,255,255,0.08)';
    ctx.fillRect(r() * 512, r() * 512, 1 + r() * 2, 1 + r() * 2);
  }
  ctx.strokeStyle = 'rgba(40,30,20,0.12)';
  for (let i = 0; i < 40; i++) {
    ctx.lineWidth = 0.5 + r() * 1.5;
    ctx.beginPath();
    const x = r() * 512;
    const y = r() * 512;
    ctx.moveTo(x, y);
    ctx.lineTo(x + (r() - 0.5) * 60, y + (r() - 0.5) * 20);
    ctx.stroke();
  }
  for (let i = 0; i < 18; i++) {
    const x = r() * 512;
    const y = r() * 300;
    const g = ctx.createLinearGradient(x, y, x, y + 80 + r() * 140);
    g.addColorStop(0, 'rgba(90,70,40,0.14)');
    g.addColorStop(1, 'rgba(90,70,40,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, 2 + r() * 4, 220);
  }
  const e = ctx.createRadialGradient(256, 256, 160, 256, 256, 380);
  e.addColorStop(0, 'rgba(0,0,0,0)');
  e.addColorStop(1, 'rgba(50,40,30,0.3)');
  ctx.fillStyle = e;
  ctx.fillRect(0, 0, 512, 512);
  grimeTex = new CanvasTexture(c);
  grimeTex.colorSpace = SRGBColorSpace;
  grimeTex.wrapS = grimeTex.wrapT = RepeatWrapping;
  return grimeTex;
}

function caseMaterial(variant: CrtVariant, seed: number): MeshPhysicalMaterial {
  const b = BASE[variant];
  const map = grime().clone();
  map.needsUpdate = true;
  map.offset.set((seed * 0.37) % 1, (seed * 0.61) % 1);
  map.repeat.set(0.8 + (seed % 3) * 0.15, 0.8 + (seed % 2) * 0.2);
  const m = new MeshPhysicalMaterial({ color: b.color, map, roughness: b.rough, clearcoat: b.coat, clearcoatRoughness: 0.45 });
  if (variant === 'violet') {
    m.sheen = 0.6;
    m.sheenColor.set('#d0a0ff');
    m.emissive.set(palette.crtViolet);
    m.emissiveIntensity = 0.22;
  }
  return m;
}

const bezelMat = new MeshStandardMaterial({ color: '#16130f', roughness: 0.62 });
const ventMat = new MeshStandardMaterial({ color: '#0b0a09', roughness: 0.9 });
const knobMat = new MeshStandardMaterial({ color: '#22201d', roughness: 0.35, metalness: 0.2 });
const chromeMat = new MeshPhysicalMaterial({ color: '#c9ccd2', metalness: 1, roughness: 0.28 });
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

const BRANDS: Record<CrtModel, string> = { monitor: 'NOVATEK', tv: 'TRINIVOX', portable: 'ZENTRA', terminal: 'IBX-3270', slim: 'MITSUVA' };

/** Small brand badge above the tube. */
function badgeMaterial(model: CrtModel, light: boolean): MeshStandardMaterial {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 48;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = light ? '#6d665a' : '#c9ccd2';
  ctx.font = 'italic bold 34px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(BRANDS[model], 128, 26);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return new MeshStandardMaterial({ map: t, transparent: true, metalness: 0.6, roughness: 0.35 });
}

const STICKER_STYLE: Record<string, [string, string]> = {
  'INSERT COIN': ['#ffd23f', '#1a1406'],
  '★ HI-SCORE': ['#ff4fa3', '#ffffff'],
  'DO NOT TURN OFF': ['#ff5a3c', '#ffffff'],
  'CH 3': ['#f2ead8', '#1a1a3a'],
};

function stickerMaterial(text: string): MeshStandardMaterial {
  const [bg, fg] = STICKER_STYLE[text] ?? ['#f2ead8', '#222'];
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(4, 4, 248, 88, 14);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(4, 4, 248, 20);
  ctx.fillStyle = fg;
  ctx.font = 'bold 40px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 52, 230);
  // Wear: scratches through the print
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 12; i++) ctx.fillRect(Math.random() * 256, Math.random() * 96, 2 + Math.random() * 20, 1);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return new MeshStandardMaterial({ map: t, transparent: true, roughness: 0.6 });
}

/** Grille texture: horizontal slots for speakers. */
function grilleMaterial(): MeshStandardMaterial {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#2a2622';
  ctx.fillRect(0, 0, 128, 256);
  ctx.fillStyle = '#0a0908';
  for (let y = 10; y < 246; y += 14) {
    ctx.beginPath();
    ctx.roundRect(10, y, 108, 6, 3);
    ctx.fill();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return new MeshStandardMaterial({ map: t, roughness: 0.8 });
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
function housingGeometry(w: number, h: number, depth: number, taperX = 0.6, taperY = 0.64): BoxGeometry {
  const geo = new BoxGeometry(1, 1, 1, 1, 1, 1);
  geo.translate(0, 0.5, -0.5);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getZ(i) < -0.5) {
      pos.setX(i, pos.getX(i) * taperX);
      pos.setY(i, pos.getY(i) * taperY);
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

function shadowed<T extends Mesh>(m: T): T {
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/**
 * Procedural CRT in one of several models (PC monitor, TV with side controls, portable with
 * a handle, chunky terminal, slim black set). Origin is the bottom-centre of the front face;
 * +z faces the viewer. The tube face is a separate mesh named screen_<id>.
 */
export function buildCrt(id: string, screenW: number, variant: CrtVariant, model: CrtModel = 'monitor', stickers: string[] = [], seed = 0): CrtBuild {
  const g = new Group();
  g.name = `crt_${id}`;
  const { screenH: sh, top, chin, caseW, caseH, depth, screenX: sx, panelW } = crtDims(screenW, model);
  const sw = screenW;
  const shellD = Math.min(caseW * 0.3, depth * 0.45);
  const mat = caseMaterial(variant, seed + 1);
  const light = variant === 'beige' || variant === 'putty';
  const r = model === 'terminal' ? Math.min(0.03, caseW * 0.07) : model === 'slim' ? 0.006 : Math.min(0.018, caseW * 0.04);

  const shell = shadowed(new Mesh(new RoundedBoxGeometry(caseW, caseH, shellD, 4, r), mat));
  shell.position.set(0, caseH / 2, -shellD / 2);
  shell.name = `case_${id}`;
  const taper = model === 'slim' ? [0.7, 0.75] : model === 'terminal' ? [0.72, 0.78] : [0.6, 0.64];
  const housing = shadowed(new Mesh(housingGeometry(caseW * 0.92, caseH * 0.95, depth - shellD, taper[0], taper[1]), mat));
  housing.position.set(0, 0.002, -shellD + 0.001);
  g.add(shell, housing);

  // Vent slots on top of the housing.
  for (let i = 0; i < 7; i++) {
    const v = new Mesh(new BoxGeometry(caseW * 0.5, 0.002, 0.006), ventMat);
    v.position.set(0, caseH * 0.95 * (1 - (1 - taper[1]) * (i + 1) / 8) + 0.0015, -shellD - (depth - shellD) * ((i + 1) / 9));
    g.add(v);
  }

  // Recessed bezel around the tube.
  const bez = model === 'slim' ? 1.06 : 1.12;
  const ow = sw * bez;
  const oh = sh * (bez + 0.02);
  const outer = roundedRect(new Shape(), -ow / 2, -oh / 2, ow, oh, sw * (model === 'slim' ? 0.02 : 0.05));
  outer.holes.push(roundedRect(new Shape(), -sw / 2, -sh / 2, sw, sh, sw * 0.07));
  const bezel = new Mesh(new ExtrudeGeometry(outer, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.004, bevelSegments: 3, curveSegments: 10 }), bezelMat);
  bezel.position.set(sx, chin + sh / 2, 0);
  bezel.receiveShadow = true;

  const tube = tubeGeometry(sw, sh, sw * 0.032);
  const screen = new Mesh(tube);
  screen.position.set(sx, chin + sh / 2, 0.0012);
  screen.name = `screen_${id}`;
  const glass = new Mesh(tube, glassMat.clone());
  glass.position.set(sx, chin + sh / 2, 0.0024);
  glass.renderOrder = 2;
  g.add(bezel, screen, glass);

  // Chin details per model.
  const plate = new Mesh(new PlaneGeometry(sw * 0.4, sw * 0.08), new MeshStandardMaterial({ roughness: 0.35, metalness: 0.25 }));
  plate.name = `plate_${id}`;
  const ledGeo = new BoxGeometry(0.008, 0.004, 0.003);
  const powerLed = new Mesh(ledGeo, new MeshBasicMaterial({ color: '#40ff70', toneMapped: false }));
  const hddLed = new Mesh(ledGeo, new MeshBasicMaterial({ color: '#ffa020', toneMapped: false }));
  const knob = (x: number, y: number, rad: number) => {
    const k = new Mesh(new CylinderGeometry(rad, rad * 1.08, 0.014, 24).rotateX(Math.PI / 2), knobMat);
    k.position.set(x, y, 0.007);
    const notch = new Mesh(new BoxGeometry(rad * 0.18, rad * 0.9, 0.002), chromeMat);
    notch.position.set(x, y + rad * 0.4, 0.0145);
    g.add(k, notch);
  };

  switch (model) {
    case 'tv': {
      // Right-hand control panel: speaker grille + two rotary dials + channel buttons.
      const px = caseW / 2 - panelW / 2 - 0.006;
      const panel = new Mesh(new PlaneGeometry(panelW * 0.82, sh * 0.9), grilleMaterial());
      panel.position.set(px, chin + sh * 0.42, 0.0015);
      g.add(panel);
      knob(px, chin + sh * 0.95, panelW * 0.22);
      knob(px, chin + sh * 0.95 - panelW * 0.55, panelW * 0.17);
      for (let i = 0; i < 4; i++) {
        const b = new Mesh(new BoxGeometry(panelW * 0.14, chin * 0.22, 0.006), knobMat);
        b.position.set(px - panelW * 0.3 + i * panelW * 0.2, chin * 0.5, 0.003);
        g.add(b);
      }
      plate.position.set(sx, chin * 0.5, 0.0015);
      powerLed.position.set(caseW / 2 - 0.02, chin * 0.5, 0.0015);
      hddLed.position.set(caseW / 2 - 0.035, chin * 0.5, 0.0015);
      break;
    }
    case 'portable': {
      // Carry handle on top and a speaker grille under the screen.
      const handle = shadowed(new Mesh(new TorusGeometry(caseW * 0.3, 0.008, 10, 28, Math.PI), new MeshStandardMaterial({ color: '#1c1a18', roughness: 0.5 })));
      handle.position.set(0, caseH - 0.002, -shellD * 0.5);
      g.add(handle);
      for (const side of [-1, 1]) {
        const lug = new Mesh(new BoxGeometry(0.018, 0.02, 0.026), knobMat);
        lug.position.set(side * caseW * 0.3, caseH + 0.004, -shellD * 0.5);
        g.add(lug);
      }
      const grille = new Mesh(new PlaneGeometry(sw * 0.44, chin * 0.55), grilleMaterial());
      grille.rotation.z = Math.PI / 2;
      grille.scale.set(chin * 0.55 / (sw * 0.44), (sw * 0.44) / (chin * 0.55), 1);
      grille.position.set(-sw * 0.22, chin * 0.5, 0.0015);
      g.add(grille);
      knob(sw * 0.22, chin * 0.5, chin * 0.14);
      knob(sw * 0.36, chin * 0.5, chin * 0.11);
      plate.position.set(-sw * 0.22, chin * 0.88, 0.0015);
      plate.scale.setScalar(0.7);
      powerLed.position.set(sw * 0.46, chin * 0.6, 0.0015);
      hddLed.position.set(sw * 0.46, chin * 0.4, 0.0015);
      break;
    }
    case 'terminal': {
      // Chunky chin with a floppy slot and eject button.
      const slot = new Mesh(new BoxGeometry(sw * 0.42, chin * 0.08, 0.006), ventMat);
      slot.position.set(sw * 0.18, chin * 0.42, 0.002);
      const eject = new Mesh(new BoxGeometry(chin * 0.12, chin * 0.08, 0.006), knobMat);
      eject.position.set(sw * 0.44, chin * 0.42, 0.003);
      g.add(slot, eject);
      plate.position.set(-sw * 0.24, chin * 0.42, 0.0015);
      plate.scale.setScalar(0.72);
      powerLed.position.set(sw * 0.44, chin * 0.72, 0.0015);
      hddLed.position.set(sw * 0.36, chin * 0.72, 0.0015);
      for (const side of [-1, 1]) for (let i = 0; i < 8; i++) {
        const v = new Mesh(new BoxGeometry(0.002, 0.005, shellD * 0.6), ventMat);
        v.position.set(side * (caseW / 2 + 0.0005), caseH * 0.3 + i * caseH * 0.06, -shellD * 0.5);
        g.add(v);
      }
      break;
    }
    case 'slim': {
      // Thin bezel with a chrome trim strip and twin speaker slots.
      const trim = new Mesh(new BoxGeometry(caseW * 0.92, 0.004, 0.003), chromeMat);
      trim.position.set(0, chin * 0.9, 0.002);
      g.add(trim);
      for (const side of [-1, 1]) {
        const grille = new Mesh(new PlaneGeometry(sw * 0.2, chin * 0.4), grilleMaterial());
        grille.position.set(side * sw * 0.38, chin * 0.45, 0.0015);
        g.add(grille);
      }
      plate.position.set(0, chin * 0.45, 0.0015);
      plate.scale.setScalar(0.65);
      powerLed.position.set(sw * 0.17, chin * 0.45, 0.0015);
      hddLed.position.set(sw * 0.2, chin * 0.45, 0.0015);
      break;
    }
    default: {
      plate.position.set(-sw * 0.06, chin * 0.46, 0.0015);
      knob(sw * 0.28, chin * 0.46, chin * 0.11);
      knob(sw * 0.36, chin * 0.46, chin * 0.11);
      powerLed.position.set(sw * 0.45, chin * 0.56, 0.0015);
      hddLed.position.set(sw * 0.45, chin * 0.36, 0.0015);
      for (const side of [-1, 1]) for (let i = 0; i < 6; i++) {
        const v = new Mesh(new BoxGeometry(0.002, 0.004, shellD * 0.55), ventMat);
        v.position.set(side * (caseW / 2 + 0.0005), caseH * 0.35 + i * caseH * 0.07, -shellD * 0.5);
        g.add(v);
      }
    }
  }
  plate.receiveShadow = true;
  g.add(plate, powerLed, hddLed);

  // Brand badge above the tube.
  const badge = new Mesh(new PlaneGeometry(sw * 0.28, sw * 0.052), badgeMaterial(model, light));
  badge.position.set(sx - sw * 0.3, chin + sh + top * 0.45, 0.0016);
  g.add(badge);

  // Stickers on the top-right of the front frame.
  stickers.forEach((text, i) => {
    const st = new Mesh(new PlaneGeometry(Math.min(0.075, sw * 0.28), Math.min(0.028, sw * 0.105)), stickerMaterial(text));
    st.position.set(sx + sw * 0.28 - i * 0.07, chin + sh + top * 0.5, 0.004);
    st.rotation.z = (seed % 2 ? 1 : -1) * 0.06;
    g.add(st);
  });

  const stickySize = Math.min(0.08, sw * 0.27);
  const sticky = new Mesh(new PlaneGeometry(stickySize, stickySize), stickyMaterial());
  sticky.position.set(sx + sw / 2 + stickySize * 0.1, chin + sh + top * 0.1, 0.014);
  sticky.rotation.z = -0.14;
  sticky.name = `sticky_${id}`;
  sticky.visible = false;
  sticky.castShadow = true;
  g.add(sticky);

  const contact = blob(caseW * 1.2, depth * 1.15, 0.6);
  contact.position.set(0, 0.0015, -depth / 2);
  g.add(contact);

  return { group: g, screen, glass, sticky, plate, powerLed, hddLed, caseHeight: caseH, caseDepth: depth };
}
