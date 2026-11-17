import { CanvasTexture, LinearMipmapLinearFilter, SRGBColorSpace, NoColorSpace } from 'three';

export const ATLAS_COLS = 8;
export const ATLAS_ROWS = 2;
const CW = 256;
const CH = 512;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const BRICKS = ['#5e2c22', '#6e3626', '#43271f', '#7d4c33', '#2e2624', '#8b6b4b', '#4c3b37', '#6a4a3c', '#33302e', '#7a3a2a'];

/**
 * Canal-house facade atlas. `albedo` is the facade; `mask` R = window coverage, G = a random
 * value per window spread over its whole bay, so mip filtering never lights window edges.
 * Each cell is a facade normalised to its own width/height (front UV 0..1).
 */
export function buildFacadeAtlas(): { albedo: CanvasTexture; mask: CanvasTexture } {
  const a = document.createElement('canvas');
  const m = document.createElement('canvas');
  a.width = m.width = CW * ATLAS_COLS;
  a.height = m.height = CH * ATLAS_ROWS;
  const ac = a.getContext('2d')!;
  const mc = m.getContext('2d')!;
  mc.fillStyle = '#000';
  mc.fillRect(0, 0, m.width, m.height);

  for (let cell = 0; cell < ATLAS_COLS * ATLAS_ROWS; cell++) {
    const r = rng(cell * 7919 + 13);
    const ox = (cell % ATLAS_COLS) * CW;
    // Canvas y grows down; texture v grows up (flipY), so draw facades upright.
    const oy = Math.floor(cell / ATLAS_COLS) * CH;
    const brick = BRICKS[cell % BRICKS.length];
    ac.fillStyle = brick;
    ac.fillRect(ox, oy, CW, CH);
    // Brick courses and grime
    ac.globalAlpha = 0.18;
    ac.fillStyle = '#000';
    for (let y = 0; y < CH; y += 4) ac.fillRect(ox, oy + y, CW, 1);
    ac.globalAlpha = 1;
    for (let i = 0; i < 900; i++) {
      ac.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.08)';
      ac.fillRect(ox + r() * CW, oy + r() * CH, 3 + r() * 6, 2);
    }
    const painted = r() < 0.25; // some houses are painted (white/grey/black facades)
    if (painted) {
      ac.fillStyle = ['#d8d2c4', '#2a2a2c', '#9aa0a0', '#c9b48a'][Math.floor(r() * 4)];
      ac.fillRect(ox, oy, CW, CH);
    }

    // Layout: ground floor + 3..4 upper floors, 2..3 bays; top 22% reserved for the gable.
    const floors = 4 + (r() < 0.5 ? 1 : 0);
    const bays = r() < 0.6 ? 3 : 2;
    const bodyTop = CH * 0.22;
    const floorH = (CH - bodyTop) / floors;
    const bayW = CW / bays;
    const trim = '#e9e4d8';
    for (let f = 0; f < floors; f++) {
      const yTop = oy + bodyTop + f * floorH;
      const ground = f === floors - 1;
      // cornice line between floors
      ac.fillStyle = 'rgba(0,0,0,0.25)';
      ac.fillRect(ox, yTop + floorH - 3, CW, 3);
      for (let b = 0; b < bays; b++) {
        const w = bayW * (ground ? 0.62 : 0.5);
        const h = floorH * (ground ? 0.7 : 0.62);
        const x = ox + b * bayW + (bayW - w) / 2;
        const y = yTop + floorH * (ground ? 0.25 : 0.18);
        const v = 0.04 + r() * 0.96;
        const g = Math.round(v * 255);
        mc.fillStyle = `rgb(0,${g},0)`;
        mc.fillRect(ox + b * bayW, yTop, bayW, floorH);
        if (ground && b === Math.floor(bays / 2) && r() < 0.7) {
          // door
          ac.fillStyle = ['#1d3a2a', '#2a1c14', '#1a2238', '#5a1a14'][Math.floor(r() * 4)];
          ac.fillRect(x + w * 0.15, y, w * 0.7, h + floorH * 0.05);
          continue;
        }
        ac.fillStyle = trim;
        ac.fillRect(x - 4, y - 4, w + 8, h + 8);
        ac.fillStyle = '#20262c';
        ac.fillRect(x, y, w, h);
        // glazing bars
        ac.fillStyle = trim;
        ac.fillRect(x + w / 2 - 1.5, y, 3, h);
        ac.fillRect(x, y + h * 0.42, w, 3);
        mc.fillStyle = `rgb(255,${g},0)`;
        mc.fillRect(x, y, w, h);
        mc.fillStyle = `rgb(0,${g},0)`;
        mc.fillRect(x + w / 2 - 1.5, y, 3, h);
        mc.fillRect(x, y + h * 0.42, w, 3);
      }
    }
    // Gable window + hoist beam
    const gw = CW * 0.22;
    const gh = CH * 0.08;
    const gx = ox + (CW - gw) / 2;
    const gy = oy + CH * 0.09;
    ac.fillStyle = trim;
    ac.fillRect(gx - 3, gy - 3, gw + 6, gh + 6);
    ac.fillStyle = '#20262c';
    ac.fillRect(gx, gy, gw, gh);
    const gv = Math.round((0.04 + r() * 0.96) * 255);
    mc.fillStyle = `rgb(0,${gv},0)`;
    mc.fillRect(gx - 12, gy - 12, gw + 24, gh + 24);
    mc.fillStyle = `rgb(255,${gv},0)`;
    mc.fillRect(gx, gy, gw, gh);
    ac.fillStyle = '#2a1e16';
    ac.fillRect(ox + CW / 2 - 4, oy + CH * 0.035, 8, 22);
    // White gable edging
    ac.fillStyle = trim;
    ac.fillRect(ox, oy + bodyTop - 6, CW, 6);
  }

  const albedo = new CanvasTexture(a);
  albedo.colorSpace = SRGBColorSpace;
  albedo.minFilter = LinearMipmapLinearFilter;
  albedo.anisotropy = 4;
  const mask = new CanvasTexture(m);
  mask.colorSpace = NoColorSpace;
  return { albedo, mask };
}
