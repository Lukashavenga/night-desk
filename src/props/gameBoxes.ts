import { CanvasTexture, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, SRGBColorSpace } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import neonViceUrl from '../../assets/games/neon-vice.jpg';
import impLordUrl from '../../assets/games/imp-lord.jpg';
import crownsUrl from '../../assets/games/crowns-legions.jpg';
import marigoldUrl from '../../assets/games/grim-marigold.jpg';

/**
 * Late-90s PC big-box games (original homage covers): printed cardboard with scuffed, whitened
 * edges, a titled spine and a darker back. Origin at the bottom centre of the box.
 */
export interface GameSpec { url: string; title: string; spine: string; ink: string; font: string }

export const GAMES: Record<'neonVice' | 'impLord' | 'crowns' | 'marigold', GameSpec> = {
  neonVice: { url: neonViceUrl, title: "NEON VICE '86", spine: '#2a1840', ink: '#ff8ad8', font: 'italic 900 64px Impact, "Arial Black", sans-serif' },
  impLord: { url: impLordUrl, title: 'IMP LORD', spine: '#1c120c', ink: '#e8a040', font: '900 70px Georgia, "Times New Roman", serif' },
  crowns: { url: crownsUrl, title: 'CROWNS & LEGIONS', spine: '#5a1414', ink: '#e8c878', font: '700 58px Georgia, "Times New Roman", serif' },
  marigold: { url: marigoldUrl, title: 'GRIM MARIGOLD', spine: '#0e2a2c', ink: '#f0a040', font: '700 60px "Trebuchet MS", "Gill Sans", sans-serif' },
};

const W = 0.19;
const H = 0.235;
const D = 0.05;

function scuff(ctx: CanvasRenderingContext2D, w: number, h: number, edge: number, amount: number): void {
  // Whitened cardboard along the edges and worn corners, plus a few creases.
  for (let i = 0; i < amount; i++) {
    const side = Math.floor(Math.random() * 4);
    const t = Math.random();
    const d = Math.pow(Math.random(), 3) * edge;
    const x = side === 0 ? t * w : side === 1 ? w - d : side === 2 ? t * w : d;
    const y = side === 0 ? d : side === 1 ? t * h : side === 2 ? h - d : t * h;
    ctx.fillStyle = `rgba(236,226,206,${0.15 + Math.random() * 0.45})`;
    ctx.fillRect(x, y, 1 + Math.random() * 3, 1 + Math.random() * 3);
  }
  for (const [cx, cy] of [[0, 0], [w, 0], [0, h], [w, h]]) {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, edge * 1.6);
    g.addColorStop(0, 'rgba(230,220,200,0.75)');
    g.addColorStop(1, 'rgba(230,220,200,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - edge * 2, cy - edge * 2, edge * 4, edge * 4);
  }
  ctx.strokeStyle = 'rgba(255,250,235,0.12)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    const y = Math.random() * h;
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(w * 0.3, y + (Math.random() - 0.5) * 30, w * 0.7, y + (Math.random() - 0.5) * 30, w, y + (Math.random() - 0.5) * 20);
    ctx.stroke();
  }
}

function coverTexture(spec: GameSpec, back = false): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 480;
  c.height = 640;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = spec.spine;
  ctx.fillRect(0, 0, c.width, c.height);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  const img = new Image();
  img.onload = () => {
    if (back) {
      // Back of the box: blurb blocks and "screenshots" cut from the cover art.
      ctx.fillStyle = spec.spine;
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.globalAlpha = 0.35;
      ctx.drawImage(img, 0, 0, c.width, c.height);
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(20, 20, c.width - 40, c.height - 40);
      for (let i = 0; i < 3; i++) {
        const sx = 40 + i * 140;
        ctx.drawImage(img, Math.random() * 200, 100 + Math.random() * 300, 160, 120, sx, 60, 120, 90);
        ctx.strokeStyle = spec.ink;
        ctx.strokeRect(sx, 60, 120, 90);
      }
      ctx.fillStyle = 'rgba(240,230,210,0.55)';
      for (let l = 0; l < 14; l++) ctx.fillRect(40, 190 + l * 22, 200 + Math.random() * 180, 8);
      ctx.fillStyle = spec.ink;
      ctx.font = spec.font.replace(/\d+px/, '34px');
      ctx.fillText(spec.title, 40, 540);
    } else ctx.drawImage(img, 0, 0, c.width, c.height);
    scuff(ctx, c.width, c.height, 14, 900);
    tex.needsUpdate = true;
  };
  img.src = spec.url;
  return tex;
}

