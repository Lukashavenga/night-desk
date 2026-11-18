import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, CylinderGeometry,
  DirectionalLight, Group, HalfFloatType, HemisphereLight, LinearFilter, Mesh, MeshBasicMaterial, MeshPhysicalMaterial,
  MeshStandardMaterial, Scene, SphereGeometry, SRGBColorSpace, TorusGeometry, TubeGeometry, Vector2, Vector3,
  WebGLRenderTarget, type Camera, type Material, type Object3D, type PerspectiveCamera, type Texture,
  type WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/*
 * The 90s "grape" CRT: a translucent purple case you can see into. The case is frosted plastic
 * whose see-through amount falls towards grazing angles (light travels through more plastic at the
 * silhouette), so the edges read as thick, saturated shell while the faces show the works, softly
 * blurred: the black-coated tube funnel and its glass neck with the gun's heater glowing, the copper
 * deflection yoke, a degauss coil, the chassis board with its flyback, caps and heatsink, speakers
 * behind the chin and the cable loom. The internals are slightly desaturated and tinted, as if
 * seen through frosted plastic.
 */

/*
 * Fake transmission. Real MeshPhysicalMaterial transmission re-renders every opaque object in the
 * room into a buffer each frame just so this one case can look through itself: a large frame-rate
 * cost. Alpha blending is cheap but flickers (no stable "which layer is in front" between shell,
 * housing and the works as the camera drifts). Instead:
 *
 *  - the works live in their own tiny scene (not in the room), with their own soft lights;
 *  - once per camera move they are rendered from the real camera into a half-resolution target
 *    (~20 draw calls after merging by material);
 *  - the case is drawn as an ordinary opaque object (depth write, no sorting, full shadow caster)
 *    and, at each pixel, swaps most of its diffuse lighting for a frost-blurred, grape-tinted
 *    sample of that target at the same screen position, nudged by the surface normal.
 *
 * Every input is a pure function of the view, so it cannot flicker, and when the camera is still
 * the target is not re-rendered at all.
 */

interface GrapeWindow {
  rt: WebGLRenderTarget;
  inner: Scene;
  works: Group;
  crt: Object3D;
  uniforms: { tInside: { value: Texture }; uFrost: { value: number }; uTanHalfFov: { value: number }; uAspect: { value: number } };
  key: Float32Array;
  /** 0 = programs not compiled, 1 = compiling (in parallel, off the frame), 2 = ready. */
  state: 0 | 1 | 2;
}
const _size = new Vector2();
const _clear = new Color();

