import {
  AdditiveBlending, BoxGeometry, BufferAttribute, CatmullRomCurve3, TubeGeometry, BufferGeometry, CanvasTexture, Color, ConeGeometry, CylinderGeometry,
  Euler, ExtrudeGeometry, Group, IcosahedronGeometry, LatheGeometry, Matrix4, Mesh, MeshBasicMaterial,
  MeshPhysicalMaterial, MeshStandardMaterial, NoColorSpace, PlaneGeometry, Quaternion, SRGBColorSpace, Shape,
  SphereGeometry, Sprite, SpriteMaterial, TorusGeometry, Vector2, Vector3, type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { ROOM } from '../scene/room';
import { oiledWood, woodBoard, woodify } from '../render/woodTex';
import { blobTexture } from '../render/texTools';
import { realIvy } from './plants';
import marigoldUrl from '../../assets/games/grim-marigold.jpg';
import crownsUrl from '../../assets/games/crowns-legions.jpg';
import catKnightUrl from '../../assets/channels/cat-knight.jpg';
import skylineUrl from '../../assets/screens/amsterdam.png';

/*
 * Collector's clutter for the walnut shelves on the right: leather books with gilt spines, potions, a candle
 * in a jar, a dice tower, a little treasure chest, a skull, an amethyst, a row of Amsterdam canal houses,
 * mixtapes, cartridges, a framed photo and a trailing ivy. Everything is static and merged per material
 * (about thirty draw calls in all); the candle flame animates itself in onBeforeRender.
 */

type V3 = [number, number, number];

// ---------------------------------------------------------------- small helpers

function rng(seed: number): () => number {
  let s = seed % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const gauss = (x: number, c: number, w: number) => Math.exp(-(((x - c) / w) ** 2));

function mtx(p: V3, r: V3 = [0, 0, 0], s: number | V3 = 1): Matrix4 {
  const q = new Quaternion().setFromEuler(new Euler(r[0], r[1], r[2], 'YXZ'));
  const sc = typeof s === 'number' ? new Vector3(s, s, s) : new Vector3(...s);
  return new Matrix4().compose(new Vector3(...p), q, sc);
}
const mul = (...ms: Matrix4[]) => ms.reduce((a, b) => a.clone().multiply(b));

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })!];
}
function texOf(c: HTMLCanvasElement, srgb = true): CanvasTexture {
  const t = new CanvasTexture(c);
  t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Smooth value noise over a wrapping grid (cells in grid units). */
function noiseField(seed: number, S = 256): (x: number, y: number) => number {
  const r = rng(seed);
  const a = new Float32Array(S * S);
  for (let i = 0; i < a.length; i++) a[i] = r();
  const m = S - 1;
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    let fx = x - xi;
    let fy = y - yi;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const v00 = a[(yi & m) * S + (xi & m)];
    const v10 = a[(yi & m) * S + ((xi + 1) & m)];
    const v01 = a[((yi + 1) & m) * S + (xi & m)];
    const v11 = a[((yi + 1) & m) * S + ((xi + 1) & m)];
    return v00 + (v10 - v00) * fx + (v01 - v00) * fy + (v00 - v10 - v01 + v11) * fx * fy;
  };
}

function remapUV(g: BufferGeometry, fn: (u: number, v: number, i: number) => [number, number]): BufferGeometry {
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const [u, v] = fn(uv.getX(i), uv.getY(i), i);
    uv.setXY(i, u, v);
  }
  return g;
}

function withColor(g: BufferGeometry, c: Color): BufferGeometry {
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new BufferAttribute(a, 3));
  return g;
}

function withFloat(g: BufferGeometry, name: string, v: number): BufferGeometry {
  g.setAttribute(name, new BufferAttribute(new Float32Array(g.attributes.position.count).fill(v), 1));
  return g;
}

/** Collects geometry per material and merges it into one static mesh each. */
class Batch {
  private parts = new Map<Material, BufferGeometry[]>();
  add(mat: Material, geo: BufferGeometry, m?: Matrix4, tint?: Color): void {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (m) g.applyMatrix4(m);
    if (tint) withColor(g, tint);
    let list = this.parts.get(mat);
    if (!list) this.parts.set(mat, (list = []));
    list.push(g);
  }
  build(parent: Group): void {
    for (const [mat, geos] of this.parts) {
      const sizes = new Map<string, number>();
      for (const g of geos) for (const k of Object.keys(g.attributes)) sizes.set(k, g.getAttribute(k).itemSize);
      for (const g of geos) {
        const n = g.attributes.position.count;
        for (const [k, size] of sizes) {
          if (g.hasAttribute(k)) continue;
          const fill = k === 'color' || k === 'aEdge' ? (k === 'color' ? 1 : 0.5) : 0;
          g.setAttribute(k, new BufferAttribute(new Float32Array(n * size).fill(fill), size));
        }
        g.clearGroups();
      }
      const mesh = new Mesh(mergeGeometries(geos, false)!, mat);
      mesh.castShadow = !mat.transparent;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      parent.add(mesh);
    }
    this.parts.clear();
  }
}

// ---------------------------------------------------------------- materials

const GOLD_LEAF = [0.8, 0.6, 0.29];
const LEATHER = ['#5e1c17', '#1f3b2b', '#1e2645', '#7c4826', '#1d1513', '#3e1b34', '#5b2f17', '#24393b'];
const TITLES = ['GRIMOIRE', 'BESTIARY', 'CODEX', 'SAGAS', 'RUNES', 'ATLAS', 'LORE', 'ARCANA'];
const NB = LEATHER.length;
const SPINE_V = 0.345; // atlas: spines above this v, cover tiles below

/** Leather book atlas: eight spines (raised bands, tooled gilt, title labels) over eight cover tiles. */
function leatherMaterial(): MeshPhysicalMaterial {
  const W = 1024;
  const H = 1024;
  const CW = W / NB;
  const SH = Math.round(H * (1 - SPINE_V));
  const [cc, cx] = canvas(W, H);
  const [, gx] = canvas(W, H);
  const [, hx] = canvas(W, H);
  hx.fillStyle = '#808080';
  hx.fillRect(0, 0, W, H);
  gx.fillStyle = '#000';
  gx.fillRect(0, 0, W, H);
  const r = rng(91);
  const gilt = (fn: (c: CanvasRenderingContext2D) => void) => {
    gx.save();
    gx.fillStyle = gx.strokeStyle = '#fff';
    fn(gx);
    gx.restore();
  };
  for (let i = 0; i < NB; i++) {
    const x0 = i * CW;
    const xc = x0 + CW / 2;
    cx.fillStyle = LEATHER[i];
    cx.fillRect(x0, 0, CW, H);
    // Hinges rubbed darker, a sun-faded stripe down the middle of the spine.
    const g = cx.createLinearGradient(x0, 0, x0 + CW, 0);
    g.addColorStop(0, 'rgba(0,0,0,0.45)');
    g.addColorStop(0.14, 'rgba(0,0,0,0)');
    g.addColorStop(0.5, 'rgba(255,220,180,0.05)');
    g.addColorStop(0.86, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.45)');
    cx.fillStyle = g;
    cx.fillRect(x0, 0, CW, SH);
    gilt((c) => {
      c.fillRect(x0 + 6, 16, CW - 12, 3);
      c.fillRect(x0 + 6, 24, CW - 12, 1.5);
      c.fillRect(x0 + 6, SH - 19, CW - 12, 3);
      c.fillRect(x0 + 6, SH - 25.5, CW - 12, 1.5);
    });
    const cloth = i === 3 || i === 7;
    if (!cloth) {
      const nb = 5;
      const bands: number[] = [];
      for (let k = 0; k < nb; k++) bands.push(52 + ((SH - 104) * k) / (nb - 1));
      for (const y of bands) {
        const hg = hx.createLinearGradient(0, y - 10, 0, y + 10);
        hg.addColorStop(0, '#808080');
        hg.addColorStop(0.5, '#f0f0f0');
        hg.addColorStop(1, '#808080');
        hx.fillStyle = hg;
        hx.fillRect(x0, y - 10, CW, 20);
        cx.fillStyle = 'rgba(255,225,190,0.07)';
        cx.fillRect(x0, y - 9, CW, 8);
        cx.fillStyle = 'rgba(0,0,0,0.22)';
        cx.fillRect(x0, y + 1, CW, 8);
        gilt((c) => {
          c.fillRect(x0 + 4, y - 12, CW - 8, 2);
          c.fillRect(x0 + 4, y + 10, CW - 8, 2);
          for (let xx = x0 + 10; xx < x0 + CW - 8; xx += 9) {
            c.beginPath();
            c.arc(xx, y, 1.7, 0, 7);
            c.fill();
          }
        });
      }
      for (let k = 0; k < nb - 1; k++) {
        const y0 = bands[k] + 13;
        const y1 = bands[k + 1] - 13;
        const yc = (y0 + y1) / 2;
        if (k === 0) {
          // Title label in a contrasting leather, framed with a gilt fillet.
          cx.fillStyle = i === 0 || i === 6 ? '#16100e' : '#6e1a14';
          cx.fillRect(x0 + 11, y0 + 4, CW - 22, y1 - y0 - 8);
          hx.fillStyle = '#707070';
          hx.fillRect(x0 + 11, y0 + 4, CW - 22, y1 - y0 - 8);
          gilt((c) => {
            c.lineWidth = 1.6;
            c.strokeRect(x0 + 15, y0 + 8, CW - 30, y1 - y0 - 16);
            const t = TITLES[i];
            c.font = `bold ${Math.min(24, (CW - 34) / (t.length * 0.66))}px Georgia, "Times New Roman", serif`;
            c.textAlign = 'center';
            c.textBaseline = 'middle';
            c.fillText(t, xc, yc + 1);
          });
        } else if (k === 2) {
          gilt((c) => {
            c.font = 'bold 26px Georgia, serif';
            c.textAlign = 'center';
            c.textBaseline = 'middle';
            c.fillText(['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'IX'][i], xc, yc);
            c.fillRect(xc - 16, yc - 22, 32, 1.5);
            c.fillRect(xc - 16, yc + 21, 32, 1.5);
          });
        } else {
          gilt((c) => {
            // Fleuron: a lozenge with four pearls and curled leaves.
            c.beginPath();
            c.moveTo(xc, yc - 15);
            c.lineTo(xc + 8, yc);
            c.lineTo(xc, yc + 15);
            c.lineTo(xc - 8, yc);
            c.closePath();
            c.fill();
            for (const [dx, dy] of [[0, -24], [0, 24], [-17, 0], [17, 0]]) {
              c.beginPath();
              c.arc(xc + dx, yc + dy, 2.6, 0, 7);
              c.fill();
            }
            c.lineWidth = 1.5;
            for (const s of [-1, 1]) {
              c.beginPath();
              c.arc(xc + s * 14, yc - 11, 6, 0, Math.PI * 1.2);
              c.stroke();
              c.beginPath();
              c.arc(xc + s * 14, yc + 11, 6, Math.PI, Math.PI * 2.2);
              c.stroke();
            }
          });
        }
      }
    } else {
      // Cloth binding: gilt title high up, a rule, the imprint at the foot.
      gilt((c) => {
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.font = `bold ${Math.min(24, (CW - 20) / (TITLES[i].length * 0.66))}px Georgia, serif`;
        c.fillText(TITLES[i], xc, 110);
        c.font = 'italic 15px Georgia, serif';
        c.fillText('Vol. ' + ['I', 'II', 'III'][i % 3], xc, 140);
        c.fillRect(x0 + 24, 165, CW - 48, 2);
        c.fillRect(x0 + 24, SH - 95, CW - 48, 2);
        c.font = '14px Georgia, serif';
        c.fillText('MDCCLX', xc, SH - 70);
      });
    }
    // Cover tile: blind-tooled double frame, darker rubbed corners.
    const cy0 = SH + 6;
    const ch = H - cy0;
    hx.strokeStyle = '#4a4a4a';
    hx.lineWidth = 3;
    hx.strokeRect(x0 + 10, cy0 + 10, CW - 20, ch - 20);
    hx.lineWidth = 1.5;
    hx.strokeRect(x0 + 17, cy0 + 17, CW - 34, ch - 34);
    cx.strokeStyle = 'rgba(0,0,0,0.3)';
    cx.lineWidth = 3;
    cx.strokeRect(x0 + 10, cy0 + 10, CW - 20, ch - 20);
    if (i % 3 === 0) {
      gilt((c) => {
        c.lineWidth = 2;
        c.beginPath();
        c.arc(xc, cy0 + ch / 2, 22, 0, 7);
        c.stroke();
        c.beginPath();
        c.arc(xc, cy0 + ch / 2, 7, 0, 7);
        c.fill();
      });
    }
    // Scuffs and handling marks.
    for (let s = 0; s < 60; s++) {
      const light = r() < 0.55;
      cx.fillStyle = light ? `rgba(255,215,180,${0.03 + r() * 0.06})` : `rgba(0,0,0,${0.05 + r() * 0.1})`;
      cx.beginPath();
      cx.ellipse(x0 + r() * CW, r() * H, 2 + r() * 10, 1 + r() * 4, r() * 3, 0, 7);
      cx.fill();
    }
  }
  // Pixel pass: pebbled grain, gilt rubbed off in places, roughness/metalness/bump maps.
  const col = cx.getImageData(0, 0, W, H);
  const gm = gx.getImageData(0, 0, W, H).data;
  const ht = hx.getImageData(0, 0, W, H).data;
  const [oc, ox] = canvas(W, H);
  const [bc, bx] = canvas(W, H);
  const orm = ox.createImageData(W, H);
  const bump = bx.createImageData(W, H);
  const n1 = noiseField(5);
  const n2 = noiseField(6);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const grain = n1(x / 1.6, y / 1.6) * 0.6 + n1(x / 5 + 40, y / 5) * 0.4;
      const fx = (x % CW) / CW;
      const edgeRub = Math.max(smooth(0.2, 0.0, fx), smooth(0.8, 1.0, fx));
      const rub = n2(x / 7, y / 7);
      const g = (gm[i] / 255) * smooth(0.22 + edgeRub * 0.3, 0.5 + edgeRub * 0.3, rub);
      const k = 0.82 + grain * 0.36;
      const gl = 0.85 + n2(x / 2, y / 2) * 0.3;
      for (let c = 0; c < 3; c++) col.data[i + c] = col.data[i + c] * k * (1 - g) + GOLD_LEAF[c] * 255 * gl * g;
      const rough = (0.48 + grain * 0.3 + edgeRub * 0.1) * (1 - g) + 0.3 * g;
      orm.data[i] = 255;
      orm.data[i + 1] = rough * 255;
      orm.data[i + 2] = g * 255;
      orm.data[i + 3] = 255;
      const hgt = ht[i] + (grain - 0.5) * 50 - g * 30;
      bump.data[i] = bump.data[i + 1] = bump.data[i + 2] = Math.max(0, Math.min(255, hgt));
      bump.data[i + 3] = 255;
    }
  }
  cx.putImageData(col, 0, 0);
  ox.putImageData(orm, 0, 0);
  bx.putImageData(bump, 0, 0);
  return new MeshPhysicalMaterial({
    map: texOf(cc), roughnessMap: texOf(oc, false), metalnessMap: texOf(oc, false), bumpMap: texOf(bc, false), bumpScale: 1.2,
    roughness: 1, metalness: 1, vertexColors: true, sheen: 0.35, sheenRoughness: 0.6, sheenColor: new Color('#5a3a28'),
    clearcoat: 0.12, clearcoatRoughness: 0.55,
  });
}

