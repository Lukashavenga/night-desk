import { BoxGeometry, CanvasTexture, DoubleSide, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import { noGlint } from '../render/glow';
import { applyPbr } from '../render/texTools';

/** Aged print stock: warm paper, yellowed toward the edges, fold creases and a caption under the picture. */
function posterPaper(w: number, h: number, caption: string, artBottom: number): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = Math.round((512 * h) / w);
  const x = c.getContext('2d')!;
  const W = c.width;
  const H = c.height;
  x.fillStyle = '#d9cbaa';
  x.fillRect(0, 0, W, H);
  const edge = x.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.4, W / 2, H / 2, Math.max(W, H) * 0.66);
  edge.addColorStop(0, 'rgba(120,84,40,0)');
  edge.addColorStop(1, 'rgba(120,84,40,0.42)');
  x.fillStyle = edge;
  x.fillRect(0, 0, W, H);
  let s = 7;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 1400; i++) {
    x.fillStyle = r() < 0.6 ? `rgba(96,70,40,${0.03 + r() * 0.07})` : `rgba(255,248,226,${0.04 + r() * 0.06})`;
    x.fillRect(r() * W, r() * H, 1 + r() * 2, 1 + r() * 2);
  }
  // Folded in four once: pale worn creases with a dark side.
  for (const [x0, y0, x1, y1] of [[W / 2, 0, W / 2, H], [0, H / 2, W, H / 2]]) {
    x.strokeStyle = 'rgba(90,64,34,0.35)';
    x.lineWidth = 3;
    x.beginPath();
    x.moveTo(x0, y0);
    x.lineTo(x1, y1);
    x.stroke();
    x.strokeStyle = 'rgba(255,250,232,0.4)';
    x.lineWidth = 1.2;
    x.beginPath();
    x.moveTo(x0 + 1.5, y0 + 1.5);
    x.lineTo(x1 + 1.5, y1 + 1.5);
    x.stroke();
  }
  const cy = H - (artBottom / h) * H * 0.5;
  x.fillStyle = '#7c1722';
  x.font = `bold ${Math.round(W * 0.075)}px "Yu Mincho", "MS Mincho", Georgia, serif`;
  x.textBaseline = 'middle';
  x.textAlign = 'left';
  x.fillText(caption, W * 0.2, cy);
  x.fillStyle = '#4a3a28';
  x.font = `${Math.round(W * 0.034)}px Georgia, serif`;
  x.textAlign = 'right';
  x.fillText('TOUR OF THE NORTH · 1987', W * 0.95, cy + 2);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * A paper poster taped to the wall: aged paper border with a caption, slight wave, curled bottom
 * corner, masking tape strips. `w` x `h` is the picture; the paper is a little larger.
 */
export function tapedPoster(url: string, w: number, h: number, caption = 'ONI'): Group {
  const g = new Group();
  const border = w * 0.06;
  const bottom = w * 0.16;
  const pw = w + border * 2;
  const ph = h + border + bottom;
  const cy = h / 2 + border - ph / 2; // paper centre relative to the picture centre
  /** A sheet lying `lift` proud of the paper, following its waves and its curled corner. */
  const sheet = (sw: number, sh: number, oy: number, lift: number) => {
    const geo = new PlaneGeometry(sw, sh, 24, 16);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) / pw + 0.5;
      const y = (p.getY(i) + oy - cy) / ph + 0.5;
      const wave = Math.sin(y * 9) * 0.0012 + Math.sin(x * 7 + 1) * 0.001;
      const curl = Math.max(0, (x - 0.78) / 0.22) * Math.max(0, (0.2 - y) / 0.2);
      p.setZ(i, 0.003 + wave + curl * curl * 0.03 + lift);
      p.setY(i, p.getY(i) + oy);
    }
    geo.computeVertexNormals();
    return geo;
  };
  const paper = new Mesh(sheet(pw, ph, cy, 0), new MeshStandardMaterial({ map: posterPaper(pw, ph, caption, bottom), roughness: 0.88, side: DoubleSide }));
  paper.castShadow = true;
  paper.receiveShadow = true;
  const mat = new MeshStandardMaterial({ roughness: 0.82 });
  applyPbr(mat, url, { normalStrength: 0.35, soften: 1, roughness: [0.7, 0.9] });
  const art = new Mesh(sheet(w, h, 0, 0.0008), mat);
  art.receiveShadow = true;
  g.add(paper, art);
  const tape = new MeshStandardMaterial({ color: '#e8dcbc', roughness: 0.7, transparent: true, opacity: 0.88 });
  const yT = cy + ph / 2 - 0.006;
  const yB = cy - ph / 2 + 0.008;
  for (const [x, y, r] of [[-pw / 2 + 0.006, yT, 0.7], [pw / 2 - 0.006, yT, -0.7], [-pw / 2 + 0.008, yB, -0.6]] as const) {
    const t = new Mesh(new PlaneGeometry(0.05, 0.016), tape);
    t.position.set(x, y, 0.0075);
    t.rotation.z = r;
    g.add(t);
  }
  g.name = 'poster';
  return g;
}

/** A small framed print leaning against the wall on a shelf. Origin at the bottom edge. */
export function leaningFrame(url: string, w: number, h: number, color = '#141014'): Group {
  const inner = new Group();
  const wood = new MeshPhysicalMaterial({ color, roughness: 0.4, clearcoat: 0.6 });
  const b = 0.014;
  for (const [pw, ph, x, y] of [[w, b, 0, h - b / 2], [w, b, 0, b / 2], [b, h, -w / 2 + b / 2, h / 2], [b, h, w / 2 - b / 2, h / 2]]) {
    const m = new Mesh(new BoxGeometry(pw, ph, 0.014), wood);
    m.position.set(x, y, 0);
    m.castShadow = true;
    inner.add(m);
  }
  const mat = new MeshStandardMaterial({ roughness: 0.6 });
  applyPbr(mat, url, { normalStrength: 0.6, roughness: [0.55, 0.8] });
  const art = new Mesh(new PlaneGeometry(w - b * 2, h - b * 2), mat);
  art.position.set(0, h / 2, 0.004);
  const glass = new Mesh(new PlaneGeometry(w - b * 2, h - b * 2), noGlint(new MeshPhysicalMaterial({ color: '#000', roughness: 0.05, transparent: true, opacity: 0.12, clearcoat: 1 })));
  glass.position.set(0, h / 2, 0.008);
  inner.add(art, glass);
  inner.rotation.x = -0.14; // lean back against the wall
  const g = new Group();
  g.add(inner);
  g.name = 'leaning_frame';
  return g;
}

export { framedArt, framedPrint } from './frames';
