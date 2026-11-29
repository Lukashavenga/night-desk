import {
  BoxGeometry,
  CanvasTexture,
  CustomBlending,
  CylinderGeometry,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  SRGBColorSpace,
  type Material,
  type Texture,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { localOr } from '../localAssets';

/**
 * CD-era PC game cases with original homage covers:
 *  - jewelCase(): 142 × 125 × 10.4 mm clear jewel case. Printed booklet behind the clear lid, a
 *    black disc tray, the back inlay with its folded spine tabs, hinge pins and the bluish
 *    edge-on plastic.
 *  - keepCase(): 190 × 135 × 14 mm black DVD-style keep case, the wrap insert under a clear sleeve.
 *
 * Covers are picked up by file name from assets/games/: drop a replacement in with the same base
 * name (neon-vice, imp-lord, crowns-legions, grim-marigold) as .webp/.png/.jpeg/.jpg and it is used
 * automatically (in that order of preference if several exist). A missing file falls back to a
 * plain printed title card. Covers are 3:4 portraits; the jewel case shows the top square.
 *
 * Origin of every case is at the bottom centre, standing upright with the front facing +z and the
 * spine on -x (the hinge side of a jewel case).
 */
const COVER_FILES = import.meta.glob<string>('../../assets/games/*.{webp,png,jpeg,jpg}', { eager: true, query: '?url', import: 'default' });
const EXT_RANK = ['webp', 'png', 'jpeg', 'jpg'];

function coverUrl(name: string): string | undefined {
  const hits = Object.entries(COVER_FILES)
    .map(([path, url]) => ({ m: /\/([^/]+)\.(\w+)$/.exec(path), url }))
    .filter((h) => h.m && h.m[1].toLowerCase() === name)
    .sort((a, b) => EXT_RANK.indexOf(a.m![2].toLowerCase()) - EXT_RANK.indexOf(b.m![2].toLowerCase()));
  return localOr(name, hits[0]?.url);
}

export interface GameSpec {
  /** Cover image URL (undefined: a plain printed title card). */
  url?: string;
  title: string;
  spine: string;
  ink: string;
  font: string;
  /** A burned CD-R: plain paper insert with a felt-tip title instead of printed art. */
  handwritten?: boolean;
}

export const GAMES: Record<'neonVice' | 'impLord' | 'crowns' | 'marigold', GameSpec> = {
  neonVice: { url: coverUrl('neon-vice'), title: "NEON VICE '86", spine: '#2a1840', ink: '#ff8ad8', font: 'italic 900 64px Impact, "Arial Black", sans-serif' },
  impLord: { url: coverUrl('imp-lord'), title: 'IMP LORD', spine: '#1c120c', ink: '#e8a040', font: '900 70px Georgia, "Times New Roman", serif' },
  crowns: { url: coverUrl('crowns-legions'), title: 'CROWNS & LEGIONS', spine: '#5a1414', ink: '#e8c878', font: '700 58px Georgia, "Times New Roman", serif' },
  marigold: { url: coverUrl('grim-marigold'), title: 'GRIM MARIGOLD', spine: '#0e2a2c', ink: '#f0a040', font: '700 60px "Trebuchet MS", "Gill Sans", sans-serif' },
};

/** A friend's burned copy: generic CD-R jewel case with a handwritten insert. */
export const BURNED_CD: GameSpec = {
  title: 'LAN PARTY 98',
  spine: '#f2efe6',
  ink: '#1c2a6a',
  font: '700 64px "Segoe Print", "Comic Sans MS", "Bradley Hand", cursive',
  handwritten: true,
};

/** Case dimensions (metres): w × h × d standing upright, front facing +z. */
export const JEWEL_CASE = { w: 0.142, h: 0.125, d: 0.0104 };
export const KEEP_CASE = { w: 0.135, h: 0.19, d: 0.014 };

// ---------------------------------------------------------------------------------------------
// Small helpers

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

function canvasTex(c: HTMLCanvasElement, srgb = true): CanvasTexture {
  const t = new CanvasTexture(c);
  if (srgb) t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function fitFont(ctx: CanvasRenderingContext2D, font: string, px: number, text: string, maxW: number): number {
  ctx.font = font.replace(/\d+px/, `${px}px`);
  while (ctx.measureText(text).width > maxW && px > 10) {
    px -= 2;
    ctx.font = font.replace(/\d+px/, `${px}px`);
  }
  return px;
}

const images = new Map<string, Promise<HTMLImageElement>>();
function loadImage(url: string): Promise<HTMLImageElement> {
  let p = images.get(url);
  if (!p) {
    p = new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = rej;
      img.src = url;
    });
    images.set(url, p);
  }
  return p;
}