/** Page block: cream leaves, darker and foxed toward the covers. */
function pagesMaterial(): MeshStandardMaterial {
  const S = 256;
  const [c, x] = canvas(S, S);
  const img = x.createImageData(S, S);
  const r = rng(13);
  const col: number[] = [];
  for (let i = 0; i < S; i++) col.push(0.85 + r() * 0.15);
  const n = noiseField(21);
  for (let yy = 0; yy < S; yy++) {
    for (let xx = 0; xx < S; xx++) {
      const u = xx / S;
      const edge = Math.min(u, 1 - u);
      const fox = smooth(0.12, 0.0, edge) * 0.35 + smooth(0.55, 0.85, n(xx / 9, yy / 9)) * 0.18;
      const k = col[xx] * (1 - fox);
      const i = (yy * S + xx) * 4;
      img.data[i] = 226 * k;
      img.data[i + 1] = 210 * k * (1 - fox * 0.15);
      img.data[i + 2] = 170 * k * (1 - fox * 0.35);
      img.data[i + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  return new MeshStandardMaterial({ map: texOf(c), roughness: 0.92 });
}

function corkMaterial(): MeshStandardMaterial {
  const S = 128;
  const [c, x] = canvas(S, S);
  x.fillStyle = '#a07850';
  x.fillRect(0, 0, S, S);
  const r = rng(77);
  for (let i = 0; i < 900; i++) {
    x.fillStyle = r() < 0.6 ? `rgba(60,35,18,${0.2 + r() * 0.4})` : `rgba(230,190,140,${0.2 + r() * 0.3})`;
    x.beginPath();
    x.arc(r() * S, r() * S, 0.5 + r() * 1.8, 0, 7);
    x.fill();
  }
  const t = texOf(c);
  return new MeshStandardMaterial({ map: t, bumpMap: t, bumpScale: 2, roughness: 0.95 });
}

/** Clear glass: tinted by vertex colour, more opaque at grazing angles (Fresnel). */
function glassMaterial(opacity = 0.16): MeshPhysicalMaterial {
  const m = new MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.05, metalness: 0, transparent: true, opacity, clearcoat: 1, clearcoatRoughness: 0.04,
    specularIntensity: 1, ior: 1.5, depthWrite: false,
  });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float fres = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.5);
      diffuseColor.a = mix(diffuseColor.a, 0.85, fres);
      #include <opaque_fragment>`,
    );
  };
  m.customProgramCacheKey = () => 'shelfGlass';
  m.name = 'shelf_glass_' + opacity;
  return m;
}

/** Potion liquid: colour per vertex, glow strength per vertex (aGlow). */
function liquidMaterial(): MeshPhysicalMaterial {
  const m = new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05, emissive: '#ffffff' });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aGlow;\nvarying float vGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = diffuseColor.rgb * vGlow;');
  };
  m.customProgramCacheKey = () => 'shelfLiquid';
  return m;
}

interface Mats {
  leather: MeshPhysicalMaterial;
  pages: MeshStandardMaterial;
  wood: MeshStandardMaterial;
  woodEnd: MeshStandardMaterial;
  brass: MeshPhysicalMaterial;
  gold: MeshPhysicalMaterial;
  glass: MeshPhysicalMaterial;
  liquid: MeshPhysicalMaterial;
  cork: MeshStandardMaterial;
  print: MeshStandardMaterial;
  plastic: MeshPhysicalMaterial;
  felt: MeshStandardMaterial;
  dark: MeshStandardMaterial;
}

// ---------------------------------------------------------------- printed paper atlas (tapes, labels, photo)

const PA = 1024;
/** Maps a face's 0..1 UVs into a pixel rectangle of the paper atlas. */
const region = (px: number, py: number, pw: number, ph: number) => (u: number, v: number): [number, number] =>
  [(px + u * pw) / PA, 1 - (py + (1 - v) * ph) / PA];

const TAPES: { title: string; sub: string; colors: [string, string, string] }[] = [
  { title: 'DUNGEON SYNTH', sub: 'vol. 2 · side A/B', colors: ['#1a1030', '#8a5ad8', '#e8d8ff'] },
  { title: "RAID MIX '94", sub: 'do not tape over!!', colors: ['#d8d0b8', '#c8202a', '#1a1a1a'] },
  { title: 'AMSTERDAM NIGHTS', sub: 'C90 · chrome', colors: ['#0e2a30', '#e8a030', '#f2e8d0'] },
];
const POTIONS = ['Mana', 'Vigor', 'Nox', 'Elixir', 'Aqua Vitae'];

