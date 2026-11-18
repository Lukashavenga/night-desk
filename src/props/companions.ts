import {
  BufferGeometry, CanvasTexture, CapsuleGeometry, CatmullRomCurve3, Color, ConeGeometry, Group, Mesh, MeshPhysicalMaterial,
  LinearFilter, MeshStandardMaterial, PlaneGeometry, RepeatWrapping, SRGBColorSpace, SphereGeometry, TubeGeometry, Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// ---------------------------------------------------------------------------
// Sleeping cat: old-school shell fur (stacked alpha-tested copies pushed along the normals).

function furNoise(size = 256): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const r = rng(11);
  for (let i = 0; i < size * size; i++) {
    const v = Math.floor(r() * 255);
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(3, 3);
  // Crisp strands: mipmaps would average the noise to grey and every shell would pass or fail at once.
  t.minFilter = t.magFilter = LinearFilter;
  t.generateMipmaps = false;
  return t;
}

/** Soft cream-and-ginger patches so the white fur reads as fur, not plaster. */
function coatTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f3ede4';
  ctx.fillRect(0, 0, 256, 256);
  const r = rng(4);
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = `rgba(${200 + r() * 40},${180 + r() * 40},${160 + r() * 30},${0.08 + r() * 0.1})`;
    ctx.fillRect(r() * 256, r() * 256, 1 + r() * 2, 4 + r() * 8);
  }
  // A ginger saddle and tail tip.
  const grad = ctx.createRadialGradient(150, 90, 4, 150, 90, 70);
  grad.addColorStop(0, 'rgba(206,132,72,0.9)');
  grad.addColorStop(1, 'rgba(214,150,92,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

function shellFur(geo: BufferGeometry, coat: CanvasTexture, noise: CanvasTexture, shells: number, length: number): Group {
  const g = new Group();
  const pos = geo.attributes.position;
  const nrm = geo.attributes.normal;
  for (let i = 1; i <= shells; i++) {
    const k = i / shells;
    const sg = geo.clone();
    const p = sg.attributes.position;
    for (let j = 0; j < p.count; j++) {
      // Fur droops slightly downward toward the tips.
      p.setXYZ(j, pos.getX(j) + nrm.getX(j) * length * k, pos.getY(j) + nrm.getY(j) * length * k - length * k * k * 0.35, pos.getZ(j) + nrm.getZ(j) * length * k);
    }
    const shade = 0.72 + 0.28 * k; // darker at the roots: cheap self-shadowing
    const mat = new MeshStandardMaterial({
      map: coat, color: new Color(shade, shade, shade), alphaMap: noise, alphaTest: 0.25 + 0.7 * k,
      roughness: 0.95, transparent: false,
    });
    const m = new Mesh(sg, mat);
    m.castShadow = i === 1;
    g.add(m);
  }
  return g;
}

export function sleepingCat(): { group: Group; update(t: number): void } {
  const g = new Group();
  g.name = 'sleeping_cat';
  const coat = coatTexture();
  const noise = furNoise();
  const skin = new MeshPhysicalMaterial({ map: coat, roughness: 0.9, sheen: 1, sheenColor: '#fff4e8', sheenRoughness: 0.6 });

  // Curled loaf: a flattened, slightly kidney-shaped ellipsoid.
  const bodyGeo = new SphereGeometry(1, 40, 24);
  const bp = bodyGeo.attributes.position;
  for (let i = 0; i < bp.count; i++) {
    const x = bp.getX(i);
    let y = bp.getY(i);
    const z = bp.getZ(i);
    y = y < 0 ? y * 0.35 : y; // flat belly on the desk
    const bend = -0.18 * x * x; // kidney curl: ends pull toward the viewer
    bp.setXYZ(i, x * 0.12, y * 0.062 + 0.022, z * 0.085 + bend * 0.09);
  }
  bodyGeo.computeVertexNormals();
  const body = new Group();
  const core = new Mesh(bodyGeo, skin);
  core.castShadow = true;
  core.receiveShadow = true;
  body.add(core, shellFur(bodyGeo, coat, noise, 12, 0.008));
  g.add(body);

  // Head tucked against the front-left of the body, resting on the paws.
  const head = new Group();
  const headGeo = new SphereGeometry(0.043, 32, 20);
  const hp = headGeo.attributes.position;
  for (let i = 0; i < hp.count; i++) hp.setXYZ(i, hp.getX(i) * 1.12, hp.getY(i) * 0.88, hp.getZ(i));
  headGeo.computeVertexNormals();
  head.add(new Mesh(headGeo, skin), shellFur(headGeo, coat, noise, 8, 0.004));
  const ear = new ConeGeometry(0.017, 0.03, 12);
  const earInner = new MeshStandardMaterial({ color: '#e7a9a0', roughness: 0.8 });
  for (const s of [-1, 1]) {
    const e = new Mesh(ear, skin);
    e.position.set(s * 0.026, 0.034, -0.004);
    e.rotation.set(-0.25, 0, -s * 0.38);
    const ei = new Mesh(new ConeGeometry(0.011, 0.02, 10), earInner);
    ei.position.set(0, -0.002, 0.005);
    e.add(ei);
    head.add(e);
  }
  // Closed eyes: short dark arcs. Pink nose.
  const lid = new MeshStandardMaterial({ color: '#3a2a26', roughness: 0.7 });
  for (const s of [-1, 1]) {
    const curve = new CatmullRomCurve3([new Vector3(-0.009, 0.002, 0), new Vector3(0, -0.002, 0.002), new Vector3(0.009, 0.002, 0)]);
    const eye = new Mesh(new TubeGeometry(curve, 8, 0.0011, 5, false), lid);
    eye.position.set(s * 0.017, 0.006, 0.04);
    eye.rotation.z = s * 0.15;
    head.add(eye);
  }
  const nose = new Mesh(new SphereGeometry(0.0045, 10, 8), new MeshStandardMaterial({ color: '#d98a86', roughness: 0.5 }));
  nose.position.set(0, -0.006, 0.046);
  nose.scale.set(1.3, 0.8, 0.8);
  head.add(nose);
  head.position.set(-0.075, 0.052, 0.07);
  head.rotation.set(0.3, -0.05, 0.16);
  g.add(head);

  // Front paws peeking out under the chin.
  for (const s of [0, 1]) {
    const paw = new Mesh(new CapsuleGeometry(0.014, 0.03, 4, 10).rotateZ(Math.PI / 2), skin);
    paw.position.set(-0.03 + s * 0.03, 0.012, 0.085 - s * 0.006);
    paw.rotation.y = 0.4;
    g.add(paw);
  }

  // Tail wrapping around the front.
  const tailCurve = new CatmullRomCurve3([
    new Vector3(0.115, 0.02, -0.03), new Vector3(0.12, 0.016, 0.04), new Vector3(0.07, 0.014, 0.095), new Vector3(0.0, 0.013, 0.11), new Vector3(-0.04, 0.016, 0.105),
  ]);
  const tailGeo = new TubeGeometry(tailCurve, 30, 0.017, 12, false);
  const tp = tailGeo.attributes.position;
  const tc = new Vector3();
  for (let i = 0; i <= 30; i++) {
    tailCurve.getPointAt(i / 30, tc);
    const k = 1 - (i / 30) * 0.45;
    for (let j = 0; j <= 12; j++) {
      const idx = i * 13 + j;
      tp.setXYZ(idx, tc.x + (tp.getX(idx) - tc.x) * k, tc.y + (tp.getY(idx) - tc.y) * k, tc.z + (tp.getZ(idx) - tc.z) * k);
    }
  }
  tailGeo.computeVertexNormals();
  g.add(new Mesh(tailGeo, skin), shellFur(tailGeo, coat, noise, 8, 0.006));

  return {
    group: g,
    update(t) {
      const breath = Math.sin(t * 1.5);
      body.scale.set(1 + breath * 0.008, 1 + breath * 0.025, 1 + breath * 0.012);
      head.position.y = 0.05 + breath * 0.0012;
      // An ear twitches every so often.
      const tw = Math.max(0, Math.sin(t * 0.37) - 0.985) * 40;
      head.children[2].rotation.x = -0.25 - tw * 0.3;
    },
  };
}

// ---------------------------------------------------------------------------
// Worn, button-tufted leather back for the foreground armchair.

function crackleTexture(): { map: CanvasTexture; rough: CanvasTexture } {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#2c1712';
  ctx.fillRect(0, 0, S, S);
  const r = rng(21);
  // Mottled hide.
  for (let i = 0; i < 2600; i++) {
    const v = r();
    ctx.fillStyle = v > 0.5 ? `rgba(110,64,40,${0.05 + r() * 0.08})` : `rgba(20,10,6,${0.05 + r() * 0.1})`;
    ctx.beginPath();
    ctx.arc(r() * S, r() * S, 2 + r() * 14, 0, Math.PI * 2);
    ctx.fill();
  }
  // Crackle: random-walk hairlines, lighter where the finish has worn through.
  for (let i = 0; i < 260; i++) {
    let x = r() * S;
    let y = r() * S;
    let a = r() * Math.PI * 2;
    ctx.strokeStyle = `rgba(160,110,80,${0.15 + r() * 0.25})`;
    ctx.lineWidth = 0.6 + r() * 0.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 6 + r() * 10; k++) {
      a += (r() - 0.5) * 1.4;
      x += Math.cos(a) * 6;
      y += Math.sin(a) * 6;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  const map = new CanvasTexture(c);
  map.colorSpace = SRGBColorSpace;
  // Roughness: polished on the highs, dry and rough in the cracks.
  const rc = document.createElement('canvas');
  rc.width = rc.height = S;
  const rctx = rc.getContext('2d')!;
  rctx.drawImage(c, 0, 0);
  const d = rctx.getImageData(0, 0, S, S);
  for (let i = 0; i < d.data.length; i += 4) {
    const lum = (d.data[i] + d.data[i + 1] + d.data[i + 2]) / 3;
    const v = Math.min(255, 90 + Math.max(0, lum - 60) * 2.2);
    d.data[i] = d.data[i + 1] = d.data[i + 2] = v;
  }
  rctx.putImageData(d, 0, 0);
  const rough = new CanvasTexture(rc);
  return { map, rough };
}

export function tuftedLeatherBack(w: number, h: number, d: number): { group: Group; leather: MeshPhysicalMaterial } {
  const g = new Group();
  const { map, rough } = crackleTexture();
  const leather = new MeshPhysicalMaterial({
    map, roughnessMap: rough, roughness: 1, clearcoat: 0.55, clearcoatRoughness: 0.3, sheen: 0.35, sheenColor: '#a06a48',
  });
  // Shell: the rounded frame of the back.
  const shell = new Mesh(new RoundedBoxGeometry(w, h, d * 0.7, 6, 0.04), leather);
  shell.position.set(0, h / 2, -d * 0.15);
  shell.castShadow = true;
  g.add(shell);
  // Cushion: a dense plane puffed between diamond-pattern buttons.
  const cw = w - 0.06;
  const ch = h - 0.07;
  const geo = new PlaneGeometry(cw, ch, 64, 72);
  const p = geo.attributes.position;
  const sx = cw / 4;
  const sy = ch / 5;
  const buttons: [number, number][] = [];
  for (let iy = 1; iy < 5; iy++) {
    for (let ix = 0; ix <= 4; ix++) {
      const bx = -cw / 2 + ix * sx + (iy % 2 ? sx / 2 : 0);
      if (bx > -cw / 2 + 0.01 && bx < cw / 2 - 0.01) buttons.push([bx, -ch / 2 + iy * sy]);
    }
  }
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    // Distance to the nearest button in a diamond metric gives the pinch-and-puff pattern.
    let md = 1;
    for (const [bx, by] of buttons) md = Math.min(md, Math.abs(x - bx) / sx + Math.abs(y - by) / sy);
    const puff = Math.sin(Math.min(1, md * 1.6) * Math.PI * 0.5);
    const edge = Math.min(1, (cw / 2 - Math.abs(x)) / 0.03, (ch / 2 - Math.abs(y)) / 0.03);
    p.setZ(i, (0.012 + puff * 0.022) * Math.max(0, edge) - (x / (w / 2)) ** 2 * 0.05);
  }
  geo.computeVertexNormals();
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1.4, uv.getY(i) * 1.6);
  map.wrapS = map.wrapT = rough.wrapS = rough.wrapT = RepeatWrapping;
  const cushion = new Mesh(geo, leather);
  cushion.position.set(0, h / 2 + 0.005, d * 0.2);
  cushion.castShadow = true;
  cushion.receiveShadow = true;
  g.add(cushion);
  const brass = new MeshPhysicalMaterial({ color: '#3a2216', roughness: 0.4, clearcoat: 0.8 });
  for (const [bx, by] of buttons) {
    const b = new Mesh(new SphereGeometry(0.007, 10, 8), brass);
    b.scale.z = 0.5;
    b.position.set(bx, h / 2 + 0.005 + by, d * 0.2 + 0.012 - (bx / (w / 2)) ** 2 * 0.05);
    g.add(b);
  }
  // Nailhead trim along the top edge of the frame.
  const nail = new MeshPhysicalMaterial({ color: '#b98a3e', metalness: 1, roughness: 0.35 });
  for (let i = 0; i <= 22; i++) {
    const x = -w / 2 + 0.03 + (i / 22) * (w - 0.06);
    const n = new Mesh(new SphereGeometry(0.0045, 8, 6), nail);
    n.position.set(x, h - 0.012, d * 0.2 + 0.004 - (x / (w / 2)) ** 2 * 0.05);
    g.add(n);
  }
  return { group: g, leather };
}
