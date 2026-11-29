import {
  CanvasTexture, CatmullRomCurve3, CircleGeometry, Color, CylinderGeometry, Group, LatheGeometry, Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial,
  MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, ShaderMaterial, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3,
  type BufferGeometry,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { glowBlend, noGlint } from '../render/glow';
import { lampRow, ledDigits, screws, toggleBank, type Greeble } from '../scene/crtGreebles';
import { paintTextures } from '../scene/crtRack';

/**
 * A field scope off some long-haul freighter: an olive steel box in a tubular roll frame, rubber corner
 * boots, a silk-screened panel with a round phosphor tube, fat knobs, toggles and a frequency readout,
 * a whip stub on top and a fist mic on a coiled lead. The trace is live: a carrier with a slow beat that
 * every so often breaks up into a burst, like something answering. Origin: bottom centre of the front panel.
 */

const W = 0.2;
const H = 0.148;
const D = 0.12;
const FOOT = 0.008;

const black = new MeshStandardMaterial({ color: '#141216', roughness: 0.55 });
const rubber = new MeshStandardMaterial({ color: '#131114', roughness: 0.9 });
const steel = new MeshPhysicalMaterial({ color: '#8d8a84', metalness: 0.9, roughness: 0.42 });
const bakelite = new MeshPhysicalMaterial({ color: '#1b181a', roughness: 0.36, clearcoat: 0.3, clearcoatRoughness: 0.4 });

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

function shadowed<T extends Mesh>(m: T): T {
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** The front panel's paint: warm grey enamel, white silk-screened legends and group boxes, scuffs, hand grime. */
function panelTexture(w: number, h: number): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = Math.round((1024 * h) / w);
  const x = c.getContext('2d')!;
  const k = c.width / w; // pixels per metre
  const X = (m: number) => c.width / 2 + m * k;
  const Y = (m: number) => c.height / 2 - m * k;
  x.fillStyle = '#85826f';
  x.fillRect(0, 0, c.width, c.height);
  const r = rng(91);
  for (let i = 0; i < 5000; i++) {
    x.fillStyle = r() < 0.5 ? `rgba(255,250,230,${r() * 0.05})` : `rgba(0,0,0,${r() * 0.07})`;
    x.fillRect(r() * c.width, r() * c.height, 1 + r() * 2, 1 + r() * 2);
  }
  // Hand grime round the controls, soot toward the edges.
  for (const [gx, gy, gr, a] of [[0.045, 0.0, 0.05, 0.34], [-0.045, 0.01, 0.06, 0.3], [0.04, -0.045, 0.04, 0.3]] as const) {
    const g = x.createRadialGradient(X(gx), Y(gy), 0, X(gx), Y(gy), gr * k);
    g.addColorStop(0, `rgba(18,14,10,${a})`);
    g.addColorStop(1, 'rgba(18,14,10,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, c.width, c.height);
  }
  const edge = x.createRadialGradient(c.width / 2, c.height / 2, c.height * 0.4, c.width / 2, c.height / 2, c.width * 0.62);
  edge.addColorStop(0, 'rgba(0,0,0,0)');
  edge.addColorStop(1, 'rgba(0,0,0,0.5)');
  x.fillStyle = edge;
  x.fillRect(0, 0, c.width, c.height);
  const ink = 'rgba(232,224,200,0.86)';
  x.strokeStyle = ink;
  x.fillStyle = ink;
  x.lineWidth = 2.4;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  const label = (s: string, mx: number, my: number, px = 19, font = 'bold') => {
    x.font = `${font} ${px}px "Arial Narrow", Arial, sans-serif`;
    x.fillText(s, X(mx), Y(my));
  };
  // Dial scales: tick arcs round the two big knobs and the three small ones.
  const dial = (mx: number, my: number, rad: number, n: number, name: string, nums = false) => {
    for (let i = 0; i <= n; i++) {
      const a = Math.PI * (1.25 - (1.5 * i) / n);
      const r0 = rad * k;
      const r1 = r0 + (i % 2 ? 6 : 11);
      x.beginPath();
      x.moveTo(X(mx) + Math.cos(a) * r0, Y(my) - Math.sin(a) * r0);
      x.lineTo(X(mx) + Math.cos(a) * r1, Y(my) - Math.sin(a) * r1);
      x.stroke();
      if (nums && i % 2 === 0) {
        x.font = 'bold 15px "Arial Narrow", Arial, sans-serif';
        x.fillText(String(i), X(mx) + Math.cos(a) * (r1 + 11), Y(my) - Math.sin(a) * (r1 + 11));
      }
    }
    label(name, mx, my - rad - 0.0052, 17);
  };
  dial(0.032, 0.018, 0.0155, 10, 'GAIN', true);
  dial(0.074, 0.018, 0.0155, 10, 'SWEEP', true);
  for (const [i, name] of ['FOCUS', 'Y-POS', 'TRIG'].entries()) dial(0.024 + i * 0.026, -0.022, 0.0075, 8, name);
  // Maker's line, group boxes, a red warning block.
  label('VOX-7', 0.022, 0.056, 34, 'italic bold');
  label('FIELD OSCILLOSCOPE', 0.056, 0.0585, 15);
  label('DECK 9  ·  SER. 0417', 0.056, 0.053, 13, '');
  x.strokeStyle = 'rgba(232,224,200,0.4)';
  x.strokeRect(X(0.008), Y(0.047), 0.088 * k, 0.056 * k);
  x.strokeRect(X(0.008), Y(-0.0105), 0.088 * k, 0.0245 * k);
  x.fillStyle = 'rgba(176,44,24,0.9)';
  x.fillRect(X(-0.086), Y(-0.0535), 0.076 * k, 0.009 * k);
  x.fillStyle = '#efe6cf';
  label('HIGH VOLTAGE  2.4 kV', -0.048, -0.0582, 17);
  // Paint worn through to metal at the edges and where the hands go.
  for (let i = 0; i < 130; i++) {
    const side = r() < 0.5;
    const px = side ? (r() < 0.5 ? r() * 14 : c.width - r() * 14) : r() * c.width;
    const py = side ? r() * c.height : r() < 0.5 ? r() * 12 : c.height - r() * 12;
    x.fillStyle = r() < 0.6 ? 'rgba(150,146,138,0.75)' : 'rgba(20,16,12,0.6)';
    x.beginPath();
    x.ellipse(px, py, 1 + r() * 5, 1 + r() * 3, r() * 3, 0, Math.PI * 2);
    x.fill();
  }
  x.strokeStyle = 'rgba(170,166,156,0.35)';
  for (let i = 0; i < 16; i++) {
    const sx = r() * c.width, sy = r() * c.height, a = r() * 6;
    x.lineWidth = 0.8 + r();
    x.beginPath();
    x.moveTo(sx, sy);
    x.lineTo(sx + Math.cos(a) * (14 + r() * 50), sy + Math.sin(a) * (14 + r() * 50));
    x.stroke();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Phosphor tube: graticule, a glowing trace with afterglow, a slow beat and the odd burst of signal. */
function scopeMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColor: { value: new Color('#4dffc8') } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uColor; varying vec2 vUv;
      float wave(float x) {
        float burst = smoothstep(0.82, 0.97, sin(uTime * 0.31) * sin(uTime * 0.13 + 1.7));
        float carrier = sin(x * 9.0 + uTime * 2.1) * (0.3 + 0.12 * sin(x * 1.7 - uTime * 0.6));
        float answer = sin(x * 26.0 + uTime * 11.0) * sin(x * 11.0 - uTime * 5.0);
        return carrier + burst * answer * 0.45 * exp(-x * x * 1.4);
      }
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;
        vec2 q = p * 1.12;
        // Graticule: eight divisions, brighter axes with ticks.
        vec2 g = abs(fract(q * 4.0 + 0.5) - 0.5) / fwidth(q * 4.0);
        float grid = 1.0 - min(min(g.x, g.y), 1.0);
        vec2 ax = abs(q) / fwidth(q);
        float axes = 1.0 - min(min(ax.x, ax.y) * 0.7, 1.0);
        // Distance to the trace, corrected for slope so steep edges stay as thin as flat ones.
        float y = wave(q.x * 1.6);
        float dy = (wave(q.x * 1.6 + 0.016) - wave(q.x * 1.6 - 0.016)) / 0.02;
        float d = abs(q.y - y * 0.9) / sqrt(1.0 + dy * dy * 0.81);
        // Away from the line the slope correction would comb the glow into stripes: blend it out.
        d = mix(d, abs(q.y - y * 0.9) * 0.55, smoothstep(0.02, 0.16, d));
        // The beam sweeps left to right: fresh phosphor right behind it, fading ahead.
        float head = fract(uTime * 0.42) * 2.4 - 1.2;
        float age = fract((head - q.x) / 2.4);
        float glow = 0.22 + 0.78 * exp(-age * 2.6);
        float aa = fwidth(d);
        float core = 1.0 - smoothstep(0.012, 0.03 + aa, d);
        float halo = exp(-d * 16.0) * 0.42 + exp(-abs(q.y) * 3.2) * 0.09;
        float spot = exp(-dot(p * 1.12 - vec2(head, y * 0.9), p * 1.12 - vec2(head, y * 0.9)) * 160.0);
        vec3 c = uColor * (0.02 + 0.05 * grid + 0.05 * axes);
        c += uColor * (core * 2.6 + halo) * glow + (uColor + 0.3) * spot * 1.6;
        c *= 1.0 - 0.75 * smoothstep(0.7, 1.0, r);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }
    `,
    toneMapped: false,
  });
}

/** Soft radial falloff for the tube's glow on the panel. */
function spillTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(64, 64, 18, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.36)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  return new CanvasTexture(c);
}

/** Fluted knob with a skirt and a painted pointer. */
function knob(r: number, h: number, turn: number): Group {
  const g = new Group();
  const parts: BufferGeometry[] = [];
  const skirt = new CylinderGeometry(r * 1.12, r * 1.22, h * 0.28, 28).rotateX(Math.PI / 2).translate(0, 0, h * 0.14);
  parts.push(skirt);
  const body = new CylinderGeometry(r * 0.86, r * 0.94, h * 0.75, 56).rotateX(Math.PI / 2).translate(0, 0, h * 0.62);
  const p = body.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getY(i), p.getX(i));
    const k = 1 + 0.045 * Math.sign(Math.sin(a * 14)) * (Math.hypot(p.getX(i), p.getY(i)) > r * 0.5 ? 1 : 0);
    p.setX(i, p.getX(i) * k);
    p.setY(i, p.getY(i) * k);
  }
  body.computeVertexNormals();
  parts.push(body);
  g.add(shadowed(new Mesh(mergeGeometries(parts)!, bakelite)));
  const cap = new Mesh(new CircleGeometry(r * 0.62, 24), steel);
  cap.position.z = h + 0.0002;
  const pointer = new Mesh(new PlaneGeometry(r * 0.14, r * 0.8), new MeshStandardMaterial({ color: '#efe6cf', roughness: 0.6 }));
  pointer.position.set(0, r * 0.5, h + 0.0005);
  g.add(cap, pointer);
  g.rotation.z = turn;
  return g;
}

function tubeAlong(pts: Vector3[], r: number, segs = 60): BufferGeometry {
  return new TubeGeometry(new CatmullRomCurve3(pts, false, 'catmullrom', 0.15), segs, r, 10, false);
}

export function fieldScope(): { group: Group; update(t: number): void } {
  const g = new Group();
  g.name = 'field_scope';
  const box = new Group();
  box.position.y = FOOT;
  g.add(box);
  const updates: ((t: number) => void)[] = [];

  // --- Case: olive enamel over steel, chipped like the rack.
  const paint = paintTextures(57);
  const enamel = new MeshPhysicalMaterial({ map: paint.map, roughnessMap: paint.rough, color: '#eef0c0', roughness: 1, metalness: 0.4, clearcoat: 0.12, clearcoatRoughness: 0.6 });
  const shell = shadowed(new Mesh(new RoundedBoxGeometry(W, H, D, 4, 0.009), enamel));
  shell.position.set(0, H / 2, -D / 2);
  box.add(shell);
  // Cooling louvres pressed into the lid, side ribs.
  const dark: BufferGeometry[] = [];
  for (let i = 0; i < 7; i++) dark.push(new RoundedBoxGeometry(0.07, 0.0016, 0.004, 1, 0.0007).translate(-0.035, H + 0.0003, -0.028 - i * 0.0095));
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) dark.push(new RoundedBoxGeometry(0.0014, 0.07, 0.005, 1, 0.0006).translate(s * (W / 2 + 0.0002), H / 2, -0.035 - i * 0.016));
  box.add(new Mesh(mergeGeometries(dark.map((d) => d))!, black));
  // Rubber boots on the front corners, feet underneath.
  const boots: BufferGeometry[] = [];
  for (const sx of [-1, 1]) for (const sy of [0, 1]) boots.push(new RoundedBoxGeometry(0.022, 0.022, 0.026, 3, 0.006).translate(sx * (W / 2 - 0.007), sy ? H - 0.007 : 0.007, -0.007));
  for (const sx of [-1, 1]) for (const z of [-0.018, -D + 0.018]) boots.push(new CylinderGeometry(0.008, 0.009, FOOT + 0.002, 16).toNonIndexed().translate(sx * (W / 2 - 0.02), -FOOT / 2 + 0.001, z));
  box.add(shadowed(new Mesh(mergeGeometries(boots.map((b) => (b.index ? b.toNonIndexed() : b)))!, rubber)));

  // --- Front panel.
  const pw = W - 0.012;
  const ph = H - 0.014;
  const panel = shadowed(new Mesh(new RoundedBoxGeometry(pw, ph, 0.003, 2, 0.0014), black));
  panel.position.set(0, H / 2, 0.001);
  box.add(panel);
  const face = new Group();
  face.position.set(0, H / 2, 0.0027);
  box.add(face);
  const print = new Mesh(new PlaneGeometry(pw - 0.001, ph - 0.001), new MeshStandardMaterial({ map: panelTexture(pw, ph), roughness: 0.62, metalness: 0.25 }));
  print.receiveShadow = true;
  face.add(print);
  const corners = [-1, 1].flatMap((sx) => [-1, 1].map((sy) => new Matrix4().makeTranslation(sx * (pw / 2 - 0.014), sy * (ph / 2 - 0.005), 0)));
  face.add(screws(corners, 0.0026));

  // --- Round tube: stepped bezel ring with its own screws, phosphor, domed glass, a fold-down hood rim.
  const sx = -0.05;
  const sy = 0.0125;
  const R = 0.037;
  const ring = [[R + 0.0115, 0], [R + 0.0115, 0.004], [R + 0.0095, 0.008], [R + 0.004, 0.0095], [R + 0.0005, 0.0075], [R - 0.001, 0.001]].map(([a, b]) => new Vector2(a, b));
  const bezel = shadowed(new Mesh(new LatheGeometry(ring, 56).rotateX(Math.PI / 2), bakelite));
  bezel.position.set(sx, sy, 0);
  face.add(bezel);
  const phosphor = new Mesh(new CircleGeometry(R, 48), scopeMaterial());
  phosphor.position.set(sx, sy, 0.0014);
  face.add(phosphor);
  updates.push((t) => ((phosphor.material as ShaderMaterial).uniforms.uTime.value = t));
  // The tube's spill on its own panel and knobs (a painted glow: no extra light in every shader).
  const spill = new Mesh(new PlaneGeometry(R * 5, R * 3.6), glowBlend(new MeshBasicMaterial({ map: spillTexture(), color: new Color('#35e0b0').multiplyScalar(0.16), toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 })));
  spill.position.set(sx + R * 0.45, sy, 0.0004);
  spill.renderOrder = 1;
  face.add(spill);
  const glass = new Mesh(
    new SphereGeometry(R * 2.4, 32, 12, 0, Math.PI * 2, 0, Math.asin(1 / 2.4)).translate(0, -R * 2.4 * Math.cos(Math.asin(1 / 2.4)), 0).rotateX(Math.PI / 2),
    noGlint(new MeshPhysicalMaterial({ color: '#04120e', roughness: 0.06, transparent: true, opacity: 0.1, depthWrite: false, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.5 })),
  );
  glass.position.set(sx, sy, 0.0018);
  glass.renderOrder = 2;
  face.add(glass);
  const ringScrews: Matrix4[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    ringScrews.push(new Matrix4().makeTranslation(sx + Math.cos(a) * (R + 0.0078), sy + Math.sin(a) * (R + 0.0078), 0.0082));
  }
  face.add(screws(ringScrews, 0.0015));

  // --- Controls.
  for (const [kx, ky, kr, kh, turn] of [[0.032, 0.018, 0.0118, 0.013, 0.7], [0.074, 0.018, 0.0118, 0.013, -0.9], [0.024, -0.022, 0.0056, 0.009, 0.4], [0.05, -0.022, 0.0056, 0.009, -1.3], [0.076, -0.022, 0.0056, 0.009, 1.1]] as const) {
    const kn = knob(kr, kh, turn);
    kn.position.set(kx, ky, 0);
    face.add(kn);
  }
  const mount = (gb: Greeble, x: number, y: number) => {
    gb.group.position.set(x, y, 0.0012);
    face.add(gb.group);
    updates.push(gb.update);
  };
  mount(ledDigits('4176', 0.0095, 'amber'), -0.073, -0.0425);
  mount(lampRow(['LNK', 'RX', 'TX', 'HV'], 5, 0.0095), -0.027, -0.0425);
  mount(toggleBank(['PWR', 'DC', 'HOLD'], 3, 0.0125), 0.034, -0.0542);

  // --- Roll frame: two steel hoops standing proud of the panel, cross-tied at the top: a handle and a bumper.
  const hoops: BufferGeometry[] = [];
  const fx = W / 2 + 0.009;
  for (const s of [-1, 1]) {
    hoops.push(tubeAlong([
      new Vector3(s * fx, 0.004, -D * 0.78), new Vector3(s * fx, 0.004, 0.012), new Vector3(s * fx, 0.012, 0.022), new Vector3(s * fx, H - 0.004, 0.022),
      new Vector3(s * fx, H + 0.012, 0.014), new Vector3(s * fx, H + 0.016, -D * 0.5), new Vector3(s * fx, H + 0.008, -D * 0.86), new Vector3(s * fx, H * 0.5, -D * 0.92),
    ], 0.0042, 80));
    for (const [y, z] of [[0.03, -D * 0.3], [H * 0.8, -D * 0.3]]) hoops.push(new CylinderGeometry(0.0034, 0.0034, 0.014, 10).rotateZ(Math.PI / 2).translate(s * (W / 2 + 0.004), y, z));
  }
  hoops.push(new CylinderGeometry(0.0042, 0.0042, fx * 2, 12).rotateZ(Math.PI / 2).translate(0, H + 0.0165, -D * 0.5));
  box.add(shadowed(new Mesh(mergeGeometries(hoops)!, steel)));
  // Taped grip round the cross bar, black friction tape with a frayed end.
  const grip: BufferGeometry[] = [];
  for (let i = 0; i < 12; i++) grip.push(new CylinderGeometry(0.0056 + (i % 2) * 0.0003, 0.0058, 0.0078, 14).rotateZ(Math.PI / 2 + 0.05).translate(-0.041 + i * 0.0074, H + 0.0165, -D * 0.5));
  box.add(shadowed(new Mesh(mergeGeometries(grip)!, rubber)));

  // --- Stub antenna on the lid.
  const ant = new Group();
  ant.position.set(W / 2 - 0.028, H, -D * 0.72);
  ant.rotation.z = -0.16;
  ant.add(shadowed(new Mesh(new CylinderGeometry(0.0065, 0.008, 0.012, 18).translate(0, 0.006, 0), steel)));
  ant.add(shadowed(new Mesh(new CylinderGeometry(0.0026, 0.0052, 0.115, 14).translate(0, 0.068, 0), rubber)));
  ant.add(new Mesh(new SphereGeometry(0.0034, 12, 10).translate(0, 0.126, 0), steel));
  box.add(ant);

  // --- Fist mic lying in front, on a coiled lead out of the panel's lower edge.
  const mic = new Group();
  mic.position.set(-0.045, 0.012, 0.105);
  mic.rotation.set(0, -0.6, 0);
  mic.add(shadowed(new Mesh(new RoundedBoxGeometry(0.042, 0.022, 0.062, 4, 0.0075), bakelite)));
  const grille: BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) grille.push(new RoundedBoxGeometry(0.026, 0.0012, 0.0026, 1, 0.0005).translate(0, 0.0112, -0.022 + i * 0.0052));
  mic.add(new Mesh(mergeGeometries(grille)!, new MeshStandardMaterial({ color: '#050506', roughness: 0.9 })));
  const ptt = new Mesh(new RoundedBoxGeometry(0.006, 0.011, 0.026, 2, 0.0025), new MeshStandardMaterial({ color: '#8c2416', roughness: 0.5 }));
  ptt.position.set(-0.0225, 0.001, 0.002);
  mic.add(ptt);
  mic.add(new Mesh(new TorusGeometry(0.006, 0.0014, 6, 18).rotateX(Math.PI / 2).translate(0, 0.0115, 0.02), steel));
  g.add(mic);
  const from = new Vector3(0.006, FOOT + 0.013, 0.006);
  const to = new Vector3(-0.0275, 0.012, 0.08);
  const path = new CatmullRomCurve3([from, new Vector3(0.018, 0.013, 0.026), new Vector3(0.036, 0.0075, 0.048), new Vector3(0.016, 0.0075, 0.07), new Vector3(-0.01, 0.009, 0.072), to]);
  const coil: Vector3[] = [];
  const turns = 17;
  const tan = new Vector3();
  const side = new Vector3();
  const up = new Vector3();
  for (let i = 0; i <= turns * 10; i++) {
    const u = i / (turns * 10);
    const pnt = path.getPointAt(u);
    path.getTangentAt(u, tan);
    side.crossVectors(tan, new Vector3(0, 1, 0)).normalize();
    up.crossVectors(side, tan).normalize();
    const rr = 0.0048 * Math.min(1, Math.min(u, 1 - u) * 9);
    const a = (i / 10) * Math.PI * 2;
    coil.push(pnt.addScaledVector(side, Math.cos(a) * rr).addScaledVector(up, Math.sin(a) * rr));
  }
  g.add(shadowed(new Mesh(new TubeGeometry(new CatmullRomCurve3(coil), turns * 22, 0.00125, 5, false), rubber)));

  return {
    group: g,
    update(t) {
      for (const u of updates) u(t);
    },
  };
}