function paperAtlas(): MeshStandardMaterial {
  const [c, x] = canvas(PA, PA);
  x.fillStyle = '#d8ccb0';
  x.fillRect(0, 0, PA, PA);
  // Cassette J-cards: front art, spine, and a plain shell colour per tape.
  TAPES.forEach((t, i) => {
    const y0 = i * 170;
    const [bg, fg, ink] = t.colors;
    x.fillStyle = bg;
    x.fillRect(0, y0, 268, 170);
    for (let k = 0; k < 5; k++) {
      x.fillStyle = k % 2 ? fg : ink;
      x.globalAlpha = 0.85;
      x.fillRect(0, y0 + 100 + k * 9, 268, 5);
    }
    x.globalAlpha = 1;
    x.fillStyle = ink;
    x.font = 'bold 26px "Arial Narrow", Arial, sans-serif';
    x.fillText(t.title, 14, y0 + 44, 240);
    x.font = 'italic 17px Georgia, serif';
    x.fillText(t.sub, 14, y0 + 72);
    x.fillStyle = bg;
    x.fillRect(280, y0 + 10, 232, 36);
    x.fillStyle = fg;
    x.fillRect(280, y0 + 10, 26, 36);
    x.fillStyle = ink;
    x.font = 'bold 21px "Arial Narrow", Arial, sans-serif';
    x.textBaseline = 'middle';
    x.fillText(t.title, 314, y0 + 29, 190);
    x.textBaseline = 'alphabetic';
    x.fillStyle = '#18181c';
    x.fillRect(280, y0 + 60, 232, 100);
  });
  // Potion labels: aged parchment, ink border, hand-lettered names.
  POTIONS.forEach((name, k) => {
    const px = 512 + (k % 2) * 256;
    const py = Math.floor(k / 2) * 170;
    const g = x.createRadialGradient(px + 128, py + 80, 10, px + 128, py + 80, 150);
    g.addColorStop(0, '#e8dcb8');
    g.addColorStop(1, '#a88a58');
    x.fillStyle = g;
    x.fillRect(px, py, 256, 160);
    x.strokeStyle = '#3a2412';
    x.lineWidth = 3;
    x.strokeRect(px + 10, py + 10, 236, 140);
    x.lineWidth = 1;
    x.strokeRect(px + 16, py + 16, 224, 128);
    x.fillStyle = '#2a160a';
    x.textAlign = 'center';
    x.font = `italic bold ${name.length > 6 ? 34 : 44}px Georgia, "Times New Roman", serif`;
    x.fillText(name, px + 128, py + 92);
    x.font = '16px Georgia, serif';
    x.fillText('℞  No. ' + (k * 7 + 3), px + 128, py + 126);
    x.textAlign = 'left';
  });
  const tex = texOf(c);
  // Cartridge labels and the photo come from the bundled art.
  const draw = (url: string, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number, after?: () => void) => {
    const img = new Image();
    img.onload = () => {
      x.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
      after?.();
      tex.needsUpdate = true;
    };
    img.src = url;
  };
  draw(marigoldUrl, 0, 0, 480, 340, 0, 512, 358, 254);
  draw(crownsUrl, 0, 0, 480, 340, 0, 768, 358, 254);
  x.fillStyle = '#ddd0b2';
  x.fillRect(896, 512, 128, 512);
  draw(skylineUrl, 0, 0, 240, 160, 776, 340, 240, 160, () => {
    // Printed as a sepia etching on cream stock.
    x.save();
    x.globalCompositeOperation = 'multiply';
    x.fillStyle = '#e0bc88';
    x.fillRect(776, 340, 240, 160);
    x.globalCompositeOperation = 'screen';
    x.fillStyle = 'rgba(70,50,30,0.5)';
    x.fillRect(776, 340, 240, 160);
    x.restore();
  });
  draw(catKnightUrl, 300, 0, 576, 768, 512, 512, 384, 512, () => {
    // A little print fade and warmth: it has stood in the sun for a few summers.
    x.fillStyle = 'rgba(255,220,170,0.16)';
    x.fillRect(512, 512, 384, 512);
  });
  return new MeshStandardMaterial({ map: tex, roughness: 0.62 });
}

// ---------------------------------------------------------------- books

interface Book { t: number; h: number; d: number; cell: number; tint: number }

/** Adds one book: origin at the bottom centre standing up, thickness on x, spine facing +z. */
function addBook(b: Batch, m: Mats, k: Book, at: Matrix4): void {
  const CT = 0.0026;
  const OV = 0.0028;
  const B = Math.min(0.0055, k.t * 0.28);
  const tint = new Color(k.tint, k.tint * 0.98, k.tint * 0.96);
  const cu = (u: number) => (k.cell + 0.04 + u * 0.92) / NB;
  for (const s of [-1, 1]) {
    const cover = new BoxGeometry(CT, k.h, k.d - B);
    cover.translate(s * (k.t / 2 - CT / 2), k.h / 2, -B / 2);
    remapUV(cover, (u, v) => [cu(u), v * (SPINE_V - 0.01)]);
    b.add(m.leather, cover, at, tint);
  }
  const spine = new CylinderGeometry(k.t / 2, k.t / 2, k.h, 14, 1, false, -Math.PI / 2, Math.PI);
  spine.scale(1, 1, B / (k.t / 2));
  spine.translate(0, k.h / 2, k.d / 2 - B);
  const sn = spine.attributes.normal;
  remapUV(spine, (u, v, i) => (Math.abs(sn.getY(i)) > 0.5 ? [cu(0.5), SPINE_V + 0.02] : [(k.cell + 0.05 + u * 0.9) / NB, SPINE_V + 0.003 + v * (0.995 - SPINE_V)]));
  b.add(m.leather, spine, at, tint);
  const pw = k.t - CT * 2;
  const pages = new BoxGeometry(pw, k.h - OV * 2, k.d - B - OV);
  pages.translate(0, k.h / 2, (OV - B) / 2);
  const pp = pages.attributes.position;
  remapUV(pages, (_u, _v, i) => [pp.getX(i) / pw + 0.5, pp.getY(i) / k.h * 0.6 + pp.getZ(i) / k.d * 0.3 + k.cell * 0.13]);
  b.add(m.pages, pages, at);
}

const standingAt = (x: number, y: number, zBack: number, k: Book, yaw = 0, lean = 0) =>
  mtx([x, y, zBack + k.d / 2], [0, yaw, lean]);
const lyingAt = (x: number, y: number, z: number, k: Book, yaw = 0) =>
  mul(mtx([x, y + k.t / 2, z], [0, yaw, 0]), mtx([0, 0, 0], [0, 0, Math.PI / 2]), mtx([0, -k.h / 2, 0]));

// ---------------------------------------------------------------- skull

/** A resin skull without its jaw, about 8.5 cm long, facing +z, resting at y = 0. */
function skull(): Group {
  const g = new SphereGeometry(1, 72, 54);
  const pos = g.attributes.position;
  const n = pos.count;
  const dentA = new Float32Array(n);
  const p = new Vector3();
  for (let i = 0; i < n; i++) {
    p.fromBufferAttribute(pos, i);
    let x = p.x * 0.44;
    let y = p.y * 0.47;
    let z = p.z * 0.56;
    const front = smooth(0.0, 0.6, p.z);
    const low = smooth(0.15, -0.65, p.y);
    // Face narrower and a touch forward below the brow; cranium fuller at the back.
    x *= 1 - 0.3 * front * low;
    z += 0.05 * front * low;
    x *= 1 + 0.06 * smooth(0.0, -0.7, p.z) * smooth(-0.3, 0.4, p.y);
    // Flat underside (foramen / palate level) and a squarer jaw line.
    if (y < -0.29) y = -0.29 + (y + 0.29) * 0.2;
    // Temples pinched in.
    x *= 1 - 0.1 * gauss(y, -0.02, 0.14) * gauss(z, 0.12, 0.18);
    // Cheekbones.
    x += Math.sign(x) * 0.035 * gauss(y, -0.13, 0.06) * gauss(z, 0.3, 0.1);
    // Brow ridge.
    z += 0.035 * gauss(y, 0.12, 0.035) * smooth(0.2, 0.45, z) * gauss(Math.abs(x), 0.15, 0.12);
    let dent = 0;
    if (z > 0.18) {
      for (const sx of [-1, 1]) {
        const ax = Math.abs((x - sx * 0.16) / 0.13);
        const ay = Math.abs(y / 0.12);
        const rr = Math.cbrt(ax ** 3 + ay ** 3);
        if (rr < 1) {
          const d = 1 - rr * rr;
          z -= d * 0.32;
          dent = Math.max(dent, d);
        }
      }
      // Nasal opening: an inverted pear.
      const ny = (y + 0.245) / 0.17; // 0 at the bottom of the hole, 1 at the top
      if (ny > 0 && ny < 1) {
        const half = 0.058 * (1 - ny * 0.75) * Math.sqrt(Math.sin(Math.min(1, ny * 3) * Math.PI / 2));
        if (Math.abs(x) < half) {
          const d = 1 - (x / half) ** 2;
          z -= d * 0.2;
          dent = Math.max(dent, d * 0.9);
        }
      }
    }
    dentA[i] = dent;
    pos.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  // Bone colour with grime in the hollows.
  const bone = new Color('#d6c8a6');
  const deep = new Color('#140c08');
  const grime = new Color('#7a6648');
  const nz = noiseField(55, 64);
  const colors = new Float32Array(n * 3);
  const c = new Color();
  for (let i = 0; i < n; i++) {
    p.fromBufferAttribute(pos, i);
    const crevice = smooth(-0.22, -0.29, p.y) * 0.5;
    c.copy(bone).lerp(grime, clamp01(crevice + (nz(p.x * 20 + 9, p.y * 20 + p.z * 13) - 0.5) * 0.5));
    c.lerp(deep, Math.pow(dentA[i], 0.35));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new BufferAttribute(colors, 3));
  const mat = new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.62, sheen: 0.4, sheenColor: new Color('#e8dcc0'), sheenRoughness: 0.5, clearcoat: 0.15, clearcoatRoughness: 0.6 });
  const parts: BufferGeometry[] = [g];
  // Teeth, upper and lower, along the front of the jaws.
  const teeth: BufferGeometry[] = [];
  for (const [y0, dir, rad] of [[-0.288, -1, 0.17], [-0.43, 1, 0.16]]) {
    for (let k = 0; k < 10; k++) {
      const a = ((k + 0.5) / 10 - 0.5) * 2.1;
      const tw = k === 4 || k === 5 ? 0.031 : 0.026;
      const tooth = new BoxGeometry(tw, 0.055, 0.03);
      tooth.translate(0, dir * 0.03, 0);
      tooth.applyMatrix4(mtx([Math.sin(a) * rad, y0, 0.215 + Math.cos(a) * (rad + 0.01)], [0, a, 0]));
      teeth.push(tooth.toNonIndexed());
    }
  }
  const tg = mergeGeometries(teeth)!;
  withColor(tg, new Color('#cdbd96'));
  parts.push(tg);
  // Mandible: a U of bone from ramus to chin, and the dark mouth behind the teeth.
  const jawPath = new CatmullRomCurve3([
    new Vector3(-0.31, -0.12, -0.02), new Vector3(-0.3, -0.42, 0.02), new Vector3(-0.21, -0.47, 0.22), new Vector3(0, -0.49, 0.38),
    new Vector3(0.21, -0.47, 0.22), new Vector3(0.3, -0.42, 0.02), new Vector3(0.31, -0.12, -0.02),
  ]);
  const jaw = new TubeGeometry(jawPath, 64, 0.045, 10);
  withColor(jaw, new Color('#cbbb98'));
  parts.push(jaw);
  const mouth = new SphereGeometry(1, 20, 12);
  mouth.scale(0.18, 0.07, 0.17);
  mouth.translate(0, -0.37, 0.18);
  withColor(mouth, new Color('#100a06'));
  parts.push(mouth);
  const out = new Mesh(mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!, mat);
  out.castShadow = out.receiveShadow = true;
  // Units → metres, sitting on its palate and occiput, nose tipped up a hair.
  const s = 0.076;
  out.scale.setScalar(s);
  out.position.y = 0.53 * s;
  const holder = new Group();
  holder.add(out);
  holder.name = 'shelf_skull';
  return holder;
}

// ---------------------------------------------------------------- dice