/** Plain title card used when no cover file exists (and the base of the CD-R insert). */
function drawTitleCard(ctx: CanvasRenderingContext2D, spec: GameSpec, w: number, h: number): void {
  ctx.fillStyle = spec.spine;
  ctx.fillRect(0, 0, w, h);
  if (spec.handwritten) {
    // Ruled paper insert with a felt-tip title and a track list.
    ctx.strokeStyle = 'rgba(90,120,190,0.35)';
    ctx.lineWidth = Math.max(1, h / 300);
    for (let y = h * 0.12; y < h; y += h / 16) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(200,70,70,0.4)';
    ctx.beginPath();
    ctx.moveTo(w * 0.1, 0);
    ctx.lineTo(w * 0.1, h);
    ctx.stroke();
    ctx.save();
    ctx.translate(w * 0.5, h * 0.3);
    ctx.rotate(-0.06);
    ctx.fillStyle = spec.ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    fitFont(ctx, spec.font, Math.round(h * 0.13), spec.title, w * 0.8);
    ctx.fillText(spec.title, 0, 0);
    ctx.restore();
    ctx.fillStyle = spec.ink;
    ctx.font = spec.font.replace(/\d+px/, `${Math.round(h * 0.05)}px`);
    ctx.textAlign = 'left';
    const lines = ['1. maps + mods', '2. patch 1.04', '3. no-cd fix?', '4. DONT LOSE'];
    lines.forEach((l, i) => ctx.fillText(l, w * 0.16, h * (0.5 + i * 0.1)));
    return;
  }
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(255,255,255,0.08)');
  g.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = spec.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  fitFont(ctx, spec.font, Math.round(h * 0.12), spec.title, w * 0.86);
  ctx.fillText(spec.title, w / 2, h * 0.22);
}

/** Front print: the cover, cropped to the insert's aspect from the top (titles sit up there). */
function frontTexture(spec: GameSpec, aspect: number): CanvasTexture {
  const c = document.createElement('canvas');
  c.height = 640;
  c.width = Math.round(640 * aspect);
  const ctx = c.getContext('2d')!;
  drawTitleCard(ctx, spec, c.width, c.height);
  const tex = canvasTex(c);
  if (spec.url) {
    loadImage(spec.url)
      .then((img) => {
        const inset = img.width * 0.012;
        const sw = img.width - inset * 2;
        let sh = sw / aspect;
        let sx = inset;
        let cw = sw;
        if (sh > img.height - inset * 2) {
          sh = img.height - inset * 2;
          cw = sh * aspect;
          sx = (img.width - cw) / 2;
        }
        ctx.drawImage(img, sx, inset, cw, sh, 0, 0, c.width, c.height);
        tex.needsUpdate = true;
      })
      .catch(() => {});
  }
  return tex;
}