function updateWindow(w: GrapeWindow, renderer: WebGLRenderer, scene: Scene, camera: Camera): void {
  const cam = camera as PerspectiveCamera;
  if (w.state !== 2) {
    // Compile the works' programs without stalling a frame; until then the case shows its empty,
    // softly lit inside (the target starts cleared).
    if (w.state === 0) {
      w.state = 1;
      w.inner.environment = scene.environment;
      w.works.matrix.copy(w.crt.matrixWorld);
      w.works.updateMatrixWorld(true);
      // Deferred: compile() resets the renderer's current render state, so never call it mid-render.
      setTimeout(() => {
        renderer.compileAsync(w.inner, camera).catch(() => undefined).then(() => { w.state = 2; });
      });
    }
    return;
  }
  renderer.getDrawingBufferSize(_size);
  const scale = renderer.getPixelRatio() > 1.5 ? 0.35 : 0.5;
  const rw = Math.max(64, Math.round(_size.x * scale));
  const rh = Math.max(64, Math.round(_size.y * scale));
  // Re-render only when something that changes the picture moved: camera, projection, the set, size.
  const k = w.key;
  let same = k[48] === rw && k[49] === rh;
  const src = [cam.matrixWorld.elements, cam.projectionMatrix.elements, w.crt.matrixWorld.elements];
  for (let a = 0; a < 3; a++) for (let i = 0; i < 16; i++) {
    const v = src[a][i];
    if (k[a * 16 + i] !== v) { same = false; k[a * 16 + i] = v; }
  }
  if (same) return;
  k[48] = rw;
  k[49] = rh;
  if (w.rt.width !== rw || w.rt.height !== rh) w.rt.setSize(rw, rh);

  w.works.matrix.copy(w.crt.matrixWorld);
  w.works.updateMatrixWorld(true);
  w.inner.environment = scene.environment;
  w.uniforms.uTanHalfFov.value = Math.tan(((cam.fov ?? 40) * Math.PI) / 360);
  w.uniforms.uAspect.value = rw / rh;

  const prevTarget = renderer.getRenderTarget();
  const prevFace = renderer.getActiveCubeFace();
  const prevMip = renderer.getActiveMipmapLevel();
  const prevAlpha = renderer.getClearAlpha();
  renderer.getClearColor(_clear);
  const autoReset = renderer.info.autoReset;
  renderer.info.autoReset = false;
  renderer.setRenderTarget(w.rt);
  renderer.setClearColor(0x000000, 0);
  renderer.state.buffers.depth.setMask(true);
  renderer.clear(true, true, false);
  renderer.render(w.inner, camera);
  renderer.setClearColor(_clear, prevAlpha);
  renderer.setRenderTarget(prevTarget, prevFace, prevMip);
  renderer.info.autoReset = autoReset;
}

/**
 * Turns the case material into frosted, grape-tinted, see-through plastic, looking into `works`.
 * `caseMeshes` drive the update (it happens when they are about to be drawn, i.e. only when the set
 * is on screen).
 */