function dieMaterials(): { d20a: MeshPhysicalMaterial; d20b: MeshPhysicalMaterial; d6: MeshPhysicalMaterial } {
  const atlas = (bg0: string, bg1: string, fg: string, edge: string) => {
    const cell = 64;
    const [c, x] = canvas(cell * 5, cell * 4);
    const g = x.createLinearGradient(0, 0, c.width, c.height);
    g.addColorStop(0, bg0);
    g.addColorStop(0.5, bg1);
    g.addColorStop(1, bg0);
    x.fillStyle = g;
    x.fillRect(0, 0, c.width, c.height);
    const r = rng(bg0.length * 31 + 7);
    for (let s = 0; s < 40; s++) {
      x.strokeStyle = `rgba(255,255,255,${0.04 + r() * 0.06})`;
      x.lineWidth = 2 + r() * 5;
      x.beginPath();
      x.moveTo(r() * c.width, r() * c.height);
      x.quadraticCurveTo(r() * c.width, r() * c.height, r() * c.width, r() * c.height);
      x.stroke();
    }
    for (let i = 0; i < 20; i++) {
      const cx0 = (i % 5) * cell;
      const cy0 = Math.floor(i / 5) * cell;
      x.font = `bold ${i >= 9 ? 22 : 26}px Georgia, serif`;
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.strokeStyle = edge;
      x.lineWidth = 2;
      x.strokeText(String(i + 1), cx0 + cell / 2, cy0 + cell * 0.62);
      x.fillStyle = fg;
      x.fillText(String(i + 1), cx0 + cell / 2, cy0 + cell * 0.62);
    }
    return new MeshPhysicalMaterial({ map: texOf(c), roughness: 0.32, clearcoat: 0.5, clearcoatRoughness: 0.2 });
  };
  const pips = () => {
    const cell = 128;
    const [c, x] = canvas(cell * 3, cell * 2);
    const layout: Record<number, [number, number][]> = {
      1: [[0.5, 0.5]], 2: [[0.28, 0.28], [0.72, 0.72]], 3: [[0.26, 0.26], [0.5, 0.5], [0.74, 0.74]],
      4: [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]],
      5: [[0.26, 0.26], [0.74, 0.26], [0.5, 0.5], [0.26, 0.74], [0.74, 0.74]],
      6: [[0.28, 0.24], [0.72, 0.24], [0.28, 0.5], [0.72, 0.5], [0.28, 0.76], [0.72, 0.76]],
    };
    for (let k = 1; k <= 6; k++) {
      const x0 = ((k - 1) % 3) * cell;
      const y0 = Math.floor((k - 1) / 3) * cell;
      const g = x.createRadialGradient(x0 + 64, y0 + 64, 10, x0 + 64, y0 + 64, 90);
      g.addColorStop(0, '#efe4cc');
      g.addColorStop(1, '#d4c4a0');
      x.fillStyle = g;
      x.fillRect(x0, y0, cell, cell);
      for (const [u, v] of layout[k]) {
        x.fillStyle = k === 1 ? '#8a1018' : '#24120c';
        x.beginPath();
        x.arc(x0 + u * cell, y0 + v * cell, k === 1 ? 16 : 11, 0, 7);
        x.fill();
      }
    }
    return new MeshPhysicalMaterial({ map: texOf(c), roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.15 });
  };
  return { d20a: atlas('#3a0f5a', '#7a3ab8', '#f2c86a', '#3a2008'), d20b: atlas('#0c4a4a', '#2a9a8a', '#f4f0e0', '#0a2020'), d6: pips() };
}

/** A d20 resting on a face, origin at the table. */
function d20Geo(r: number, yaw: number): BufferGeometry {
  const g = new IcosahedronGeometry(r, 0);
  const pos = g.attributes.position;
  const uv = g.attributes.uv;
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  for (let f = 0; f < 20; f++) {
    const cx0 = (f % 5) / 5;
    const cy0 = 1 - (Math.floor(f / 5) + 1) / 4;
    uv.setXY(f * 3, cx0 + 0.1, cy0 + 0.25 * 0.95);
    uv.setXY(f * 3 + 1, cx0 + 0.004, cy0 + 0.25 * 0.12);
    uv.setXY(f * 3 + 2, cx0 + 0.196, cy0 + 0.25 * 0.12);
  }
  a.fromBufferAttribute(pos, 0);
  b.fromBufferAttribute(pos, 1);
  c.fromBufferAttribute(pos, 2);
  const nrm = a.add(b).add(c).normalize();
  const q = new Quaternion().setFromUnitVectors(nrm, new Vector3(0, -1, 0));
  g.applyQuaternion(q);
  g.rotateY(yaw);
  g.translate(0, r * 0.7947, 0);
  g.computeVertexNormals();
  return g;
}

/** A rounded d6 with pips, origin at the table. */
function d6Geo(s: number, yaw: number): BufferGeometry {
  const g = new RoundedBoxGeometry(s, s, s, 3, s * 0.16);
  const pos = g.attributes.position;
  const nrm = g.attributes.normal;
  const uv = g.attributes.uv;
  // Face values: +x 3, -x 4, +y 5, -y 2, +z 1, -z 6.
  const val = [3, 4, 5, 2, 1, 6];
  for (let i = 0; i < pos.count; i++) {
    const n = [nrm.getX(i), nrm.getY(i), nrm.getZ(i)];
    const ax = [0, 1, 2].reduce((m, k) => (Math.abs(n[k]) > Math.abs(n[m]) ? k : m), 0);
    const f = ax * 2 + (n[ax] > 0 ? 0 : 1);
    const p = [pos.getX(i) / s + 0.5, pos.getY(i) / s + 0.5, pos.getZ(i) / s + 0.5];
    const [u, v] = ax === 0 ? [p[2], p[1]] : ax === 1 ? [p[0], p[2]] : [p[0], p[1]];
    const k = val[f] - 1;
    uv.setXY(i, ((k % 3) + clamp01(u)) / 3, 1 - (Math.floor(k / 3) + 1 - clamp01(v)) / 2);
  }
  g.rotateY(yaw);
  g.translate(0, s / 2, 0);
  return g;
}

// ---------------------------------------------------------------- lathe helpers

type Prof = [number, number][];
const lathe = (pts: Prof, seg = 40) => new LatheGeometry(pts.map(([r, y]) => new Vector2(Math.max(0, r), y)), seg);

/** The liquid inside a lathe-profile bottle: wall inset, cut flat at the fill line. */
function liquidProfile(outer: Prof, fill: number, wall = 0.0016): Prof {
  const out: Prof = [];
  const inner = outer.map(([r, y]) => [Math.max(0, r - wall), y + wall] as [number, number]);
  for (let i = 0; i < inner.length; i++) {
    const [r, y] = inner[i];
    if (y <= fill) {
      out.push([r, y]);
      continue;
    }
    const [r0, y0] = inner[i - 1];
    out.push([r0 + ((r - r0) * (fill - y0)) / (y - y0), fill]);
    break;
  }
  out.push([0, fill]);
  return out;
}

interface PotionSpec { prof: Prof; fill: number; glass: string; liquid: string; glow: number; label?: number; labelY?: number; labelH?: number; wax?: boolean }

function addPotion(b: Batch, m: Mats, s: PotionSpec, at: Matrix4, waxMat: Material): void {
  b.add(m.glass, lathe(s.prof), at, new Color(s.glass));
  const liq = withFloat(lathe(liquidProfile(s.prof, s.fill), 32), 'aGlow', s.glow);
  b.add(m.liquid, liq, at, new Color(s.liquid));
  const top = s.prof[s.prof.length - 1];
  const neck = s.prof[s.prof.length - 3][0];
  const cork = new CylinderGeometry(neck + 0.0006, neck - 0.0006, 0.017, 20);
  cork.translate(0, top[1] - 0.002, 0);
  b.add(s.wax ? waxMat : m.cork, cork, at);
  if (s.wax) {
    const drip = new CylinderGeometry(neck + 0.0022, neck + 0.0026, 0.012, 20);
    drip.translate(0, top[1] - 0.006, 0);
    b.add(waxMat, drip, at);
  } else {
    const twine = new TorusGeometry(neck + 0.0004, 0.0008, 6, 28);
    twine.rotateX(Math.PI / 2);
    twine.translate(0, top[1] - 0.012, 0);
    b.add(m.cork, twine, at);
  }
  if (s.label !== undefined) {
    // Radius of the body at the label height.
    const ly = s.labelY ?? 0;
    let R = 0;
    for (let i = 1; i < s.prof.length; i++) {
      const [r0, y0] = s.prof[i - 1];
      const [r1, y1] = s.prof[i];
      if ((ly - y0) * (ly - y1) <= 0 && y1 !== y0) R = Math.max(R, r0 + ((r1 - r0) * (ly - y0)) / (y1 - y0));
    }
    const lh = s.labelH ?? 0.026;
    const lab = new CylinderGeometry(R + 0.0004, R + 0.0004, lh, 18, 1, true, -0.85, 1.7);
    lab.translate(0, s.labelY ?? 0, 0);
    const k = s.label;
    remapUV(lab, region(512 + (k % 2) * 256, Math.floor(k / 2) * 170, 256, 160));
    b.add(m.print, lab, at);
  }
}

// ---------------------------------------------------------------- wood helpers

function board(b: Batch, m: Mats, size: V3, pos: V3, at: Matrix4, seed: number, grain?: 'x' | 'y' | 'z', tint = '#ffffff'): void {
  const { sides, ends } = woodBoard(size[0], size[1], size[2], { grain, seed, tint });
  const t = mul(at, mtx(pos));
  b.add(m.wood, sides, t);
  b.add(m.woodEnd, ends, t);
}

// ---------------------------------------------------------------- props

/** Walnut dice tower with crenellations, a brass d20 badge, and a felt-lined tray. Origin: tower centre on the shelf. */
function diceTower(b: Batch, m: Mats, at: Matrix4, dice: { d20b: Material; d6: Material }): void {
  const TW = 0.066;
  const TD = 0.06;
  const TH = 0.165;
  const th = 0.006;
  const MOUTH = 0.05;
  for (const s of [-1, 1]) board(b, m, [th, TH, TD], [s * (TW / 2 - th / 2), TH / 2, 0], at, 41 + s, 'y');
  board(b, m, [TW - th * 2, TH, th], [0, TH / 2, -TD / 2 + th / 2], at, 44, 'y');
  board(b, m, [TW - th * 2, TH - MOUTH, th], [0, MOUTH + (TH - MOUTH) / 2, TD / 2 - th / 2], at, 45, 'y');
  // Crenellations.
  for (const x of [-0.022, 0, 0.022]) {
    for (const z of [TD / 2 - th / 2, -TD / 2 + th / 2]) board(b, m, [0.012, 0.011, th], [x, TH + 0.0055, z], at, 50, 'x');
  }
  for (const s of [-1, 1]) board(b, m, [th, 0.011, 0.014], [s * (TW / 2 - th / 2), TH + 0.0055, 0], at, 52, 'z');
  // Inner baffle seen through the mouth, and dark felt on its floor.
  const ramp = new PlaneGeometry(TW - th * 2, 0.06);
  ramp.rotateX(-Math.PI / 2 + 0.55);
  ramp.translate(0, 0.03, -0.004);
  b.add(m.felt, ramp, at);
  // Brass trim and badge.
  const trim = new BoxGeometry(TW + 0.002, 0.004, 0.0016);
  trim.translate(0, TH - 0.018, TD / 2 + 0.0006);
  b.add(m.brass, trim, at);
  const trim2 = new BoxGeometry(TW + 0.002, 0.003, 0.0016);
  trim2.translate(0, MOUTH + 0.003, TD / 2 + 0.0006);
  b.add(m.brass, trim2, at);
  const badge = new CylinderGeometry(0.011, 0.011, 0.002, 6);
  badge.rotateX(Math.PI / 2);
  badge.rotateZ(Math.PI / 6);
  badge.translate(0, 0.105, TD / 2 + 0.001);
  b.add(m.brass, badge, at);
  const badgeIn = new CylinderGeometry(0.0062, 0.0062, 0.0024, 3);
  badgeIn.rotateX(Math.PI / 2);
  badgeIn.translate(0, 0.104, TD / 2 + 0.0012);
  b.add(m.dark, badgeIn, at);
  // Tray.
  const TL = 0.075;
  const tz = TD / 2 + TL / 2 - 0.004;
  board(b, m, [TW, 0.005, TL], [0, 0.0025, tz], at, 60, 'z');
  for (const s of [-1, 1]) board(b, m, [th, 0.016, TL], [s * (TW / 2 - th / 2), 0.008, tz], at, 61 + s, 'z');
  board(b, m, [TW, 0.016, th], [0, 0.008, tz + TL / 2 - th / 2], at, 64, 'x');
  const felt = new PlaneGeometry(TW - th * 2, TL - th);
  felt.rotateX(-Math.PI / 2);
  felt.translate(0, 0.0052, tz - th / 2);
  b.add(m.felt, felt, at);
  b.add(dice.d20b, d20Geo(0.0095, 0.6), mul(at, mtx([-0.01, 0.0052, tz + 0.008])));
  b.add(dice.d6, d6Geo(0.012, 0.4), mul(at, mtx([0.013, 0.0052, tz - 0.01], [0.0, 0, 0])));
}

