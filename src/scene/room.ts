import {
  AdditiveBlending, BoxGeometry, Color, CylinderGeometry, DirectionalLight, Group, HemisphereLight, Mesh, MeshBasicMaterial,
  MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, PointLight, RepeatWrapping, SRGBColorSpace,
  SphereGeometry, SpotLight, TextureLoader, Vector3, type Texture,
} from 'three';
import deskmatUrl from '../../assets/textures/deskmat.jpg';
import wallUrl from '../../assets/textures/wall.jpg';
import woodUrl from '../../assets/textures/wood.jpg';
import type { SkyState } from '../time/skyState';
import { palette } from './palette';

/** Key heights/positions shared with the layout (metres, y up, window looks down -z = west). */
export const ROOM = {
  wallZ: -0.55, // inner face of back wall
  leftX: -1.95,
  rightX: 1.95,
  height: 2.7,
  deskTop: 0.74,
  deskX: [-1.45, 1.45] as const,
  deskFront: 0.55,
  shelfLow: 1.3,
  shelfHigh: 1.68,
  shelfRightX: [1.06, 1.92] as const,
  shelfDepth: 0.31,
  window: { x0: -1.85, x1: -0.45, y0: 0.86, y1: 2.45 },
} as const;

export interface Room {
  group: Group;
  sun: DirectionalLight;
  lamp: PointLight;
  lampGroup: Group;
  toggleLamp(): boolean;
  applySky(s: SkyState): void;
}

const loader = new TextureLoader();
function tex(url: string, anisotropy = 8): Texture {
  const t = loader.load(url);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = anisotropy;
  return t;
}

/** Box whose UVs are in world units / tile so textures keep a constant scale. */
function uvBox(w: number, h: number, d: number, tile: number): BoxGeometry {
  const g = new BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const dims: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      uv.setXY(k, (uv.getX(k) * dims[f][0]) / tile, (uv.getY(k) * dims[f][1]) / tile);
    }
  }
  return g;
}