export function grapeCase(m: MeshPhysicalMaterial, crt: Object3D, caseMeshes: Mesh[], works: Group): void {
  m.sheen = 0.5;
  m.sheenColor.set('#d8b0ff');
  m.sheenRoughness = 0.45;
  m.emissive.set('#5a2a9a');
  m.emissiveIntensity = 0.1;

  const rt = new WebGLRenderTarget(64, 64, { type: HalfFloatType, depthBuffer: true, generateMipmaps: false, minFilter: LinearFilter, magFilter: LinearFilter });
  rt.texture.name = 'grape_inside';
  const inner = new Scene();
  inner.name = 'grape_inside';
  inner.matrixWorldAutoUpdate = false;
  works.matrixAutoUpdate = false;
  inner.add(works);
  // Light reaching the works through frosted plastic is soft and comes from everywhere: a warm sky
  // fill from above, a cool bounce from the desk, and a broad key from the room side.
  const hemi = new HemisphereLight('#ffd9b8', '#3a2a40', 2.2);
  const key = new DirectionalLight('#ffc89a', 1.4);
  key.position.set(-0.3, 0.6, 0.5);
  works.add(hemi, key, key.target);

  const w: GrapeWindow = {
    rt, inner, works, crt,
    uniforms: { tInside: { value: rt.texture }, uFrost: { value: 0.006 }, uTanHalfFov: { value: 0.36 }, uAspect: { value: 16 / 9 } },
    key: new Float32Array(50),
    state: 0,
  };
  for (const cm of caseMeshes) cm.onBeforeRender = (renderer, scene, camera) => updateWindow(w, renderer, scene, camera);

  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, w.uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vGrapeClip;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvGrapeClip = gl_Position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
      varying vec4 vGrapeClip;
      uniform sampler2D tInside;
      uniform float uFrost, uTanHalfFov, uAspect;`)
      .replace(
        '#include <transmission_fragment>',
        // Grazing views cross more plastic: less see-through, so edges and corners read as thick,
        // saturated shell. The works are seen through a light grape tint rather than the dark case
        // colour, blurred by a fixed frost radius in world units (so it holds at any distance), and
        // the empty inside of the case glows faintly with the light coming through the other walls.
        `{
          float grazing = 1.0 - abs(dot(nonPerturbedNormal, normalize(vViewPosition)));
          float seeThrough = 0.86 * mix(1.0, 0.25, pow(grazing, 2.2));
          vec2 suv = vGrapeClip.xy / vGrapeClip.w * 0.5 + 0.5;
          // Refraction from the smooth surface normal only: the moulding stipple in the normal map
          // would scatter the lookup per pixel and sparkle as the camera drifts.
          suv += nonPerturbedNormal.xy * 0.004;
          float r = uFrost / (max(length(vViewPosition), 0.05) * uTanHalfFov * 2.0);
          vec4 acc = vec4(0.0);
          for (int i = 0; i < 12; i++) {
            float fi = float(i) + 0.5;
            float rr = sqrt(fi / 12.0) * r;
            float a = fi * 2.39996;
            acc += texture2D(tInside, suv + vec2(cos(a) / uAspect, sin(a)) * rr);
          }
          acc /= 12.0;
          vec3 grapeTint = min(mix(vec3(1.0), material.diffuseContribution * 2.2, 0.55), vec3(1.0));
          // The works' own scene has fixed soft lights (it renders roughly albedo under unit light), so
          // relight it with the light actually falling on this patch of plastic: dim at night, warm
          // under the lamp, darker where the case is in shadow. A small floor keeps the heater glow.
          vec3 irr = totalDiffuse / max(diffuseColor.rgb, vec3(0.04));
          vec3 hollow = totalDiffuse * 0.55;
          vec3 seen = (acc.rgb * (irr * 0.6 + 0.012) + hollow * (1.0 - acc.a)) * grapeTint;
          totalDiffuse = mix(totalDiffuse, seen, seeThrough);
        }`,
      );
  };
  m.customProgramCacheKey = () => 'grape-case-fake';
}

/** Translucent case pieces: full shadow casters (the works inside are not in the room's shadow pass). */
export function translucentCaseMesh(m: Mesh): void {
  m.castShadow = true;
}

/** Merges the works' static meshes per material: ~90 parts down to about 20 draw calls. */
function mergeByMaterial(g: Group): void {
  g.updateMatrixWorld(true);
  const buckets = new Map<Material, Mesh[]>();
  for (const o of [...g.children]) {
    const m = o as Mesh;
    if (!m.isMesh || Array.isArray(m.material)) continue;
    const list = buckets.get(m.material) ?? [];
    list.push(m);
    buckets.set(m.material, list);
  }
  for (const [mat, list] of buckets) {
    if (list.length < 2) continue;
    const geos = list.map((m) => {
      const geo = m.geometry.clone();
      geo.applyMatrix4(m.matrix);
      return geo;
    });
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    for (const m of list) { g.remove(m); m.geometry.dispose(); }
    for (const geo of geos) geo.dispose();
    g.add(new Mesh(merged, mat));
  }
}

/** Seen through frosted plastic: pull colour towards a tinted grey without adding light. */
function hazed<T extends Material>(m: T, amount = 0.3): T {
  // Light scattered in through the frosted shell: a soft fill so the works aren't lost in the dark.
  const sm = m as unknown as MeshStandardMaterial;
  if (sm.isMeshStandardMaterial) {
    sm.emissive.copy(sm.color);
    sm.emissiveMap = sm.map;
    sm.emissiveIntensity = 0.32;
  }
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <dithering_fragment>',
      `#include <dithering_fragment>
      float lum = dot(gl_FragColor.rgb, vec3(0.3, 0.55, 0.15));
      gl_FragColor.rgb = mix(gl_FragColor.rgb, lum * vec3(0.92, 0.82, 1.15), ${amount.toFixed(2)});`,
    );
  };
  m.customProgramCacheKey = () => `hazed-${amount}`;
  return m;
}

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

/** Chassis board: green solder mask, copper traces, pads and silkscreen. */
function pcbTexture(): CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d')!;
  const r = rng(404);
  x.fillStyle = '#1d4f2a';
  x.fillRect(0, 0, S, S);
  for (let i = 0; i < 40; i++) {
    x.fillStyle = `rgba(${r() < 0.5 ? '40,100,52' : '14,50,24'},0.25)`;
    x.fillRect(r() * S, r() * S, 20 + r() * 80, 20 + r() * 80);
  }
  // Traces: Manhattan runs with 45° jogs.
  for (let i = 0; i < 110; i++) {
    x.strokeStyle = r() < 0.8 ? 'rgba(84,150,86,0.85)' : 'rgba(150,170,120,0.8)';
    x.lineWidth = r() < 0.8 ? 2 : 6;
    let px = r() * S, py = r() * S;
    x.beginPath();
    x.moveTo(px, py);
    for (let k = 0; k < 4; k++) {
      const d = 20 + r() * 90;
      const dir = Math.floor(r() * 4);
      if (dir === 0) px += d; else if (dir === 1) px -= d; else if (dir === 2) py += d; else py -= d;
      x.lineTo(px, py);
      px += 8; py += 8;
      x.lineTo(px, py);
    }
    x.stroke();
    x.fillStyle = '#c9c6b8';
    x.beginPath();
    x.arc(px, py, 3.5, 0, Math.PI * 2);
    x.fill();
  }
  // IC footprints and silkscreen.
  x.font = 'bold 14px monospace';
  for (let i = 0; i < 26; i++) {
    const px = 20 + r() * (S - 60), py = 20 + r() * (S - 40);
    x.strokeStyle = 'rgba(235,235,225,0.85)';
    x.lineWidth = 1.5;
    x.strokeRect(px, py, 18 + r() * 40, 10 + r() * 22);
    x.fillStyle = 'rgba(235,235,225,0.9)';
    x.fillText(`${['C', 'R', 'Q', 'T', 'IC', 'D'][Math.floor(r() * 6)]}${100 + Math.floor(r() * 800)}`, px, py - 3);
  }
  x.font = 'bold 22px monospace';
  x.fillText('MITSUVA  PWB-1294', 30, S - 24);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export interface InternalsDims {
  caseW: number;
  caseH: number;
  depth: number;
  shellD: number;
  sw: number;
  sh: number;
  sx: number;
  chin: number;
}

/** Superellipse ring point: exponent 2 = circle, large = rounded rectangle. */
function superPt(a: number, b: number, n: number, th: number): [number, number] {
  const c = Math.cos(th), s = Math.sin(th);
  return [a * Math.sign(c) * Math.abs(c) ** (2 / n), b * Math.sign(s) * Math.abs(s) ** (2 / n)];
}

/** The works inside the translucent set. Origin and axes match buildCrt (front face at z = 0). */
export function crtInternals(d: InternalsDims): Group {
  const g = new Group();
  g.name = 'crt_internals';
  const cy = d.chin + d.sh / 2;
  const add = (geo: BufferGeometry, mat: Material, x = 0, y = 0, z = 0) => {
    const m = new Mesh(geo, mat);
    m.position.set(x, y, z);
    // No shadows: the works sit in their own little scene, lit softly as if through the plastic.
    g.add(m);
    return m;
  };

  const aquadag = hazed(new MeshStandardMaterial({ color: '#3c3844', roughness: 0.5, metalness: 0.3 }));
  const steel = hazed(new MeshStandardMaterial({ color: '#9aa0a6', roughness: 0.35, metalness: 0.9 }));
  const copper = hazed(new MeshStandardMaterial({ color: '#c06a2e', roughness: 0.32, metalness: 0.85 }));
  const blackPlastic = hazed(new MeshStandardMaterial({ color: '#141216', roughness: 0.5 }));
  const rubberRed = hazed(new MeshStandardMaterial({ color: '#a8241c', roughness: 0.45 }));
  const alu = hazed(new MeshStandardMaterial({ color: '#b8bcc2', roughness: 0.4, metalness: 0.8 }));
  const pcb = hazed(new MeshStandardMaterial({ map: pcbTexture(), roughness: 0.5 }), 0.22);
  const capBlue = hazed(new MeshStandardMaterial({ color: '#2b4590', roughness: 0.35 }));
  const capBlack = hazed(new MeshStandardMaterial({ color: '#1c1a20', roughness: 0.35 }));
  const tape = hazed(new MeshStandardMaterial({ color: '#d0a83a', roughness: 0.6 }));

  // --- Tube funnel: a straight skirt behind the faceplate, then a cone to the neck.
  const neckR = 0.0145;
  const zf0 = -0.006, zf1 = -d.depth * 0.64, zn1 = -(d.depth - 0.02);
  const A = d.sw * 0.485, B = d.sh * 0.485;
  const funnelAt = (s: number) => {
    const t = Math.max(0, (s - 0.12) / 0.88);
    const k = (1 - t) ** 1.55;
    return { a: neckR + (A - neckR) * k, b: neckR + (B - neckR) * k, n: 2 + 9 * (1 - t) ** 2, z: zf0 + s * (zf1 - zf0) };
  };
  {
    const rings = 40, radial = 72;
    const pos: number[] = [], idx: number[] = [];
    for (let i = 0; i <= rings; i++) {
      const f = funnelAt(i / rings);
      for (let j = 0; j <= radial; j++) {
        const [x, y] = superPt(f.a, f.b, f.n, (j / radial) * Math.PI * 2);
        pos.push(d.sx + x, cy + y, f.z);
      }
    }
    for (let i = 0; i < rings; i++) for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j, b = a + 1, c = a + radial + 2, e = a + radial + 1;
      idx.push(a, e, c, a, c, b);
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    // Normals should face outwards (away from the tube axis).
    const n = geo.attributes.normal;
    const k = 20 * (radial + 1);
    if (n.getX(k) < 0) {
      geo.setIndex(idx.map((_, i) => idx[i - (i % 3) + [0, 2, 1][i % 3]]));
      geo.computeVertexNormals();
    }
    add(geo, aquadag);
  }

  // --- Degauss coil taped round the skirt.
  {
    const pts: Vector3[] = [];
    const f = funnelAt(0.08);
    for (let j = 0; j < 48; j++) {
      const [x, y] = superPt(f.a + 0.004, f.b + 0.004, f.n, (j / 48) * Math.PI * 2);
      pts.push(new Vector3(d.sx + x, cy + y, f.z));
    }
    add(new TubeGeometry(new CatmullRomCurve3(pts, true), 160, 0.0034, 8, true), blackPlastic);
    for (let k = 0; k < 6; k++) {
      const [x, y] = superPt(f.a + 0.004, f.b + 0.004, f.n, (k / 6) * Math.PI * 2 + 0.4);
      const t = add(new BoxGeometry(0.01, 0.01, 0.012), tape, d.sx + x, cy + y, f.z);
      t.lookAt(d.sx, cy, f.z);
    }
  }

  // --- Neck: clear glass with the electron gun inside and a glowing heater.
  const neckLen = zf1 - zn1;
  // Opaque, hazed steel-grey: frosted glass seen through frosted plastic.
  const glass = hazed(new MeshStandardMaterial({ color: '#7d8a96', roughness: 0.1, metalness: 0.6 }));
  add(new CylinderGeometry(neckR, neckR, neckLen, 32, 1, true).rotateX(Math.PI / 2), glass, d.sx, cy, (zf1 + zn1) / 2);
  for (const [z0, len, r] of [[0.012, 0.012, 0.0085], [0.03, 0.016, 0.0095], [0.052, 0.01, 0.009], [0.068, 0.012, 0.0075]] as const) {
    add(new CylinderGeometry(r, r, len, 20).rotateX(Math.PI / 2), steel, d.sx, cy, zf1 - z0 - len / 2);
  }
  const heater = new Mesh(new SphereGeometry(0.0035, 12, 8), new MeshBasicMaterial({ color: '#ff8a30', toneMapped: false }));
  heater.position.set(d.sx, cy, zn1 + 0.012);
  heater.scale.set(1, 1, 1.8);
  g.add(heater);
  // Socket and neck board at the end of the neck.
  add(new CylinderGeometry(neckR * 1.05, neckR * 1.1, 0.012, 24).rotateX(Math.PI / 2), blackPlastic, d.sx, cy, zn1 - 0.004);
  add(new BoxGeometry(0.055, 0.05, 0.0016), pcb, d.sx, cy - 0.006, zn1 - 0.0115);

  // --- Deflection yoke: copper windings in a black plastic frame over the neck/funnel joint.
  {
    const z0 = zf1 + 0.022, z1 = zf1 - 0.03, len = z0 - z1;
    add(new CylinderGeometry(0.023, 0.036, len, 40, 1, true).rotateX(Math.PI / 2), copper, d.sx, cy, (z0 + z1) / 2);
    const frame = add(new TorusGeometry(0.037, 0.0035, 8, 40), blackPlastic, d.sx, cy, z0);
    frame.scale.set(1, 1, 1.4);
    add(new TorusGeometry(0.024, 0.003, 8, 32), blackPlastic, d.sx, cy, z1);
    // Convergence rings behind the yoke.
    for (let k = 0; k < 3; k++) add(new TorusGeometry(neckR + 0.002, 0.0018, 6, 28), k % 2 ? alu : blackPlastic, d.sx, cy, z1 - 0.008 - k * 0.006);
  }

  // --- Chassis board on the floor of the case with its components.
  const by = 0.016, bz0 = -0.045, bz1 = -(d.depth - 0.04);
  const bw = Math.min(d.caseW * 0.62, 0.22);
  add(new BoxGeometry(bw, 0.0016, bz0 - bz1), pcb, 0, by, (bz0 + bz1) / 2);
  for (const [sx, sz] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) {
    add(new CylinderGeometry(0.003, 0.003, by - 0.002, 8), alu, sx * (bw / 2 - 0.008), by / 2 + 0.001, sz ? bz1 + 0.008 : bz0 - 0.008);
  }
  const top = by + 0.0008;
  // Flyback transformer with its focus/screen pots and the red anode lead up to the tube.
  const fx = bw / 2 - 0.035, fz = bz1 + 0.05;
  add(new BoxGeometry(0.034, 0.03, 0.036), blackPlastic, fx, top + 0.015, fz);
  add(new CylinderGeometry(0.0155, 0.017, 0.022, 24), blackPlastic, fx, top + 0.041, fz);
  for (const k of [0, 1]) add(new CylinderGeometry(0.0035, 0.0035, 0.004, 12).rotateZ(Math.PI / 2), hazed(new MeshStandardMaterial({ color: '#e8e2d0', roughness: 0.5 })), fx - 0.019, top + 0.012 + k * 0.01, fz + 0.006);
  {
    const f = funnelAt(0.42);
    const cap = new Vector3(d.sx + f.a * 0.45, cy + f.b * 0.93 + 0.002, f.z);
    const anode = add(new SphereGeometry(0.011, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), rubberRed, cap.x, cap.y, cap.z);
    anode.scale.set(1, 0.45, 1);
    const curve = new CatmullRomCurve3([
      new Vector3(cap.x, cap.y + 0.004, cap.z),
      new Vector3(cap.x + 0.02, cap.y + 0.02, cap.z - 0.02),
      new Vector3(fx + 0.01, cy + 0.02, fz + 0.02),
      new Vector3(fx + 0.012, top + 0.08, fz + 0.004),
      new Vector3(fx, top + 0.052, fz),
    ]);
    add(new TubeGeometry(curve, 48, 0.0028, 8, false), rubberRed);
  }
  // Heatsink with power transistors.
  {
    const hx = -bw / 2 + 0.04, hz = bz1 + 0.06;
    for (let k = 0; k < 7; k++) add(new BoxGeometry(0.0014, 0.028, 0.034), alu, hx - 0.012 + k * 0.004, top + 0.014, hz);
    for (const dz of [-0.008, 0.008]) add(new BoxGeometry(0.008, 0.012, 0.0035), blackPlastic, hx + 0.017, top + 0.008, hz + dz);
  }
  // Mains transformer.
  {
    const tx = -bw / 2 + 0.035, tz = bz0 - 0.045;
    add(new BoxGeometry(0.032, 0.026, 0.026), steel, tx, top + 0.013, tz);
    add(new BoxGeometry(0.02, 0.028, 0.03), tape, tx, top + 0.014, tz);
  }
  // Electrolytic caps and a few small parts.
  const r = rng(99);
  const caps: [number, number, number, number, Material][] = [
    [-0.02, bz0 - 0.03, 0.011, 0.03, capBlue], [0.006, bz0 - 0.03, 0.008, 0.022, capBlack], [0.05, bz0 - 0.07, 0.006, 0.016, capBlue],
    [-0.04, bz0 - 0.1, 0.005, 0.012, capBlack], [0.03, bz0 - 0.12, 0.005, 0.014, capBlue], [-0.01, bz1 + 0.03, 0.007, 0.018, capBlack],
  ];
  for (const [x, z, rad, h, m] of caps) {
    add(new CylinderGeometry(rad, rad, h, 20), m, x, top + h / 2, z);
    add(new CylinderGeometry(rad * 0.98, rad * 0.98, 0.0008, 20), alu, x, top + h + 0.0004, z);
  }
  for (let k = 0; k < 14; k++) {
    const ic = r() < 0.4;
    add(new BoxGeometry(ic ? 0.018 : 0.006, 0.003, ic ? 0.008 : 0.0022), ic ? capBlack : hazed(new MeshStandardMaterial({ color: ['#b89a6a', '#4a7ab0', '#c8b48a'][k % 3], roughness: 0.6 })), (r() - 0.5) * (bw - 0.03), top + 0.0015, bz0 - 0.02 - r() * (bz0 - bz1 - 0.05));
  }
  const led = new Mesh(new BoxGeometry(0.003, 0.0018, 0.002), new MeshBasicMaterial({ color: '#4dff7a', toneMapped: false }));
  led.position.set(bw / 2 - 0.015, top + 0.001, bz0 - 0.012);
  g.add(led);

  // --- Speakers behind the chin grilles.
  for (const side of [-1, 1]) {
    const x = side * d.sw * 0.38, y = d.chin * 0.45;
    add(new CylinderGeometry(0.017, 0.012, 0.01, 24, 1, true).rotateX(-Math.PI / 2), alu, x, y, -0.008);
    add(new CylinderGeometry(0.009, 0.009, 0.008, 20).rotateX(Math.PI / 2), blackPlastic, x, y, -0.017);
  }

  // --- Cable loom from the neck board down to the chassis.
  {
    const cols = ['#c82820', '#e8c040', '#1a1a1a', '#e8e8e0'];
    cols.forEach((c, k) => {
      const o = (k - 1.5) * 0.004;
      const curve = new CatmullRomCurve3([
        new Vector3(d.sx + o, cy - 0.03, zn1 - 0.008),
        new Vector3(d.sx + o + 0.01, cy - 0.06, zn1 + 0.004),
        new Vector3(d.sx - 0.03 + o, top + 0.04, zn1 + 0.02),
        new Vector3(-0.02 + o, top + 0.006, bz1 + 0.035),
      ]);
      add(new TubeGeometry(curve, 32, 0.0016, 6, false), hazed(new MeshStandardMaterial({ color: c, roughness: 0.5 })));
    });
  }

  mergeByMaterial(g);
  return g;
}