/** Little walnut chest, brass-strapped, lid ajar on a glint of coins. Origin: bottom centre, front +z. */
function treasureChest(b: Batch, m: Mats, at: Matrix4): void {
  const W = 0.09;
  const H = 0.042;
  const D = 0.056;
  const R = D / 2;
  board(b, m, [W, H, D], [0, H / 2, 0], at, 71, 'x', '#d8c0a8');
  // Lid: half cylinder plus its flat underside, hinged at the back.
  const lidAt = mul(at, mtx([0, H, -R]), mtx([0, 0, 0], [-0.32, 0, 0]), mtx([0, 0, R]));
  const dome = new CylinderGeometry(R, R, W, 24, 1, false, 0, Math.PI);
  dome.rotateZ(Math.PI / 2);
  b.add(m.wood, woodify(dome, '#d0b8a0', [Math.PI * R, W], true), lidAt);
  board(b, m, [W, 0.003, D], [0, 0.0015, 0], lidAt, 72, 'x', '#a89078');
  // Straps over the lid and down the body.
  for (const x of [-0.03, 0.03]) {
    const strap = new CylinderGeometry(R + 0.0008, R + 0.0008, 0.008, 24, 1, true, 0, Math.PI);
    strap.rotateZ(Math.PI / 2);
    strap.translate(x, 0, 0);
    b.add(m.brass, strap, lidAt);
    for (const z of [D / 2 + 0.0005, -D / 2 - 0.0005]) {
      const s = new BoxGeometry(0.008, H, 0.001);
      s.translate(x, H / 2, z);
      b.add(m.brass, s, at);
    }
  }
  // Lock plate on the body and the hasp hanging off the lid front.
  const plate = new BoxGeometry(0.016, 0.017, 0.0016);
  plate.translate(0, H - 0.011, D / 2 + 0.0008);
  b.add(m.brass, plate, at);
  const hole = new BoxGeometry(0.0022, 0.005, 0.001);
  hole.translate(0, H - 0.012, D / 2 + 0.0017);
  b.add(m.dark, hole, at);
  const hasp = new BoxGeometry(0.008, 0.013, 0.0014);
  hasp.translate(0, -0.004, D / 2 + 0.0012);
  b.add(m.brass, hasp, lidAt);
  // Corner brackets.
  for (const sx of [-1, 1]) {
    for (const sy of [0, 1]) {
      const br = new BoxGeometry(0.009, 0.009, 0.0012);
      br.translate(sx * (W / 2 - 0.0045), sy ? H - 0.0045 : 0.0045, D / 2 + 0.0006);
      b.add(m.brass, br, at);
    }
  }
  // Coins mounded inside, a couple spilled in front, and a ruby.
  const r = rng(33);
  const coin = new CylinderGeometry(0.0062, 0.0062, 0.0013, 18);
  for (let i = 0; i < 16; i++) {
    const cx0 = (r() - 0.5) * 0.07;
    const cz = (r() - 0.5) * 0.036;
    const cy = H + 0.001 + (1 - Math.abs(cx0) / 0.04) * 0.006 * r();
    b.add(m.gold, coin, mul(at, mtx([cx0, cy, cz], [(r() - 0.5) * 0.9, r() * 3, (r() - 0.5) * 0.9])));
  }
  for (const [x, z, tilt] of [[0.032, D / 2 + 0.014, 0], [0.045, D / 2 + 0.006, 0.3], [-0.038, D / 2 + 0.012, 0]] as V3[]) {
    b.add(m.gold, coin, mul(at, mtx([x, 0.0007 + tilt * 0.01, z], [0, 0, tilt])));
  }
  const ruby = new IcosahedronGeometry(0.0055, 0);
  b.add(new MeshPhysicalMaterial({ color: '#a0101e', roughness: 0.08, metalness: 0.1, clearcoat: 1, emissive: '#300004', flatShading: true }), ruby, mul(at, mtx([0.012, H + 0.006, 0.006], [0.3, 0.5, 0.2])));
}

/** Amethyst cluster on a grey matrix stone. Origin: bottom centre. */
function amethyst(b: Batch, crystal: Material, rock: Material, at: Matrix4): void {
  const stone = new IcosahedronGeometry(0.02, 1);
  const n = noiseField(71, 32);
  const sp = stone.attributes.position;
  for (let i = 0; i < sp.count; i++) {
    const x = sp.getX(i);
    const y = sp.getY(i);
    const z = sp.getZ(i);
    const k = 0.8 + n(x * 200 + 5, y * 200 + z * 150) * 0.4;
    sp.setXYZ(i, x * k * 1.25, Math.max(-0.006, y * k * 0.55), z * k);
  }
  stone.computeVertexNormals();
  b.add(rock, stone, mul(at, mtx([0, 0.007, 0])));
  const r = rng(8);
  const spikes: [number, number, number, number, number][] = [
    [0, 0, 0.044, 0.0058, 0.05], [0.011, 0.004, 0.032, 0.0046, -0.4], [-0.011, 0.003, 0.036, 0.005, 0.42], [0.004, -0.01, 0.026, 0.004, 0.35],
    [-0.006, 0.011, 0.024, 0.004, -0.3], [0.017, -0.004, 0.018, 0.0032, -0.8], [-0.018, -0.006, 0.02, 0.0034, 0.75],
    [0.007, 0.012, 0.016, 0.003, -0.6], [-0.014, 0.01, 0.014, 0.0028, 0.9], [0.015, 0.009, 0.013, 0.0026, -1.0], [-0.003, -0.016, 0.015, 0.003, 0.6],
  ];
  const deep = new Color('#2a0c48');
  const mid = new Color('#8a4ed0');
  const tipC = new Color('#efe2ff');
  const shade = (geo: BufferGeometry, h: number, total: number) => {
    const p = geo.attributes.position;
    const cols = new Float32Array(p.count * 3);
    const c = new Color();
    for (let i = 0; i < p.count; i++) {
      const k = clamp01((p.getY(i) + h) / total);
      if (k < 0.6) c.copy(deep).lerp(mid, k / 0.6);
      else c.copy(mid).lerp(tipC, (k - 0.6) / 0.4);
      cols.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new BufferAttribute(cols, 3));
    return geo;
  };
  for (const [x, z, h, rr, lean] of spikes) {
    const prism = new CylinderGeometry(rr, rr * 1.08, h, 6, 1);
    prism.translate(0, h / 2, 0);
    shade(prism, 0, h + rr * 1.9);
    const tip = new ConeGeometry(rr, rr * 1.9, 6);
    tip.translate(0, h + rr * 0.95, 0);
    shade(tip, 0, h + rr * 1.9);
    const t = mul(at, mtx([x, 0.009, z], [lean * 0.5 * (z > 0 ? 1 : -1), r() * 3, lean]));
    b.add(crystal, prism, t);
    b.add(crystal, tip, t);
  }
}

const HOUSES = [
  { w: 0.036, hb: 0.112, gable: 'step' },
  { w: 0.042, hb: 0.13, gable: 'bell' },
  { w: 0.034, hb: 0.118, gable: 'neck' },
];
const HOUSE_H = 0.18; // facade texture height in metres

/** Three Amsterdam canal houses (step, bell and neck gables) on a walnut plinth. Origin: bottom centre, front +z. */
function canalHouses(b: Batch, m: Mats, facade: Material, at: Matrix4): void {
  const D = 0.034;
  const houses = HOUSES;
  const total = houses.reduce((s, h) => s + h.w, 0);
  board(b, m, [total + 0.012, 0.008, D + 0.012], [0, 0.004, 0], at, 81, 'x');
  let x = -total / 2;
  houses.forEach((h, i) => {
    const s = new Shape();
    const w2 = h.w / 2;
    const top = h.hb + 0.04;
    s.moveTo(-w2, 0);
    s.lineTo(w2, 0);
    s.lineTo(w2, h.hb);
    if (h.gable === 'step') {
      const st = 0.0085;
      for (let k = 0; k < 3; k++) {
        const xo = w2 - (k + 1) * 0.0048;
        s.lineTo(w2 - k * 0.0048, h.hb + (k + 1) * st);
        s.lineTo(xo, h.hb + (k + 1) * st);
      }
      s.lineTo(w2 - 3 * 0.0048, top - 0.006);
      s.lineTo(0, top);
      s.lineTo(-w2 + 3 * 0.0048, top - 0.006);
      for (let k = 2; k >= 0; k--) {
        s.lineTo(-w2 + (k + 1) * 0.0048, h.hb + (k + 1) * st);
        s.lineTo(-w2 + k * 0.0048, h.hb + (k + 1) * st);
      }
    } else if (h.gable === 'bell') {
      s.bezierCurveTo(w2, h.hb + 0.02, w2 * 0.35, h.hb + 0.015, w2 * 0.4, top - 0.008);
      s.quadraticCurveTo(0, top + 0.004, -w2 * 0.4, top - 0.008);
      s.bezierCurveTo(-w2 * 0.35, h.hb + 0.015, -w2, h.hb + 0.02, -w2, h.hb);
    } else {
      s.lineTo(w2 * 0.45, h.hb + 0.006);
      s.lineTo(w2 * 0.45, top - 0.01);
      s.lineTo(0, top);
      s.lineTo(-w2 * 0.45, top - 0.01);
      s.lineTo(-w2 * 0.45, h.hb + 0.006);
    }
    s.lineTo(-w2, h.hb);
    s.lineTo(-w2, 0);
    const g = new ExtrudeGeometry(s, { depth: D, bevelEnabled: false, curveSegments: 10 });
    g.translate(0, 0, -D / 2);
    const pos = g.attributes.position;
    const nrm = g.attributes.normal;
    const H = HOUSE_H;
    remapUV(g, (_u, _v, k) => {
      const px = pos.getX(k);
      const py = pos.getY(k);
      const u = Math.abs(nrm.getZ(k)) > 0.9 ? (px + w2) / h.w : 0.04 + (pos.getZ(k) / D + 0.5) * 0.06;
      return [(i + 0.02 + u * 0.96) / 3, py / H];
    });
    b.add(facade, g, mul(at, mtx([x + w2, 0.008, 0])));
    // White cornice under the gable.
    const corn = new BoxGeometry(h.w + 0.002, 0.003, D + 0.002);
    corn.translate(x + w2, 0.008 + h.hb, 0);
    b.add(m.print, remapUV(corn, () => [0.25, 0.47]), at);
    x += h.w;
  });
}