function box(w: number, h: number, d: number, mat: MeshStandardMaterial, x: number, y: number, z: number, tile = 1, name?: string): Mesh {
  const m = new Mesh(uvBox(w, h, d, tile), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  if (name) m.name = name;
  return m;
}

export function buildRoom(opts: { shadowMapSize: number; anisotropy: number }): Room {
  const g = new Group();
  g.name = 'room';

  const wood = tex(woodUrl, opts.anisotropy);
  const wall = tex(wallUrl, opts.anisotropy);
  const wallMat = new MeshStandardMaterial({ map: wall, color: '#f0dde6', roughness: 0.93 });
  const floorMat = new MeshStandardMaterial({ map: wood, color: '#8a7a74', roughness: 0.62 });
  const deskMat = new MeshStandardMaterial({ map: wood, color: '#ffffff', roughness: 0.42, envMapIntensity: 0.9 });
  const shelfMat = new MeshStandardMaterial({ map: wood, color: '#d8c0a8', roughness: 0.5 });
  const frameMat = new MeshStandardMaterial({ color: palette.windowFrame, roughness: 0.55 });

  const { wallZ, leftX, rightX, height, window: win } = ROOM;
  const t = 0.12;
  const wz = wallZ - t / 2;

  const floor = new Mesh(new PlaneGeometry(6, 6), floorMat);
  floor.geometry.attributes.uv.array.forEach((_v, i, arr) => ((arr as Float32Array)[i] *= 4));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, 1.5);
  floor.receiveShadow = true;
  floor.name = 'floor';
  g.add(floor);

  const ceiling = new Mesh(new PlaneGeometry(6, 6), new MeshStandardMaterial({ color: '#3a2c30', roughness: 0.95 }));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(0, height, 1.5);
  g.add(ceiling);

  // Back wall around the window opening (a real hole: the city is outside).
  const back = new Group();
  back.name = 'wall_back';
  back.add(box(win.x0 - leftX, height, t, wallMat, (leftX + win.x0) / 2, height / 2, wz, 1.4));
  back.add(box(rightX - win.x1, height, t, wallMat, (win.x1 + rightX) / 2, height / 2, wz, 1.4));
  back.add(box(win.x1 - win.x0, win.y0, t, wallMat, (win.x0 + win.x1) / 2, win.y0 / 2, wz, 1.4));
  back.add(box(win.x1 - win.x0, height - win.y1, t, wallMat, (win.x0 + win.x1) / 2, (win.y1 + height) / 2, wz, 1.4));
  g.add(back);
  g.add(box(t, height, 3.2, wallMat, leftX - t / 2, height / 2, wallZ + 1.6, 1.4, 'wall_left'));
  g.add(box(t, height, 3.2, wallMat, rightX + t / 2, height / 2, wallZ + 1.6, 1.4, 'wall_right'));

  // Window: frame, mullions, sill and a faintly reflective pane.
  const fw = 0.06;
  const wx = (win.x0 + win.x1) / 2;
  const wy = (win.y0 + win.y1) / 2;
  const ww = win.x1 - win.x0;
  const wh = win.y1 - win.y0;
  const fz = wallZ - 0.05;
  const frame = new Group();
  frame.name = 'window_frame';
  frame.add(box(ww, fw, 0.09, frameMat, wx, win.y0 + fw / 2, fz));
  frame.add(box(ww, fw, 0.09, frameMat, wx, win.y1 - fw / 2, fz));
  frame.add(box(fw, wh, 0.09, frameMat, win.x0 + fw / 2, wy, fz));
  frame.add(box(fw, wh, 0.09, frameMat, win.x1 - fw / 2, wy, fz));
  for (const k of [1 / 3, 2 / 3]) frame.add(box(0.03, wh, 0.05, frameMat, win.x0 + ww * k, wy, fz));
  frame.add(box(ww, 0.03, 0.05, frameMat, wx, win.y0 + wh * 0.66, fz));
  frame.add(box(ww + 0.16, 0.04, 0.2, shelfMat, wx, win.y0 - 0.02, wallZ + 0.05, 0.8));
  g.add(frame);
  const pane = new Mesh(
    new PlaneGeometry(ww, wh),
    new MeshPhysicalMaterial({ color: '#000000', roughness: 0.04, metalness: 0, transparent: true, opacity: 1, depthWrite: false, envMapIntensity: 0.35, blending: AdditiveBlending }),
  );
  pane.position.set(wx, wy, fz - 0.01);
  pane.name = 'window_glass';
  g.add(pane);

  // Desk
  const [dx0, dx1] = ROOM.deskX;
  const dDepth = ROOM.deskFront - wallZ;
  const dz = (ROOM.deskFront + wallZ) / 2;
  const desk = new Group();
  desk.name = 'desk';
  desk.add(box(dx1 - dx0, 0.05, dDepth, deskMat, (dx0 + dx1) / 2, ROOM.deskTop - 0.025, dz, 1.1, 'desk_top'));
  const ped = ROOM.deskTop - 0.05;
  desk.add(box(0.46, ped, dDepth - 0.06, deskMat, dx0 + 0.25, ped / 2, dz - 0.02, 1.1));
  desk.add(box(0.46, ped, dDepth - 0.06, deskMat, dx1 - 0.25, ped / 2, dz - 0.02, 1.1));
  desk.add(box(dx1 - dx0 - 1.0, 0.4, 0.02, deskMat, (dx0 + dx1) / 2, ped - 0.22, wallZ + 0.08, 1.1));
  const brass = new MeshStandardMaterial({ color: '#c89a5a', roughness: 0.3, metalness: 1 });
  for (const x of [dx0 + 0.25, dx1 - 0.25]) {
    for (let i = 1; i <= 2; i++) {
      desk.add(box(0.44, 0.008, 0.008, new MeshStandardMaterial({ color: '#1a120c' }), x, ped - i * 0.23, ROOM.deskFront - 0.05));
      desk.add(box(0.08, 0.012, 0.015, brass, x, ped - i * 0.23 + 0.11, ROOM.deskFront - 0.04));
    }
  }
  g.add(desk);

  // Desk mat under the keyboard (ChatGPT-generated texture).
  const mat = new Mesh(new PlaneGeometry(0.98, 0.42), new MeshStandardMaterial({ map: tex(deskmatUrl, opts.anisotropy), roughness: 0.95 }));
  mat.rotation.x = -Math.PI / 2;
  mat.position.set(0.05, ROOM.deskTop + 0.002, 0.3);
  mat.receiveShadow = true;
  mat.name = 'deskmat';
  g.add(mat);

  // Shelves on the right
  const shelves = new Group();
  shelves.name = 'shelves';
  const sd = ROOM.shelfDepth;
  const sz = wallZ + sd / 2;
  const [rx0, rx1] = ROOM.shelfRightX;
  for (const y of [ROOM.shelfLow, ROOM.shelfHigh, 2.06]) {
    shelves.add(box(rx1 - rx0, 0.03, sd, shelfMat, (rx0 + rx1) / 2, y - 0.015, sz, 0.8));
  }
  shelves.add(box(0.025, 2.06 - ROOM.shelfLow + 0.03, sd, shelfMat, rx0, (ROOM.shelfLow + 2.06) / 2 - 0.015, sz, 0.8));
  g.add(shelves);

  // Desk lamp (warm practical light) by the window.
  const lampMat = new MeshStandardMaterial({ color: '#2a2622', roughness: 0.35, metalness: 0.7 });
  const lamp = new Group();
  lamp.name = 'lamp';
  const lx = -1.2;
  const lz = -0.12;
  const base = new Mesh(new CylinderGeometry(0.07, 0.08, 0.02, 32), lampMat);
  base.position.set(lx, ROOM.deskTop + 0.01, lz);
  const arm = new Mesh(new CylinderGeometry(0.008, 0.008, 0.4, 12), lampMat);
  arm.position.set(lx + 0.02, ROOM.deskTop + 0.21, lz);
  arm.rotation.z = -0.12;
  const shade = new Mesh(new CylinderGeometry(0.03, 0.09, 0.12, 32, 1, true), lampMat);
  shade.position.set(lx - 0.04, ROOM.deskTop + 0.4, lz + 0.02);
  shade.rotation.z = 0.55;
  const bulb = new Mesh(new SphereGeometry(0.026, 16, 12), new MeshBasicMaterial({ color: new Color('#e6a8ff').multiplyScalar(7), toneMapped: false }));
  bulb.position.set(lx - 0.075, ROOM.deskTop + 0.365, lz + 0.02);
  for (const m of [base, arm, shade]) m.castShadow = true;
  lamp.add(base, arm, shade, bulb);
  g.add(lamp);
  const lampLight = new PointLight('#c070ff', 1.3, 4, 2);
  lampLight.position.set(bulb.position.x - 0.03, bulb.position.y - 0.05, bulb.position.z);
  lampLight.castShadow = true;
  lampLight.shadow.mapSize.set(512, 512);
  lampLight.shadow.bias = -0.002;
  g.add(lampLight);

  // Sun through the window (direction from suncalc), plus sky ambient and a soft room fill.
  const sun = new DirectionalLight('#ffffff', 0);
  const sunTarget = new Vector3(-0.4, 0.95, -0.1);
  sun.target.position.copy(sunTarget);
  sun.castShadow = true;
  sun.shadow.mapSize.set(opts.shadowMapSize, opts.shadowMapSize);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 3;
  const sc = sun.shadow.camera;
  sc.left = -2.8; sc.right = 2.8; sc.top = 2.6; sc.bottom = -2.6; sc.near = 0.5; sc.far = 14;
  sun.name = 'sun';
  g.add(sun, sun.target);

  const hemi = new HemisphereLight('#8a6ad0', '#3a2418', 0.5);
  g.add(hemi);

  // Warm overhead key (practical bounce), stronger by day, lamp-coloured at night.
  const key = new SpotLight(palette.key, 8, 5, 0.8, 0.75, 1.4);
  key.position.set(-0.4, 2.4, 1.4);
  key.target.position.set(-0.05, ROOM.deskTop, -0.1);
  key.castShadow = true;
  key.shadow.mapSize.set(opts.shadowMapSize / 2, opts.shadowMapSize / 2);
  key.shadow.bias = -0.0005;
  key.shadow.normalBias = 0.02;
  g.add(key, key.target);

  const fill = new DirectionalLight(palette.fill, 0.6);
  fill.position.set(1.5, 1.6, 3.5);
  g.add(fill);

  const tmpC = new Color();
  const lampC = new Color(palette.lamp);
  let lampOn = true;
  const bulbMat = bulb.material as MeshBasicMaterial;
  const bulbOn = bulbMat.color.clone();
  return {
    group: g,
    sun,
    lamp: lampLight,
    lampGroup: lamp,
    toggleLamp() {
      lampOn = !lampOn;
      lampLight.intensity = lampOn ? 1.3 : 0;
      bulbMat.color.copy(bulbOn).multiplyScalar(lampOn ? 1 : 0.02);
      return lampOn;
    },
    applySky(s: SkyState) {
      const up = s.sunDir.y > -0.03;
      sun.position.copy(sunTarget).addScaledVector(s.sunDir, 9);
      sun.color.copy(s.sunColor);
      sun.intensity = up ? s.sunIntensity * (1 - s.cloud * 0.75) * 1.7 : 0;
      sun.castShadow = up;
      hemi.color.copy(s.zenith).lerp(s.horizon, 0.5);
      hemi.intensity = 0.32 + s.ambient * 0.55;
      key.color.copy(tmpC.copy(s.horizon).lerp(lampC, 0.55)).lerp(lampC, s.night);
      key.intensity = 3.5 + 6 * (1 - s.night);
    },
  };
}