/** Back print: blurb, "screenshots" cut from the cover art, a barcode and a rating box. */
function backTexture(spec: GameSpec, w: number, h: number, seed: number): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const paint = (img?: HTMLImageElement) => {
    const r = rng(seed);
    if (spec.handwritten) {
      ctx.fillStyle = '#f4f1e8';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = spec.ink;
      ctx.font = spec.font.replace(/\d+px/, `${Math.round(h * 0.07)}px`);
      ctx.fillText('serial: ask Dave', w * 0.1, h * 0.25);
      ctx.fillText('install to C:\\GAMES', w * 0.1, h * 0.42);
      return;
    }
    ctx.fillStyle = spec.spine;
    ctx.fillRect(0, 0, w, h);
    if (img) {
      ctx.globalAlpha = 0.4;
      ctx.drawImage(img, 0, img.height * 0.35, img.width, img.width * (h / w), 0, 0, w, h);
      ctx.globalAlpha = 1;
    }
    const m = Math.round(w * 0.05);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(m, m, w - m * 2, h - m * 2);
    const shotW = (w - m * 4) / 3;
    const shotH = shotW * 0.75;
    for (let i = 0; i < 3; i++) {
      const sx = m * 1.5 + i * (shotW + m * 0.5);
      if (img) ctx.drawImage(img, r() * img.width * 0.5, img.height * (0.3 + r() * 0.4), img.width * 0.4, img.width * 0.3, sx, m * 1.6, shotW, shotH);
      ctx.strokeStyle = spec.ink;
      ctx.lineWidth = 2;
      ctx.strokeRect(sx, m * 1.6, shotW, shotH);
    }
    ctx.fillStyle = spec.ink;
    fitFont(ctx, spec.font, Math.round(h * 0.07), spec.title, w * 0.6);
    ctx.textBaseline = 'top';
    ctx.fillText(spec.title, m * 1.5, m * 2 + shotH + h * 0.02);
    ctx.fillStyle = 'rgba(240,230,210,0.55)';
    const top = m * 2 + shotH + h * 0.12;
    for (let y = top; y < h - m * 3; y += h * 0.035) ctx.fillRect(m * 1.5, y, w * (0.35 + r() * 0.25), h * 0.012);
    // Barcode + rating box, bottom right.
    const bx = w - m * 1.5 - w * 0.2;
    const by = h - m * 1.5 - h * 0.12;
    ctx.fillStyle = '#f2efe6';
    ctx.fillRect(bx, by, w * 0.2, h * 0.12);
    ctx.fillStyle = '#111';
    for (let x = bx + 4; x < bx + w * 0.2 - 4; x += 2 + Math.floor(r() * 3)) ctx.fillRect(x, by + 4, r() > 0.5 ? 2 : 1, h * 0.12 - 14);
    ctx.fillStyle = '#f2efe6';
    ctx.fillRect(bx - w * 0.09, by, w * 0.07, h * 0.12);
    ctx.fillStyle = '#111';
    ctx.font = `900 ${Math.round(h * 0.06)}px Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('12', bx - w * 0.055, by + h * 0.06);
  };
  paint();
  const tex = canvasTex(c);
  if (spec.url)
    loadImage(spec.url)
      .then((img) => {
        paint(img);
        tex.needsUpdate = true;
      })
      .catch(() => {});
  return tex;
}

/**
 * Spine print on a landscape canvas (length along x). `len`/`thick` give the printed aspect so the
 * lettering is not stretched. The title reads top-to-bottom (US style, so it is upright in a
 * stack lying front-up) once mapped with spinePlane().
 */
function spineTexture(spec: GameSpec, len: number, thick: number, badge: string[]): CanvasTexture {
  const H = 96;
  const W = Math.min(2048, Math.round(H * (len / thick)));
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = spec.spine;
  ctx.fillRect(0, 0, W, H);
  if (!spec.handwritten) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(255,255,255,0.12)');
    g.addColorStop(0.5, 'rgba(0,0,0,0.3)');
    g.addColorStop(1, 'rgba(255,255,255,0.08)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = spec.ink;
    ctx.fillRect(0, H * 0.08, W, H * 0.03);
    ctx.fillRect(0, H * 0.89, W, H * 0.03);
  }
  const pad = H * 0.6;
  const badgeW = badge.length ? H * 1.1 : 0;
  ctx.textBaseline = 'middle';
  if (spec.handwritten) {
    ctx.fillStyle = spec.ink;
    fitFont(ctx, spec.font, Math.round(H * 0.62), spec.title, W - pad * 2);
    ctx.fillText(spec.title, pad, H * 0.54);
  } else {
    fitFont(ctx, spec.font, Math.round(H * 0.56), spec.title, W - pad * 2 - badgeW);
    ctx.lineWidth = H * 0.05;
    ctx.strokeStyle = 'rgba(0,0,0,0.8)';
    ctx.strokeText(spec.title, pad, H * 0.53);
    ctx.fillStyle = spec.ink;
    ctx.fillText(spec.title, pad, H * 0.53);
  }
  if (badge.length) {
    // Generic platform badge: a little diamond with "PC CD-ROM"/"PC DVD".
    const bx = W - pad * 0.5 - badgeW / 2;
    ctx.save();
    ctx.translate(bx, H / 2);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = spec.ink;
    ctx.fillRect(-H * 0.27, -H * 0.27, H * 0.54, H * 0.54);
    ctx.restore();
    ctx.fillStyle = spec.spine;
    ctx.font = `900 ${Math.round(H * 0.15)}px Arial, sans-serif`;
    ctx.textAlign = 'center';
    badge.forEach((t, i) => ctx.fillText(t, bx, H / 2 + (i - (badge.length - 1) / 2) * H * 0.17));
  }
  return canvasTex(c);
}

/** A print plane facing -x (side = -1) or +x (side = 1), its long axis vertical, reading downward. */
function spinePlane(len: number, thick: number, mat: Material, side: -1 | 1): Mesh {
  const m = new Mesh(new PlaneGeometry(len, thick), mat);
  m.rotation.set(0, side * (Math.PI / 2), -Math.PI / 2, 'YXZ');
  return m;
}

// ---------------------------------------------------------------------------------------------
// Clear plastic

/**
 * Wear layer for the clear plastic: fingerprints, hairline scratches, a swirl of rubbing marks and
 * greasy smudges. Drawn twice from the same seed: once as roughness (polished 0.32 → smeared 1.0,
 * scaled by material.roughness) and once as haze (alpha) so the marks also catch a little light.
 */
function wearMaps(seed: number): { rough: CanvasTexture; haze: CanvasTexture } {
  const S = 512;
  const draw = (base: number, k: number) => {
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const ctx = c.getContext('2d')!;
    const r = rng(seed);
    const v = Math.round(base * 255);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(0, 0, S, S);
    // Greasy smudges.
    for (let i = 0; i < 7; i++) {
      const x = r() * S, y = r() * S, rad = S * (0.05 + r() * 0.12);
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, `rgba(255,255,255,${0.35 * k})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    // Fingerprints: oval whorls of ridge arcs, mostly near the edges where cases are held.
    const prints = 4 + Math.floor(r() * 3);
    for (let p = 0; p < prints; p++) {
      const edge = r() < 0.7;
      const x = edge ? (r() < 0.5 ? S * (0.04 + r() * 0.16) : S * (0.8 + r() * 0.16)) : S * (0.25 + r() * 0.5);
      const y = S * (0.1 + r() * 0.8);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(r() * Math.PI);
      ctx.scale(1, 1.35);
      ctx.strokeStyle = `rgba(255,255,255,${(0.1 + r() * 0.1) * k})`;
      ctx.lineWidth = 1.6;
      ctx.filter = 'blur(0.9px)';
      const rings = 9 + Math.floor(r() * 5);
      for (let i = 1; i <= rings; i++) {
        ctx.beginPath();
        const a0 = r() * 0.6;
        ctx.arc((r() - 0.5) * 2, (r() - 0.5) * 2, i * 2.6, a0, a0 + Math.PI * (1.3 + r() * 0.7));
        ctx.stroke();
      }
      ctx.filter = 'none';
      ctx.restore();
    }
    // Hairline scratches.
    ctx.lineCap = 'round';
    for (let i = 0; i < 50; i++) {
      const x = r() * S, y = r() * S, a = r() * Math.PI, len = S * (0.02 + Math.pow(r(), 2) * 0.35);
      ctx.strokeStyle = `rgba(255,255,255,${(0.1 + r() * 0.3) * k})`;
      ctx.lineWidth = r() < 0.85 ? 0.7 : 1.4;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
      ctx.stroke();
    }
    // A swirl of rubbing marks from being slid across a desk.
    const cx = S * (0.3 + r() * 0.4), cy = S * (0.3 + r() * 0.4);
    for (let i = 0; i < 26; i++) {
      const rad = S * (0.08 + r() * 0.3), a = r() * Math.PI * 2;
      ctx.strokeStyle = `rgba(255,255,255,${(0.06 + r() * 0.14) * k})`;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, a, a + 0.3 + r() * 0.6);
      ctx.stroke();
    }
    return c;
  };
  return { rough: canvasTex(draw(0.32, 1), false), haze: canvasTex(draw(0.28, 1.4), false) };
}