/** Facade atlas for the canal houses: brick, white sashes, a few windows lit from inside. */
function facadeMaterial(): MeshStandardMaterial {
  const CW = 128;
  const H = 768;
  const [c, x] = canvas(CW * 3, H);
  const [e, ex] = canvas(CW * 3, H);
  ex.fillStyle = '#000';
  ex.fillRect(0, 0, CW * 3, H);
  const bricks = ['#4e2a1e', '#7a3826', '#1c1c20'];
  const doors = ['#1e3a24', '#5a1612', '#203048'];
  const r = rng(19);
  const lit = [[1, 0, 1, 0, 0, 1], [0, 1, 1, 0, 1, 0, 1], [1, 0, 0, 1, 1, 0]];
  for (let i = 0; i < 3; i++) {
    const x0 = i * CW;
    x.fillStyle = bricks[i];
    x.fillRect(x0, 0, CW, H);
    if (i < 2) {
      for (let y = 0; y < H; y += 6) {
        x.fillStyle = 'rgba(200,180,160,0.18)';
        x.fillRect(x0, y, CW, 1);
        for (let bx = ((y / 6) % 2) * 6; bx < CW; bx += 12) x.fillRect(x0 + bx, y, 1, 6);
      }
    }
    // Stone plinth with a door and steps; then floors of tall sash windows.
    x.fillStyle = '#6a645c';
    x.fillRect(x0, H - 70, CW, 70);
    const dx = i === 1 ? 74 : 16;
    x.fillStyle = '#e8e4da';
    x.fillRect(x0 + dx - 4, H - 170, 42, 134);
    x.fillStyle = doors[i];
    x.fillRect(x0 + dx, H - 160, 34, 124);
    x.fillStyle = '#c8a040';
    x.fillRect(x0 + dx + 26, H - 100, 4, 4);
    const bodyTop = (1 - HOUSES[i].hb / HOUSE_H) * H;
    const winW = i === 1 ? 30 : 32;
    const cols = i === 1 ? 3 : 2;
    let li = 0;
    for (let f = 0; ; f++) {
      const wh = f === 0 ? 78 : 86 - f * 6;
      const wy = f === 0 ? H - 172 : H - 300 - (f - 1) * 112;
      if (wy < bodyTop + 14) break;
      for (let k = 0; k < cols; k++) {
        const wx = x0 + 14 + k * ((CW - 28 - winW) / (cols - 1));
        if (f === 0 && wx + winW > x0 + dx - 8 && wx < x0 + dx + 42) continue;
        x.fillStyle = '#efece4';
        x.fillRect(wx - 4, wy - 4, winW + 8, wh + 8);
        const on = lit[i][li++ % lit[i].length] === 1;
        x.fillStyle = on ? '#f2b860' : '#1a2430';
        x.fillRect(wx, wy, winW, wh);
        if (on) {
          ex.fillStyle = `rgb(${200 + r() * 55},${120 + r() * 40},50)`;
          ex.fillRect(wx, wy, winW, wh);
        } else {
          x.fillStyle = 'rgba(160,190,220,0.25)';
          x.fillRect(wx, wy, winW, wh * 0.35);
        }
        x.fillStyle = '#efece4';
        x.fillRect(wx, wy + wh / 2 - 2, winW, 4);
        x.fillRect(wx + winW / 2 - 1.5, wy, 3, wh);
        ex.fillStyle = '#000';
        ex.fillRect(wx, wy + wh / 2 - 2, winW, 4);
        ex.fillRect(wx + winW / 2 - 1.5, wy, 3, wh);
      }
    }
    // Attic hatch and hoist beam up in the gable.
    const hy = (1 - (HOUSES[i].hb + 0.02) / HOUSE_H) * H - 23;
    x.fillStyle = '#efece4';
    x.fillRect(x0 + CW / 2 - 14, hy, 28, 46);
    x.fillStyle = '#2a1e16';
    x.fillRect(x0 + CW / 2 - 10, hy + 4, 20, 38);
    x.fillStyle = '#3a2a1c';
    x.fillRect(x0 + CW / 2 - 4, hy - 26, 8, 20);
  }
  return new MeshStandardMaterial({ map: texOf(c), emissiveMap: texOf(e), emissive: '#ffb060', emissiveIntensity: 1.4, roughness: 0.55 });
}

/** Cassette in its clear case, lying flat with the J-card spine to the room. Origin: bottom centre. */
function cassette(b: Batch, m: Mats, k: number, at: Matrix4): void {
  const L = 0.109;
  const T = 0.017;
  const D = 0.069;
  const card = new BoxGeometry(L - 0.002, T - 0.0015, D - 0.002);
  card.translate(0, T / 2, 0);
  const y0 = k * 170;
  const front = region(0, y0, 268, 170);
  const spine = region(280, y0 + 10, 232, 36);
  const shell = region(290, y0 + 70, 200, 80);
  remapUV(card, (u, v, i) => {
    const face = Math.floor(i / 4); // +x -x +y -y +z -z
    return face === 2 ? front(u, v) : face === 4 ? spine(u, v) : shell(u, v);
  });
  b.add(m.print, card, at);
  const caseG = new BoxGeometry(L, T, D);
  caseG.translate(0, T / 2, 0);
  b.add(m.glass, caseG, at, new Color('#ffffff'));
}

/** A retro game cartridge standing on its edge, label to +z. Origin: bottom centre. */
function cartridge(b: Batch, m: Mats, k: number, at: Matrix4): void {
  const W = 0.106;
  const H = 0.078;
  const T = 0.019;
  const body = new RoundedBoxGeometry(W, H, T, 2, 0.0035);
  body.translate(0, H / 2, 0);
  b.add(m.plastic, body, at);
  // Recessed label well and the label.
  const label = new PlaneGeometry(0.084, 0.0595);
  label.translate(0, H / 2 + 0.003, T / 2 + 0.0004);
  remapUV(label, region(0, 512 + k * 256, 358, 254));
  b.add(m.print, label, at);
  // Grip ridges on the shoulders.
  for (const s of [-1, 1]) {
    for (let r = 0; r < 6; r++) {
      const ridge = new BoxGeometry(0.0022, 0.0016, T + 0.001);
      ridge.translate(s * (W / 2 - 0.004 - r * 0.0034), H - 0.004, 0);
      b.add(m.plastic, ridge, at);
    }
  }
}

/** Small walnut frame on an easel back, leaning a little. Origin: bottom centre, picture to +z. */
function photoFrame(b: Batch, m: Mats, at: Matrix4): void {
  const W = 0.082;
  const H = 0.106;
  const F = 0.011;
  const T = 0.012;
  const lean = mul(at, mtx([0, 0, 0], [-0.13, 0, 0]));
  board(b, m, [W, F, T], [0, F / 2, 0], lean, 91, 'x', '#b89880');
  board(b, m, [W, F, T], [0, H - F / 2, 0], lean, 92, 'x', '#b89880');
  for (const s of [-1, 1]) board(b, m, [F, H - F * 2, T], [s * (W / 2 - F / 2), H / 2, 0], lean, 93 + s, 'y', '#b89880');
  const pic = new PlaneGeometry(W - F * 2 + 0.002, H - F * 2 + 0.002);
  pic.translate(0, H / 2, T / 2 - 0.004);
  remapUV(pic, region(512, 512, 384, 512));
  b.add(m.print, pic, lean);
  const glass = new PlaneGeometry(W - F * 2, H - F * 2);
  glass.translate(0, H / 2, T / 2 - 0.002);
  b.add(m.glass, glass, lean, new Color('#ffffff'));
  const back = new BoxGeometry(W - 0.004, H - 0.004, 0.003);
  back.translate(0, H / 2, -T / 2 + 0.0015);
  b.add(m.dark, back, lean);
  const leg = new BoxGeometry(0.016, H * 0.82, 0.004);
  leg.translate(0, -H * 0.41, 0);
  b.add(m.dark, leg, mul(lean, mtx([0, H * 0.86, -T / 2 - 0.002], [0.42, 0, 0])));
}

/** Hourglass: walnut ends, three brass posts, a glass double bulb with red sand. Origin: bottom centre. */
function hourglass(b: Batch, m: Mats, at: Matrix4): void {
  const H = 0.1;
  const R = 0.026;
  const T = 0.007;
  for (const y of [T / 2, H - T / 2]) {
    const disc = new CylinderGeometry(R, R, T, 28);
    disc.translate(0, y, 0);
    b.add(m.wood, woodify(disc, '#c8a890', [Math.PI * 2 * R, T]), at);
  }
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + 0.4;
    const post = new CylinderGeometry(0.0022, 0.0022, H - T * 2, 10);
    post.translate(Math.cos(a) * (R - 0.005), H / 2, Math.sin(a) * (R - 0.005));
    b.add(m.brass, post, at);
  }
  const gh = H - T * 2;
  const bulb: Prof = [];
  for (let k = 0; k <= 16; k++) {
    const t = k / 16;
    const w = Math.sin(Math.PI * t * 2 - Math.PI / 2) * 0.5 + 0.5; // 0 at ends and neck, 1 mid-bulb
    bulb.push([0.003 + (R - 0.0085) * Math.pow(w, 0.6) * (t > 0.02 && t < 0.98 ? 1 : 0.6), T + t * gh]);
  }
  b.add(m.glass, lathe(bulb, 28), at, new Color('#f0f0ff'));
  const sand = new MeshStandardMaterial({ color: '#b04a2a', roughness: 0.95 });
  const lower: Prof = [[0, T + 0.001], [R - 0.011, T + 0.001], [R - 0.012, T + 0.012], [0.004, T + 0.026], [0, T + 0.028]];
  b.add(sand, lathe(lower, 24), at);
  const upper: Prof = [[0, T + gh * 0.5 + 0.003], [0.008, T + gh * 0.58], [0.0, T + gh * 0.6]];
  b.add(sand, lathe(upper, 24), at);
  const stream = new CylinderGeometry(0.0005, 0.0005, gh * 0.5 - 0.026, 5);
  stream.translate(0, T + 0.026 + (gh * 0.5 - 0.026) / 2, 0);
  b.add(sand, stream, at);
}