function spineTexture(spec: GameSpec, w: number, h: number): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = Math.round(640 * (w / h)) || 640;
  c.height = 640;
  // Spine reads bottom-to-top on its long side: draw on a landscape canvas, then map.
  const L = document.createElement('canvas');
  L.width = 640;
  L.height = 136;
  const ctx = L.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, L.height);
  g.addColorStop(0, spec.spine);
  g.addColorStop(0.5, '#000000');
  g.addColorStop(1, spec.spine);
  ctx.fillStyle = spec.spine;
  ctx.fillRect(0, 0, L.width, L.height);
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, L.width, L.height);
  ctx.globalAlpha = 1;
  ctx.fillStyle = spec.ink;
  ctx.fillRect(0, 10, L.width, 4);
  ctx.fillRect(0, L.height - 14, L.width, 4);
  ctx.font = spec.font;
  let px = Number(/(\d+)px/.exec(spec.font)?.[1] ?? 60);
  while (ctx.measureText(spec.title).width > L.width - 150 && px > 20) {
    px -= 2;
    ctx.font = spec.font.replace(/\d+px/, `${px}px`);
  }
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 6;
  ctx.strokeStyle = 'rgba(0,0,0,0.8)';
  ctx.strokeText(spec.title, 30, L.height / 2 + 4);
  ctx.fillText(spec.title, 30, L.height / 2 + 4);
  // A generic "big box" badge: a little diamond with "PC CD-ROM".
  ctx.save();
  ctx.translate(L.width - 60, L.height / 2);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = spec.ink;
  ctx.fillRect(-26, -26, 52, 52);
  ctx.restore();
  ctx.fillStyle = spec.spine;
  ctx.font = '900 15px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('PC', L.width - 60, L.height / 2 - 6);
  ctx.fillText('CD', L.width - 60, L.height / 2 + 10);
  scuff(ctx, L.width, L.height, 6, 260);
  const tex = new CanvasTexture(L);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** One big box, standing upright. Front cover faces +z. */
export function gameBox(spec: GameSpec): Group {
  const g = new Group();
  const card = (map: CanvasTexture, rot = 0) => {
    map.center.set(0.5, 0.5);
    map.rotation = rot;
    return new MeshPhysicalMaterial({ map, roughness: 0.55, clearcoat: 0.35, clearcoatRoughness: 0.45 });
  };
  const spine = spineTexture(spec, D, H);
  const top = spineTexture(spec, D, W);
  const mats = [
    card(spine.clone(), Math.PI / 2), // +x: spine (reads bottom-to-top)
    card(spine, -Math.PI / 2), // -x: spine
    card(top, 0), // +y: top flap
    new MeshStandardMaterial({ color: spec.spine, roughness: 0.8 }), // -y
    card(coverTexture(spec)), // +z: front cover
    card(coverTexture(spec, true)), // -z: back
  ];
  const box = new Mesh(new RoundedBoxGeometry(W, H, D, 2, 0.0025), mats);
  box.position.y = H / 2;
  box.castShadow = true;
  box.receiveShadow = true;
  g.add(box);
  g.name = 'game_box';
  return g;
}

/** Big-box dimensions (metres). */
export const GAME_BOX = { w: W, h: H, d: D };