/**
 * Clear polystyrene: mostly see-through, but reflections are added on top unattenuated
 * (premultiplied blend), and it thickens to a bluish tint at grazing angles like a real
 * jewel-case edge. Roughness stays above ~0.25 and direct highlights are damped and rolled off, so a lamp
 * never becomes a hard hotspot.
 */
function clearPlastic(opts: { opacity: number; edge: number; tint: string; wear?: { rough: Texture; haze: Texture } }): MeshPhysicalMaterial {
  const m = new MeshPhysicalMaterial({
    color: opts.tint,
    roughness: opts.wear ? 0.8 : 0.3,
    metalness: 0,
    ior: 1.59,
    specularIntensity: 0.8,
    envMapIntensity: 1.1,
    transparent: true,
    opacity: opts.opacity,
    depthWrite: false,
    roughnessMap: opts.wear?.rough ?? null,
    alphaMap: opts.wear?.haze ?? null,
  });
  m.blending = CustomBlending;
  m.blendSrc = OneFactor;
  m.blendDst = OneMinusSrcAlphaFactor;
  const edge = opts.edge.toFixed(3);
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float nv = saturate(abs(dot(normal, geometryViewDir)));
       float a = saturate(diffuseColor.a + pow(1.0 - nv, 3.0) * ${edge});
       // Lamps and sun only give a soft sheen; the environment carries the reflections. Peaks
       // roll off so nothing blows out into a bloom hotspot.
       vec3 spec = reflectedLight.directSpecular * 0.3 + reflectedLight.indirectSpecular;
       spec /= 1.0 + dot(spec, vec3(0.3, 0.55, 0.15)) * 1.6;
       gl_FragColor = vec4(totalDiffuse * a + spec + totalEmissiveRadiance, a);`,
    );
  };
  m.customProgramCacheKey = () => `clearPlastic${edge}`;
  return m;
}

let shared: {
  faces: MeshPhysicalMaterial[];
  edge: MeshPhysicalMaterial;
  pin: MeshPhysicalMaterial;
  tray: MeshStandardMaterial;
  paperEdge: MeshStandardMaterial;
  blackPlastic: MeshPhysicalMaterial;
  hidden: MeshStandardMaterial;
} | null = null;

function materials() {
  if (shared) return shared;
  const faces = [11, 29, 47].map((seed) => clearPlastic({ opacity: 0.32, edge: 0.55, tint: '#dfeaf0', wear: wearMaps(seed) }));
  shared = {
    faces,
    edge: clearPlastic({ opacity: 0.22, edge: 0.55, tint: '#9fd0dc' }),
    pin: clearPlastic({ opacity: 0.4, edge: 0.3, tint: '#9cc9d6' }),
    tray: new MeshStandardMaterial({ color: '#0b0b0d', roughness: 0.42 }),
    paperEdge: new MeshStandardMaterial({ color: '#e9e3d6', roughness: 0.8 }),
    blackPlastic: new MeshPhysicalMaterial({ color: '#0e0e10', roughness: 0.5, clearcoat: 0.15, clearcoatRoughness: 0.6 }),
    hidden: new MeshStandardMaterial({ visible: false }),
  };
  return shared;
}

const print = (map: Texture, roughness = 0.6) => new MeshStandardMaterial({ map, roughness });

function shadowed<T extends Mesh>(m: T, cast = true): T {
  m.castShadow = cast;
  m.receiveShadow = true;
  return m;
}

// ---------------------------------------------------------------------------------------------
// Cases

let caseCount = 0;

/** A CD jewel case. Front booklet faces +z, hinge and spine on -x. */
export function jewelCase(spec: GameSpec): Group {
  const { w: W, h: H, d: D } = JEWEL_CASE;
  const M = materials();
  const n = caseCount++;
  const g = new Group();
  g.name = 'jewel_case';
  const inner = new Group();
  inner.position.y = H / 2;
  g.add(inner);

  // Back inlay: 138 × 118 mm panel seen through the clear base, folded into two spine tabs.
  const inlayW = 0.1375, inlayH = 0.118, tabD = 0.0062;
  const zBack = -D / 2 + 0.0009;
  const back = new Mesh(new PlaneGeometry(inlayW, inlayH), print(backTexture(spec, 552, 472, 7 + n)));
  back.rotation.y = Math.PI;
  back.position.z = zBack;
  inner.add(shadowed(back, false));
  const spineMat = print(spineTexture(spec, inlayH, tabD, ['PC', 'CD-ROM']));
  for (const side of [-1, 1] as const) {
    const tab = spinePlane(inlayH, tabD, spineMat, side);
    tab.position.set(side * inlayW / 2, 0, zBack + tabD / 2);
    inner.add(shadowed(tab, false));
  }

  // Black disc tray between the inlay and the booklet (shows through the hinge strip and edges).
  const tray = new Mesh(new BoxGeometry(inlayW - 0.002, inlayH - 0.001, 0.0052), M.tray);
  tray.position.z = zBack + 0.0002 + 0.0026;
  inner.add(shadowed(tray));

  // Front booklet: 120 × 120 mm behind the lid, pushed against the opening side.
  const bk = 0.12;
  const booklet = new Mesh(new BoxGeometry(bk, bk, 0.0007), [
    M.paperEdge, M.paperEdge, M.paperEdge, M.paperEdge,
    print(frontTexture(spec, 1), 0.62),
    M.paperEdge,
  ]);
  booklet.position.set(W / 2 - 0.0035 - bk / 2, 0, D / 2 - 0.0013);
  inner.add(shadowed(booklet));

  // Lid clips that hold the booklet (two little tabs on the opening side).
  for (const y of [-0.035, 0.035]) {
    const clip = new Mesh(new BoxGeometry(0.0035, 0.009, 0.0014), M.pin);
    clip.position.set(W / 2 - 0.0028, y, D / 2 - 0.0013);
    inner.add(clip);
  }

  // Hinge: knuckle rods down the spine edge with the pin ends showing on top and bottom.
  const pinGeo = new CylinderGeometry(0.0017, 0.0017, 0.012, 14);
  for (const s of [-1, 1]) {
    const pin = new Mesh(pinGeo, M.pin);
    pin.position.set(-W / 2 + 0.0032, s * (H / 2 - 0.0058), D / 2 - 0.0034);
    inner.add(pin);
    const cap = new Mesh(new CylinderGeometry(0.0012, 0.0012, 0.0004, 12), M.edge);
    cap.position.set(-W / 2 + 0.0032, s * (H / 2 + 0.0001), D / 2 - 0.0034);
    inner.add(cap);
  }

  // The shell: clear faces (fingerprinted), bluish edges. Order +x, -x, +y, -y, +z, -z.
  const face = M.faces[n % M.faces.length];
  const shell = new Mesh(new RoundedBoxGeometry(W, H, D, 2, 0.0008), [M.edge, M.edge, M.edge, M.edge, face, M.faces[(n + 1) % M.faces.length]]);
  shell.receiveShadow = true;
  shell.renderOrder = 1;
  inner.add(shell);
  // Seam between lid and base, a fine dark line around the three open sides.
  const seamMat = new MeshStandardMaterial({ color: '#0a1418', roughness: 0.5, transparent: true, opacity: 0.35, depthWrite: false });
  const zSeam = D / 2 - 0.0026;
  for (const [sx, sy, gw, gh] of [[W / 2 + 0.00005, 0, 0.0002, H - 0.002], [0, H / 2 + 0.00005, W - 0.002, 0.0002], [0, -H / 2 - 0.00005, W - 0.002, 0.0002]]) {
    const seam = new Mesh(new BoxGeometry(gw, gh, 0.00035), seamMat);
    seam.position.set(sx, sy, zSeam);
    inner.add(seam);
  }
  return g;
}

/** A black DVD-style keep case with a clear sleeve over the wrap insert. Spine on -x. */
export function keepCase(spec: GameSpec): Group {
  const { w: W, h: H, d: D } = KEEP_CASE;
  const M = materials();
  const n = caseCount++;
  const g = new Group();
  g.name = 'keep_case';
  const inner = new Group();
  inner.position.y = H / 2;
  g.add(inner);

  const bodyD = D - 0.0012;
  const body = new Mesh(new RoundedBoxGeometry(W - 0.0008, H - 0.0004, bodyD, 3, 0.0018), M.blackPlastic);
  inner.add(shadowed(body));
  // Wrap insert (front, spine, back) sits on the body under the sleeve.
  const insW = W - 0.005, insH = H - 0.007;
  const front = new Mesh(new PlaneGeometry(insW, insH), print(frontTexture(spec, insW / insH), 0.6));
  front.position.set(0.0012, 0, bodyD / 2 + 0.0002);
  inner.add(shadowed(front, false));
  const back = new Mesh(new PlaneGeometry(insW, insH), print(backTexture(spec, 480, Math.round(480 * (insH / insW)), 31 + n)));
  back.rotation.y = Math.PI;
  back.position.set(0.0012, 0, -bodyD / 2 - 0.0002);
  inner.add(shadowed(back, false));
  const spineD = bodyD - 0.003;
  const spine = spinePlane(insH, spineD, print(spineTexture(spec, insH, spineD, ['PC', 'DVD'])), -1);
  spine.position.x = -(W - 0.0008) / 2 - 0.0002;
  inner.add(shadowed(spine, false));

  // Clear sleeve over front, spine and back only; the top, bottom and opening edge stay black.
  const sleeve = new Mesh(new RoundedBoxGeometry(W, H, D, 3, 0.0022), [
    M.hidden, M.faces[(n + 1) % M.faces.length], M.hidden, M.hidden,
    M.faces[n % M.faces.length], M.faces[(n + 2) % M.faces.length],
  ]);
  sleeve.receiveShadow = true;
  sleeve.renderOrder = 1;
  inner.add(sleeve);
  return g;
}