/** Small framed print with a cream mat, hung flat on the wall. Origin: frame centre, picture to +z. */
function hungFrame(b: Batch, m: Mats, at: Matrix4, W: number, H: number, pic: (u: number, v: number) => [number, number]): void {
  const F = 0.009;
  const T = 0.01;
  const tint = '#8a6a58';
  board(b, m, [W, F, T], [0, -H / 2 + F / 2, 0], at, 101, 'x', tint);
  board(b, m, [W, F, T], [0, H / 2 - F / 2, 0], at, 102, 'x', tint);
  for (const s of [-1, 1]) board(b, m, [F, H - F * 2, T], [s * (W / 2 - F / 2), 0, 0], at, 103 + s, 'y', tint);
  const mat = new PlaneGeometry(W - F * 2 + 0.001, H - F * 2 + 0.001);
  mat.translate(0, 0, T / 2 - 0.003);
  b.add(m.print, remapUV(mat, () => [960 / PA, 1 - 760 / PA]), at);
  const MW = 0.014;
  const p = new PlaneGeometry(W - F * 2 - MW * 2, H - F * 2 - MW * 2);
  p.translate(0, 0, T / 2 - 0.0025);
  b.add(m.print, remapUV(p, pic), at);
  const glass = new PlaneGeometry(W - F * 2, H - F * 2);
  glass.translate(0, 0, T / 2 - 0.001);
  b.add(m.glass, glass, at, new Color('#ffffff'));
}

/** Candle in an amber jar; flame and halo flicker on their own. Origin: bottom centre. */
function jarCandle(b: Batch, m: Mats, at: Matrix4, parent: Group): void {
  const jarGlass = glassMaterial(0.45);
  const R = 0.031;
  const HJ = 0.078;
  const jar: Prof = [[0, 0], [R - 0.003, 0], [R, 0.003], [R, HJ - 0.006], [R - 0.002, HJ - 0.002], [R - 0.0015, HJ], [R - 0.0045, HJ]];
  b.add(jarGlass, lathe(jar), at, new Color('#c07028'));
  // Wax: a slightly dished top, glowing from within near the flame.
  const WH = 0.05;
  const [ec, ex] = canvas(4, 128);
  const g = ex.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, '#000');
  g.addColorStop(0.55, '#3a1a06');
  g.addColorStop(0.85, '#ff9a40');
  g.addColorStop(1, '#ffd090');
  ex.fillStyle = g;
  ex.fillRect(0, 0, 4, 128);
  const waxMat = new MeshPhysicalMaterial({ color: '#e6cfa8', roughness: 0.5, sheen: 0.6, sheenColor: new Color('#ffd0a0'), emissive: '#ffffff', emissiveMap: texOf(ec), emissiveIntensity: 0.5 });
  const wr = R - 0.0028;
  const wax = lathe([[0, 0.002], [wr, 0.002], [wr, WH], [wr - 0.003, WH - 0.001], [wr * 0.5, WH - 0.004], [0, WH - 0.005]], 36);
  // Emissive map v: lathe v runs along the profile; push the glow toward the rim and top.
  remapUV(wax, (u, v) => [u, Math.min(1, v * 1.15)]);
  b.add(waxMat, wax, at);
  const wick = new CylinderGeometry(0.0008, 0.0009, 0.009, 6);
  wick.translate(0, WH - 0.001, 0);
  wick.rotateZ(0.12);
  b.add(m.dark, wick, at);
  // Flame: a teardrop with a hot core, additive.
  const [fc, fx] = canvas(8, 128);
  const fg = fx.createLinearGradient(0, 128, 0, 0);
  fg.addColorStop(0, 'rgba(60,90,255,0.7)');
  fg.addColorStop(0.12, 'rgba(255,240,200,1)');
  fg.addColorStop(0.5, 'rgba(255,190,90,1)');
  fg.addColorStop(1, 'rgba(255,90,20,0)');
  fx.fillStyle = fg;
  fx.fillRect(0, 0, 8, 128);
  const fpts: Prof = [];
  for (let k = 0; k <= 14; k++) {
    const t = k / 14;
    fpts.push([0.0032 * Math.sin(Math.PI * Math.pow(t, 0.62)) * (1 - t * 0.2), t * 0.019]);
  }
  const flame = new Mesh(lathe(fpts, 16), new MeshBasicMaterial({ map: texOf(fc), transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false, color: new Color(1.6, 1.4, 1.2) }));
  const base = new Vector3(0, WH + 0.0035, 0).applyMatrix4(at);
  flame.position.copy(base);
  flame.renderOrder = 3;
  // Halo and a warm pool of light on the shelf (cheaper than another real light).
  const [hc, hx] = canvas(64, 64);
  const hg = hx.createRadialGradient(32, 32, 0, 32, 32, 32);
  hg.addColorStop(0, 'rgba(255,200,130,1)');
  hg.addColorStop(0.25, 'rgba(255,150,60,0.35)');
  hg.addColorStop(1, 'rgba(255,120,40,0)');
  hx.fillStyle = hg;
  hx.fillRect(0, 0, 64, 64);
  const haloTex = texOf(hc);
  const halo = new Sprite(new SpriteMaterial({ map: haloTex, blending: AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.32, toneMapped: false }));
  halo.scale.setScalar(0.2);
  halo.position.copy(base).add(new Vector3(0, 0.008, 0));
  const pool = new Mesh(new PlaneGeometry(0.34, 0.24), new MeshBasicMaterial({ map: haloTex, blending: AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.22, toneMapped: false }));
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(base.x, base.y - WH - 0.0035 + 0.0012, base.z - 0.02);
  const wallGlow = new Mesh(new PlaneGeometry(0.42, 0.3), pool.material);
  wallGlow.position.set(base.x - 0.01, base.y + 0.03, ROOM.wallZ + 0.005);
  parent.add(flame, halo, pool, wallGlow);
  const hm = halo.material;
  const pm = pool.material as MeshBasicMaterial;
  flame.onBeforeRender = () => {
    const t = performance.now() / 1000;
    const f = 0.88 + 0.08 * Math.sin(t * 9.3) + 0.05 * Math.sin(t * 23.1 + 1.3) + 0.03 * Math.sin(t * 41.7);
    flame.scale.set(1 - (f - 1) * 0.5, f, 1 - (f - 1) * 0.5);
    flame.rotation.z = Math.sin(t * 2.1) * 0.06 + Math.sin(t * 5.3) * 0.03;
    flame.updateMatrixWorld();
    hm.opacity = 0.3 * f;
    pm.opacity = 0.2 * f;
  };
}

/** Glazed pot with ivy spilling over the shelf edge. Origin: pot bottom centre; front edge `edge` metres ahead. */
function trailingIvy(edge: number): Group {
  const g = new Group();
  const glaze = new MeshPhysicalMaterial({ color: '#284846', roughness: 0.28, clearcoat: 0.7, clearcoatRoughness: 0.2, sheen: 0.3, sheenColor: new Color('#6a9a90') });
  const pot = new Mesh(lathe([[0, 0.004], [0.022, 0.004], [0.024, 0.0], [0.027, 0.002], [0.034, 0.05], [0.0375, 0.057], [0.038, 0.061], [0.0355, 0.063], [0.033, 0.058], [0.03, 0.052]]), glaze);
  const foot = new Mesh(lathe([[0.022, 0], [0.026, 0], [0.028, 0.006], [0.0235, 0.007]], 32), new MeshStandardMaterial({ color: '#8a5a3a', roughness: 0.9 }));
  const soil = new Mesh(new CylinderGeometry(0.031, 0.031, 0.002, 24), new MeshStandardMaterial({ color: '#241812', roughness: 1 }));
  soil.position.y = 0.052;
  for (const mm of [pot, foot, soil]) {
    mm.castShadow = mm.receiveShadow = true;
    g.add(mm);
  }
  // Ivy built at 1/0.58 scale (its leaves are sized for walls), then shrunk to suit a small pot.
  const S = 0.58;
  const v = (x: number, y: number, z: number) => new Vector3(x / S, y / S, z / S);
  const e = edge + 0.012;
  const ivy = realIvy([
    [v(-0.004, 0.06, 0), v(0.0, 0.066, 0.03), v(0.004, 0.03, e), v(0.002, -0.06, e + 0.008), v(-0.006, -0.15, e + 0.006)],
    [v(0.014, 0.06, 0.004), v(0.028, 0.066, 0.034), v(0.036, 0.022, e), v(0.04, -0.05, e + 0.01)],
    [v(-0.018, 0.06, 0.004), v(-0.034, 0.062, 0.032), v(-0.04, 0.016, e), v(-0.038, -0.1, e + 0.008), v(-0.034, -0.2, e + 0.012), v(-0.03, -0.26, e + 0.008)],
    [v(0.0, 0.055, -0.006), v(0.006, 0.11, -0.01), v(0.02, 0.14, -0.02)],
      ], 42);
  ivy.scale.setScalar(S);
  g.add(ivy);
  g.name = 'shelf_ivy';
  return g;
}

// ---------------------------------------------------------------- arrangement

/**
 * Builds the dressing for both right-hand shelves in world space. The longship, snow globe and two leaning
 * prints placed in souvenirs.ts stay where they are; everything here fills the space around them.
 */
