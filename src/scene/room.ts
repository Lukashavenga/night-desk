import {
  BoxGeometry, Color, CylinderGeometry, DirectionalLight, Group, HemisphereLight, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, PointLight, ShaderMaterial,
  SphereGeometry, SpotLight,
} from 'three';
import { palette } from './palette';

/** Key heights/positions shared with the layout (metres, y up, camera looks down -z). */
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
  shelfRightX: [0.92, 1.9] as const,
  shelfDepth: 0.31,
  window: { x0: -1.85, x1: -0.6, y0: 0.95, y1: 2.35 },
} as const;

export interface Room {
  group: Group;
  sky: Mesh<PlaneGeometry, ShaderMaterial>;
  sun: DirectionalLight;
  lamp: PointLight;
}

function box(w: number, h: number, d: number, mat: MeshStandardMaterial, x: number, y: number, z: number, name?: string): Mesh {
  const m = new Mesh(new BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  if (name) m.name = name;
  return m;
}

export function buildRoom(opts: { shadowMapSize: number }): Room {
  const g = new Group();
  g.name = 'room';

  const wallMat = new MeshStandardMaterial({ color: palette.wall, roughness: 0.92 });
  const floorMat = new MeshStandardMaterial({ color: palette.floor, roughness: 0.8 });
  const deskMat = new MeshStandardMaterial({ color: palette.deskWood, roughness: 0.55 });
  const shelfMat = new MeshStandardMaterial({ color: palette.shelfWood, roughness: 0.65 });
  const frameMat = new MeshStandardMaterial({ color: palette.windowFrame, roughness: 0.7 });

  const { wallZ, leftX, rightX, height, window: win } = ROOM;
  const t = 0.1; // wall thickness
  const wz = wallZ - t / 2;

  // Floor
  const floor = new Mesh(new PlaneGeometry(6, 6), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, 1.5);
  floor.receiveShadow = true;
  floor.name = 'floor';
  g.add(floor);

  // Back wall built around the window opening.
  const back = new Group();
  back.name = 'wall_back';
  back.add(box(win.x0 - leftX, height, t, wallMat, (leftX + win.x0) / 2, height / 2, wz));
  back.add(box(rightX - win.x1, height, t, wallMat, (win.x1 + rightX) / 2, height / 2, wz));
  back.add(box(win.x1 - win.x0, win.y0, t, wallMat, (win.x0 + win.x1) / 2, win.y0 / 2, wz));
  back.add(box(win.x1 - win.x0, height - win.y1, t, wallMat, (win.x0 + win.x1) / 2, (win.y1 + height) / 2, wz));
  g.add(back);

  // Side walls
  g.add(box(t, height, 3.2, wallMat, leftX - t / 2, height / 2, wallZ + 1.6, 'wall_left'));
  g.add(box(t, height, 3.2, wallMat, rightX + t / 2, height / 2, wallZ + 1.6, 'wall_right'));

  // Window frame, mullions and sill
  const fw = 0.05;
  const wx = (win.x0 + win.x1) / 2;
  const wy = (win.y0 + win.y1) / 2;
  const ww = win.x1 - win.x0;
  const wh = win.y1 - win.y0;
  const fz = wallZ - 0.04;
  const frame = new Group();
  frame.name = 'window_frame';
  frame.add(box(ww, fw, 0.08, frameMat, wx, win.y0 + fw / 2, fz));
  frame.add(box(ww, fw, 0.08, frameMat, wx, win.y1 - fw / 2, fz));
  frame.add(box(fw, wh, 0.08, frameMat, win.x0 + fw / 2, wy, fz));
  frame.add(box(fw, wh, 0.08, frameMat, win.x1 - fw / 2, wy, fz));
  frame.add(box(0.03, wh, 0.05, frameMat, wx, wy, fz));
  frame.add(box(ww, 0.03, 0.05, frameMat, wx, win.y0 + wh * 0.62, fz));
  frame.add(box(ww + 0.14, 0.035, 0.16, shelfMat, wx, win.y0 - 0.015, wallZ + 0.04));
  g.add(frame);

  // Sky behind the window (placeholder for sky-*.jpg).
  const sky = new Mesh(new PlaneGeometry(3.6, 2.4), skyMaterial());
  sky.position.set(wx + 0.1, wy + 0.1, wallZ - 1.1);
  sky.name = 'window_sky';
  g.add(sky);

  // Desk: top, two pedestals, modesty panel.
  const [dx0, dx1] = ROOM.deskX;
  const dDepth = ROOM.deskFront - wallZ;
  const dz = (ROOM.deskFront + wallZ) / 2;
  const desk = new Group();
  desk.name = 'desk';
  desk.add(box(dx1 - dx0, 0.045, dDepth, deskMat, (dx0 + dx1) / 2, ROOM.deskTop - 0.0225, dz, 'desk_top'));
  const ped = ROOM.deskTop - 0.045;
  desk.add(box(0.46, ped, dDepth - 0.06, deskMat, dx0 + 0.25, ped / 2, dz - 0.02));
  desk.add(box(0.46, ped, dDepth - 0.06, deskMat, dx1 - 0.25, ped / 2, dz - 0.02));
  desk.add(box(dx1 - dx0 - 1.0, 0.4, 0.02, deskMat, (dx0 + dx1) / 2, ped - 0.22, wallZ + 0.08));
  // Drawer lines (darker strips) for some silhouette.
  const drawerMat = new MeshStandardMaterial({ color: new Color(palette.deskWood).multiplyScalar(0.55), roughness: 0.6 });
  for (const x of [dx0 + 0.25, dx1 - 0.25]) {
    for (let i = 1; i <= 2; i++) desk.add(box(0.44, 0.012, 0.01, drawerMat, x, ped - i * 0.23, ROOM.deskFront - 0.05));
  }
  g.add(desk);

  // Shelves: right shelf with two boards, long top shelf.
  const shelves = new Group();
  shelves.name = 'shelves';
  const sd = ROOM.shelfDepth;
  const sz = wallZ + sd / 2;
  const [rx0, rx1] = ROOM.shelfRightX;
  for (const y of [ROOM.shelfLow, ROOM.shelfHigh]) {
    shelves.add(box(rx1 - rx0, 0.03, sd, shelfMat, (rx0 + rx1) / 2, y - 0.015, sz));
  }
  shelves.add(box(0.025, ROOM.shelfHigh - ROOM.shelfLow + 0.03, sd, shelfMat, rx0, (ROOM.shelfLow + ROOM.shelfHigh) / 2 - 0.015, sz));
  shelves.add(box(0.025, ROOM.shelfHigh - ROOM.shelfLow + 0.03, sd, shelfMat, rx1, (ROOM.shelfLow + ROOM.shelfHigh) / 2 - 0.015, sz));
  for (const x of [rx0 + 0.12, rx1 - 0.12]) {
    shelves.add(box(0.015, 0.08, sd * 0.6, shelfMat, x, ROOM.shelfLow - 0.06, wallZ + sd * 0.3));
  }
  g.add(shelves);

  // Keyboard placeholder in front of the centre CRT.
  const keyMat = new MeshStandardMaterial({ color: palette.crtBeige, roughness: 0.6 });
  g.add(box(0.46, 0.03, 0.16, keyMat, 0.05, ROOM.deskTop + 0.015, 0.3, 'keyboard'));

  // Desk lamp (warm practical light).
  const lampMat = new MeshStandardMaterial({ color: '#2e2a26', roughness: 0.4, metalness: 0.6 });
  const lamp = new Group();
  lamp.name = 'lamp';
  const lx = -1.15;
  const lz = -0.05;
  const base = new Mesh(new CylinderGeometry(0.07, 0.08, 0.02, 24), lampMat);
  base.position.set(lx, ROOM.deskTop + 0.01, lz);
  const arm = new Mesh(new CylinderGeometry(0.008, 0.008, 0.38, 8), lampMat);
  arm.position.set(lx + 0.02, ROOM.deskTop + 0.2, lz);
  arm.rotation.z = -0.12;
  const shade = new Mesh(new CylinderGeometry(0.03, 0.085, 0.11, 24, 1, true), lampMat);
  shade.position.set(lx - 0.04, ROOM.deskTop + 0.38, lz + 0.02);
  shade.rotation.z = 0.5;
  const bulb = new Mesh(new SphereGeometry(0.028, 16, 12), new MeshBasicMaterial({ color: new Color(palette.lamp).multiplyScalar(6) }));
  bulb.position.set(lx - 0.07, ROOM.deskTop + 0.35, lz + 0.02);
  bulb.name = 'lamp_bulb';
  for (const m of [base, arm, shade]) m.castShadow = true;
  lamp.add(base, arm, shade, bulb);
  g.add(lamp);

  const lampLight = new PointLight(palette.lamp, palette.lampIntensity, 3.5, 2);
  lampLight.position.set(bulb.position.x - 0.03, bulb.position.y - 0.04, bulb.position.z);
  lampLight.name = 'lamp_light';
  g.add(lampLight);

  // A second warm glow on the right shelf (stand-in for fairy lights, milestone 4).
  const shelfLight = new PointLight(palette.shelfGlow, 0.5, 2.0, 2);
  shelfLight.position.set(1.4, ROOM.shelfHigh - 0.08, -0.3);
  g.add(shelfLight);

  // Low sun through the window from behind the desk.
  const sun = new DirectionalLight(palette.sun, palette.sunIntensity);
  sun.position.set(-4.2, 1.9, -2.2);
  sun.target.position.set(-0.4, 0.95, -0.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(opts.shadowMapSize, opts.shadowMapSize);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  const sc = sun.shadow.camera;
  sc.left = -2.6; sc.right = 2.6; sc.top = 2.4; sc.bottom = -2.4; sc.near = 1; sc.far = 9;
  sun.name = 'sun';
  g.add(sun, sun.target);

  // Warm key pooling on the desk top (stand-in for baked sun/lamp bounce).
  const key = new SpotLight(palette.key, palette.keyIntensity, 5, 0.75, 0.7, 1.4);
  key.position.set(-0.6, 2.3, 1.3);
  key.target.position.set(-0.05, ROOM.deskTop, -0.1);
  key.castShadow = true;
  key.shadow.mapSize.set(opts.shadowMapSize / 2, opts.shadowMapSize / 2);
  key.shadow.bias = -0.0005;
  key.shadow.normalBias = 0.02;
  key.name = 'key';
  g.add(key, key.target);

  // Faint cool bounce from the room behind the camera so the desk front isn't pure black.
  const fill = new DirectionalLight(palette.fill, 0.5);
  fill.position.set(1.5, 1.6, 3.5);
  g.add(fill);

  const hemi = new HemisphereLight(palette.hemiSky, palette.hemiGround, palette.hemiIntensity);
  g.add(hemi);

  return { group: g, sky: sky as Mesh<PlaneGeometry, ShaderMaterial>, sun, lamp: lampLight };
}

/** Placeholder sundown sky: gradient, low sun, a row of gabled rooftops. HDR so the window blooms. */
function skyMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uTop: { value: new Color(palette.skyTop) },
      uMid: { value: new Color(palette.skyMid) },
      uHorizon: { value: new Color(palette.skyHorizon) },
      uSun: { value: new Color(palette.skySun) },
      uRoof: { value: new Color(palette.rooftops) },
      uIntensity: { value: 1.25 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop, uMid, uHorizon, uSun, uRoof;
      uniform float uIntensity;
      varying vec2 vUv;
      float hash(float n) { return fract(sin(n * 91.345) * 47453.53); }
      void main() {
        float y = vUv.y;
        vec3 col = mix(uHorizon, uMid, smoothstep(0.3, 0.72, y));
        col = mix(col, uTop, smoothstep(0.72, 1.0, y));
        vec2 sunPos = vec2(0.42, 0.3);
        float d = distance(vUv * vec2(1.6, 1.0), sunPos * vec2(1.6, 1.0));
        col += uSun * (smoothstep(0.05, 0.035, d) * 2.5 + exp(-d * 9.0) * 0.6);
        // Gabled rooftops
        float cells = 16.0;
        float cx = floor(vUv.x * cells);
        float f = fract(vUv.x * cells);
        float h = 0.2 + hash(cx) * 0.07;
        float spire = step(0.85, hash(cx + 3.0)) * smoothstep(0.12, 0.0, abs(f - 0.5)) * 0.16;
        float gable = step(0.45, hash(cx + 7.0)) * (0.5 - abs(f - 0.5)) * 0.14 + spire;
        float roof = h + gable;
        float inRoof = step(y, roof);
        col = mix(col * uIntensity, uRoof, inRoof);
        // A few lit windows in the rooftops
        vec2 wgrid = vUv * vec2(cells * 6.0, 90.0);
        vec2 wcell = floor(wgrid);
        vec2 wf = fract(wgrid);
        float pane = step(0.3, wf.x) * step(wf.x, 0.7) * step(0.25, wf.y) * step(wf.y, 0.75);
        float lit = step(0.9, hash(wcell.x * 13.1 + wcell.y * 7.7)) * pane * step(y, roof - 0.025);
        col += vec3(1.0, 0.62, 0.3) * lit * 0.45;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    toneMapped: false,
  });
}

export function setShadows(o: Object3D, cast: boolean, receive: boolean): void {
  o.traverse((c) => {
    if ((c as Mesh).isMesh) {
      c.castShadow = cast;
      c.receiveShadow = receive;
    }
  });
}