export function buildShelfDressing(): Group {
  const group = new Group();
  group.name = 'shelf_dressing';
  const yU = ROOM.shelfHigh;
  const yL = ROOM.shelfLow;
  const wz = ROOM.wallZ;
  const front = wz + ROOM.shelfDepth;
  const [, sx1] = ROOM.shelfRightX;

  const wood = oiledWood({ roughness: 0.95, bevel: 0.0012, wear: 0.0015, specularIntensity: 0.5 });
  const woodEnd = oiledWood({ endGrain: true, roughness: 1, bevel: 0.001, wear: 0.001, specularIntensity: 0.35 });
  const m: Mats = {
    leather: leatherMaterial(),
    pages: pagesMaterial(),
    wood,
    woodEnd,
    brass: new MeshPhysicalMaterial({ color: '#c49a4c', metalness: 1, roughness: 0.36, clearcoat: 0.2, clearcoatRoughness: 0.4 }),
    gold: new MeshPhysicalMaterial({ color: '#e0b050', metalness: 1, roughness: 0.26 }),
    glass: glassMaterial(),
    liquid: liquidMaterial(),
    cork: corkMaterial(),
    print: paperAtlas(),
    plastic: new MeshPhysicalMaterial({ color: '#3a393e', roughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.4 }),
    felt: new MeshStandardMaterial({ color: '#1c3426', roughness: 1 }),
    dark: new MeshStandardMaterial({ color: '#141010', roughness: 0.8 }),
  };
  const dice = dieMaterials();
  const crystal = new MeshPhysicalMaterial({
    color: '#ffffff', vertexColors: true, roughness: 0.08, transparent: true, opacity: 0.86, emissive: '#1e0838', emissiveIntensity: 0.5, clearcoat: 1,
    clearcoatRoughness: 0.05, iridescence: 0.4, specularIntensity: 1, flatShading: true,
  });
  const rock = new MeshStandardMaterial({ color: '#3e3a36', roughness: 0.95, flatShading: true });
  const wax = new MeshPhysicalMaterial({ color: '#7a0c14', roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.3 });
  const b = new Batch();
  const blobs: [number, number, number, number, number, number][] = []; // x, y, z, w, d, opacity
  const r = rng(2024);
  const book = (cell: number, t: number, h: number, d: number): Book => ({ cell, t, h, d, tint: 0.85 + r() * 0.25 });

  // ---------------- upper shelf
  // Trailing ivy in a glazed pot at the left, spilling over the edge.
  const ivyZ = front - 0.066;
  const ivy = trailingIvy(front - ivyZ);
  ivy.position.set(1.112, yU, ivyZ);
  ivy.rotation.y = 0.1;
  group.add(ivy);
  blobs.push([1.112, yU, ivyZ, 0.1, 0.1, 0.55]);

  // Mixtapes stacked in front of the longship's hull.
  [[1.27, -0.06], [1.274, 0.05], [1.268, -0.02]].forEach(([x, yaw], i) => {
    cassette(b, m, i, mtx([x, yU + i * 0.0172, front - 0.05 + (i === 1 ? 0.004 : 0)], [0, yaw, 0]));
  });
  blobs.push([1.27, yU, front - 0.05, 0.15, 0.1, 0.5]);

  // A d20 and two d6 spilled by the globe (clear of x 1.39, where the LED light below leaks up through the board).
  b.add(dice.d20a, d20Geo(0.0115, 0.3), mtx([1.447, yU, front - 0.034]));
  b.add(dice.d6, d6Geo(0.013, 0.5), mtx([1.414, yU, front - 0.07]));
  b.add(dice.d6, d6Geo(0.013, -0.3), mtx([1.466, yU, front - 0.07]));
  blobs.push([1.44, yU, front - 0.055, 0.1, 0.07, 0.45]);

  // Potions, crowding toward the dice tower.
  const potionsU: [PotionSpec, V3][] = [
    [{ prof: [[0, 0], [0.012, 0.001], [0.022, 0.008], [0.027, 0.022], [0.026, 0.036], [0.019, 0.048], [0.009, 0.056], [0.0075, 0.06], [0.0075, 0.078], [0.0095, 0.08], [0.0095, 0.083], [0.007, 0.084]], fill: 0.04, glass: '#d8f0e0', liquid: '#24d07a', glow: 0.55, wax: true }, [1.5, yU, front - 0.055]],
    [{ prof: [[0, 0], [0.016, 0], [0.018, 0.003], [0.018, 0.085], [0.015, 0.096], [0.008, 0.103], [0.008, 0.118], [0.0095, 0.12], [0.0095, 0.123], [0.0072, 0.124]], fill: 0.07, glass: '#a07040', liquid: '#a0101e', glow: 0.25, label: 1, labelY: 0.045, labelH: 0.032 }, [1.552, yU, front - 0.088]],
    [{ prof: [[0, 0], [0.019, 0], [0.022, 0.004], [0.023, 0.04], [0.019, 0.047], [0.015, 0.049], [0.015, 0.056], [0.0165, 0.058], [0.0165, 0.06], [0.014, 0.061]], fill: 0.034, glass: '#e8e8f4', liquid: '#6a2ad8', glow: 0.5, label: 2, labelY: 0.022, labelH: 0.022 }, [1.585, yU, front - 0.04]],
    [{ prof: [[0, 0], [0.009, 0], [0.011, 0.003], [0.011, 0.06], [0.008, 0.066], [0.006, 0.067], [0.006, 0.074], [0.0068, 0.0755], [0.005, 0.076]], fill: 0.05, glass: '#b0c8f0', liquid: '#2a9ae0', glow: 0.6 }, [1.612, yU, front - 0.065]],
  ];
  for (const [spec, p] of potionsU) {
    addPotion(b, m, spec, mtx(p, [0, r() * 3, 0]), wax);
    blobs.push([p[0], p[1], p[2], 0.07, 0.07, 0.45]);
  }

  // Dice tower against the wall.
  diceTower(b, m, mtx([1.665, yU, wz + 0.068], [0, -0.18, 0]), dice);
  blobs.push([1.665, yU, wz + 0.11, 0.1, 0.16, 0.5]);

  // A run of standing books to the right wall, the last one leaning back on its neighbour.
  let x = 1.712;
  let cell = 2;
  const wallX = ROOM.rightX - 0.004;
  while (x < wallX - 0.03) {
    const k = book(cell++ % NB, 0.024 + r() * 0.02, 0.2 + r() * 0.07, 0.13 + r() * 0.03);
    if (x + k.t > wallX) break;
    addBook(b, m, k, standingAt(x + k.t / 2, yU, wz + 0.006 + r() * 0.01, k, (r() - 0.5) * 0.04));
    x += k.t + 0.0015;
  }
  blobs.push([(1.712 + wallX) / 2, yU, wz + 0.08, wallX - 1.7, 0.17, 0.45]);

  // Behind the longship's stern: two books lying, an hourglass on them.
  const h1 = book(7, 0.036, 0.15, 0.11);
  const h2 = book(3, 0.03, 0.13, 0.1);
  addBook(b, m, h1, lyingAt(1.238, yU, wz + 0.07, h1, 0.04));
  addBook(b, m, h2, lyingAt(1.242, yU + h1.t, wz + 0.068, h2, -0.06));
  hourglass(b, m, mtx([1.246, yU + h1.t + h2.t, wz + 0.066]));
  // An Amsterdam etching hung at the back of the bay, over the globe.
  hungFrame(b, m, mtx([1.49, 1.925, wz + 0.006], [0, 0, 0.012]), 0.17, 0.125, region(776, 340, 240, 160));

  // Two folios lying in front, the skull on top.
  const f1 = book(0, 0.034, 0.2, 0.135);
  const f2 = book(5, 0.028, 0.175, 0.122);
  const fx = 1.818;
  const fz = front - 0.075;
  addBook(b, m, f1, lyingAt(fx, yU, fz, f1, 0.05));
  addBook(b, m, f2, lyingAt(fx + 0.006, yU + f1.t, fz + 0.004, f2, -0.07));
  blobs.push([fx, yU, fz, 0.24, 0.17, 0.55]);
  const sk = skull();
  sk.position.set(fx - 0.008, yU + f1.t + f2.t, fz + 0.006);
  sk.rotation.y = -0.5;
  group.add(sk);

  // ---------------- lower shelf
  // Stacked tomes at the left with the amethyst on top.
  const s1 = book(6, 0.032, 0.19, 0.13);
  const s2 = book(1, 0.026, 0.17, 0.12);
  const s3 = book(4, 0.022, 0.15, 0.11);
  const sx = 1.168;
  const sz = front - 0.085;
  addBook(b, m, s1, lyingAt(sx, yL, sz, s1, -0.04));
  addBook(b, m, s2, lyingAt(sx + 0.004, yL + s1.t, sz + 0.003, s2, 0.08));
  addBook(b, m, s3, lyingAt(sx - 0.002, yL + s1.t + s2.t, sz + 0.006, s3, -0.12));
  blobs.push([sx, yL, sz, 0.24, 0.17, 0.55]);
  amethyst(b, crystal, rock, mtx([sx + 0.01, yL + s1.t + s2.t + s3.t, sz + 0.01], [0, 0.4, 0]));

  // Treasure chest, angled to the room.
  treasureChest(b, m, mtx([1.29, yL, front - 0.07], [0, -0.28, 0]));
  blobs.push([1.29, yL, front - 0.07, 0.13, 0.09, 0.6]);

  // Candle in a jar between the prints.
  jarCandle(b, m, mtx([1.383, yL, front - 0.048]), group);
  blobs.push([1.383, yL, front - 0.048, 0.08, 0.08, 0.5]);

  // Two cartridges standing, the second just behind.
  cartridge(b, m, 0, mtx([1.462, yL, front - 0.07], [-0.08, -0.32, 0]));
  cartridge(b, m, 1, mtx([1.49, yL, front - 0.105], [-0.12, -0.12, 0]));
  blobs.push([1.47, yL, front - 0.085, 0.14, 0.08, 0.5]);
  b.add(dice.d20b, d20Geo(0.011, 1.1), mtx([1.515, yL, front - 0.03]));

  // Canal houses on their plinth.
  canalHouses(b, m, facadeMaterial(), mtx([1.6, yL, front - 0.1], [0, -0.22, 0]));
  blobs.push([1.6, yL, front - 0.1, 0.15, 0.07, 0.55]);

  // Apothecary jars.
  const potionsL: [PotionSpec, V3][] = [
    [{ prof: [[0, 0], [0.022, 0], [0.024, 0.004], [0.024, 0.1], [0.02, 0.108], [0.0125, 0.112], [0.0125, 0.12], [0.0145, 0.122], [0.0145, 0.125], [0.0115, 0.126]], fill: 0.075, glass: '#d8e8e0', liquid: '#9a4210', glow: 0.14, label: 3, labelY: 0.05, labelH: 0.036 }, [1.698, yL, front - 0.1]],
    [{ prof: [[0, 0], [0.015, 0], [0.017, 0.003], [0.017, 0.055], [0.013, 0.062], [0.0075, 0.065], [0.0075, 0.075], [0.009, 0.077], [0.009, 0.08], [0.0065, 0.081]], fill: 0.045, glass: '#c0e0c8', liquid: '#38c060', glow: 0.45, label: 0, labelY: 0.028, labelH: 0.026 }, [1.73, yL, front - 0.045]],
  ];
  for (const [spec, p] of potionsL) {
    addPotion(b, m, spec, mtx(p, [0, -0.3 + r() * 0.3, 0]), wax);
    blobs.push([p[0], p[1], p[2], 0.08, 0.08, 0.45]);
  }

  // Framed photo in front of the old books on the right.
  photoFrame(b, m, mtx([sx1 - 0.085, yL, front - 0.045], [0, -0.38, 0]));
  blobs.push([sx1 - 0.085, yL, front - 0.05, 0.12, 0.06, 0.45]);

  b.build(group);

  // Soft contact shadows, one merged mesh.
  const blobMat = new MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, vertexColors: true });
  const bg: BufferGeometry[] = blobs.map(([bx, by, bz, w, d, o]) => {
    const p = new PlaneGeometry(w, d).toNonIndexed();
    p.rotateX(-Math.PI / 2);
    p.translate(bx, by + 0.0012, bz);
    return withColor(p, new Color(o, o, o));
  });
  // Opacity per blob rides in the vertex colour; the texture alpha does the falloff.
  blobMat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vColor.r;\ndiffuseColor.rgb = vec3(0.0);');
  };
  const blobMesh = new Mesh(mergeGeometries(bg)!, blobMat);
  blobMesh.renderOrder = 1;
  blobMesh.name = 'shelf_contact';
  group.add(blobMesh);
  return group;
}
