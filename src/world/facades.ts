import { CanvasTexture, LinearMipmapLinearFilter, NoColorSpace, SRGBColorSpace } from 'three';

export const ATLAS_COLS = 8;
export const ATLAS_ROWS = 2;
const CW = 256;
const CH = 512;
/** Fraction of the facade height (from the top) occupied by the gable. Must match city.ts. */
export const GABLE_FRAC = 0.22;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Neutral brick; the city shader re-tints it per house (mask B) so 16 cells give many houses. */
const BASE = '#8c7f78';
const TRIM = '#ebe6da';
const GLASS = '#1a2127';
const DOORS = ['#1f3b2c', '#2b1a12', '#17213a', '#5c1a14', '#1a1a1c', '#3a2a1c'];
const SHUTTERS = ['#24422f', '#6b1f18', '#1d2a3a'];

/**
 * Canal-house facade atlas. `albedo` is the facade; `mask` R = window glass, G = a random value
 * per window spread over its whole bay (so mip filtering never lights window edges), B = brick
 * that the shader re-tints with the house colour. Each cell is one facade normalised to its own
 * width/height (front UV 0..1); the top GABLE_FRAC is the gable.
 */
export function buildFacadeAtlas(): { albedo: CanvasTexture; mask: CanvasTexture } {
  const a = document.createElement('canvas');
  const m = document.createElement('canvas');
  a.width = m.width = CW * ATLAS_COLS;
  a.height = m.height = CH * ATLAS_ROWS;
  const ac = a.getContext('2d')!;
  const mc = m.getContext('2d')!;

  for (let cell = 0; cell < ATLAS_COLS * ATLAS_ROWS; cell++) {
    const r = rng(cell * 7919 + 13);
    const ox = (cell % ATLAS_COLS) * CW;
    // Canvas y grows down; texture v grows up (flipY), so draw facades upright.
    const oy = Math.floor(cell / ATLAS_COLS) * CH;

    // --- Brick field -------------------------------------------------------------------------
    ac.fillStyle = BASE;
    ac.fillRect(ox, oy, CW, CH);
    mc.fillStyle = 'rgb(0,0,255)';
    mc.fillRect(ox, oy, CW, CH);
    for (let y = 0; y < CH; y += 3) {
      ac.fillStyle = 'rgba(255,240,225,0.13)';
      ac.fillRect(ox, oy + y, CW, 1);
      const shift = (y / 3) % 2 ? 3 : 0;
      for (let x = -shift; x < CW; x += 6) {
        const v = r();
        if (v < 0.45) continue;
        ac.fillStyle = v > 0.8 ? 'rgba(255,220,200,0.07)' : 'rgba(20,8,4,0.14)';
        ac.fillRect(ox + x, oy + y + 1, 5, 2);
        ac.fillStyle = 'rgba(255,240,225,0.10)';
        ac.fillRect(ox + x + 5, oy + y + 1, 1, 2);
      }
    }
    // Soot toward the street and a soft darkening under the gable edge.
    const g = ac.createLinearGradient(0, oy, 0, oy + CH);
    g.addColorStop(0, 'rgba(0,0,0,0.12)');
    g.addColorStop(0.3, 'rgba(0,0,0,0)');
    g.addColorStop(0.85, 'rgba(0,0,0,0.04)');
    g.addColorStop(1, 'rgba(0,0,0,0.22)');
    ac.fillStyle = g;
    ac.fillRect(ox, oy, CW, CH);

    // --- Layout --------------------------------------------------------------------------------
    const upper = 3 + (r() < 0.55 ? 1 : 0);
    const bays = r() < 0.7 ? 3 : 2;
    const bodyTop = CH * GABLE_FRAC;
    const groundH = (CH - bodyTop) * (upper === 4 ? 0.22 : 0.27);
    const floorH = (CH - bodyTop - groundH) / upper;
    const bayW = CW / bays;
    const doorBay = r() < 0.5 ? 0 : bays - 1;
    const shutters = r() < 0.35 ? SHUTTERS[Math.floor(r() * SHUTTERS.length)] : '';

    const windowAt = (x: number, y: number, w: number, h: number, v: number, panesX: number, panesY: number) => {
      // white frame + stone lintel
      ac.fillStyle = TRIM;
      ac.fillRect(x - 4, y - 4, w + 8, h + 7);
      ac.fillRect(x - 6, y - 9, w + 12, 5);
      ac.fillStyle = 'rgba(0,0,0,0.25)';
      ac.fillRect(x - 6, y + h + 3, w + 12, 2);
      ac.fillStyle = GLASS;
      ac.fillRect(x, y, w, h);
      // faint sky sheen in the upper sash
      ac.fillStyle = 'rgba(120,140,170,0.16)';
      ac.fillRect(x, y, w, h * 0.45);
      mc.fillStyle = `rgb(0,${v},0)`;
      mc.fillRect(x - 6, y - 9, w + 12, h + 13);
      mc.fillStyle = `rgb(255,${v},0)`;
      mc.fillRect(x, y, w, h);
      // glazing bars
      ac.fillStyle = TRIM;
      mc.fillStyle = `rgb(0,${v},0)`;
      for (let i = 1; i < panesX; i++) {
        const bx = x + (w * i) / panesX - 1;
        ac.fillRect(bx, y, 2, h);
        mc.fillRect(bx, y, 2, h);
      }
      for (let j = 1; j < panesY; j++) {
        const by = y + (h * j) / panesY - 1;
        const thick = j === Math.floor(panesY / 2) ? 3 : 2; // meeting rail of the sash
        ac.fillRect(x, by, w, thick);
        mc.fillRect(x, by, w, thick);
      }
      if (shutters && h > 30) {
        ac.fillStyle = shutters;
        ac.fillRect(x - 4 - w * 0.45, y - 2, w * 0.45 - 1, h + 4);
        ac.fillRect(x + w + 5, y - 2, w * 0.45 - 1, h + 4);
        mc.fillStyle = `rgb(0,${v},0)`;
        mc.fillRect(x - 4 - w * 0.45, y - 2, w * 0.45 - 1, h + 4);
        mc.fillRect(x + w + 5, y - 2, w * 0.45 - 1, h + 4);
      }
    };

    // Upper floors (top floor slightly shorter windows)
    for (let f = 0; f < upper; f++) {
      const yTop = oy + bodyTop + f * floorH;
      const top = f === 0;
      for (let b = 0; b < bays; b++) {
        const v = Math.round((0.04 + r() * 0.96) * 255);
        mc.fillStyle = `rgb(0,${v},255)`;
        mc.fillRect(ox + b * bayW, yTop, bayW, floorH);
        const w = bayW * (shutters ? 0.4 : 0.5);
        const h = floorH * (top ? 0.52 : 0.64);
        const x = ox + b * bayW + (bayW - w) / 2;
        const y = yTop + floorH * (top ? 0.26 : 0.18);
        windowAt(x, y, w, h, v, 2, top ? 2 : 4);
      }
      // wall anchors (iron ties) between floors
      ac.fillStyle = 'rgba(12,10,10,0.75)';
      for (const ax of [ox + 6, ox + CW - 12]) ac.fillRect(ax, yTop + floorH - 6, 6, 3);
    }

    // Ground floor: raised door with stoop + tall windows, small basement lights below.
    const gTop = oy + CH - groundH;
    ac.fillStyle = 'rgba(0,0,0,0.18)';
    ac.fillRect(ox, gTop - 3, CW, 3);
    for (let b = 0; b < bays; b++) {
      const v = Math.round((0.04 + r() * 0.96) * 255);
      mc.fillStyle = `rgb(0,${v},255)`;
      mc.fillRect(ox + b * bayW, gTop, bayW, groundH);
      if (b === doorBay) {
        const w = bayW * 0.46;
        const x = ox + b * bayW + (bayW - w) / 2;
        const y = gTop + groundH * 0.1;
        const h = groundH * 0.68;
        ac.fillStyle = TRIM;
        ac.fillRect(x - 5, y - 5, w + 10, h + 5);
        ac.fillStyle = DOORS[Math.floor(r() * DOORS.length)];
        ac.fillRect(x, y + h * 0.28, w, h * 0.72);
        ac.fillStyle = 'rgba(255,255,255,0.08)';
        ac.fillRect(x + 3, y + h * 0.34, w / 2 - 5, h * 0.6);
        // fanlight above the door
        ac.fillStyle = GLASS;
        ac.fillRect(x, y, w, h * 0.24);
        mc.fillStyle = `rgb(0,${v},0)`;
        mc.fillRect(x - 5, y - 5, w + 10, h + 5);
        mc.fillStyle = `rgb(255,${v},0)`;
        mc.fillRect(x, y, w, h * 0.24);
        // stoop
        ac.fillStyle = '#5a534e';
        for (let s = 0; s < 3; s++) ac.fillRect(x - 6 - s * 3, y + h + s * 4, w + 12 + s * 6, 4);
        ac.fillStyle = '#121212';
        ac.fillRect(x - 10, y + h - 14, 2, 26);
        ac.fillRect(x + w + 8, y + h - 14, 2, 26);
        continue;
      }
      const w = bayW * 0.52;
      const h = groundH * 0.6;
      const x = ox + b * bayW + (bayW - w) / 2;
      windowAt(x, gTop + groundH * 0.12, w, h, v, 2, 4);
      // basement light
      ac.fillStyle = TRIM;
      ac.fillRect(x + w * 0.15 - 2, gTop + groundH * 0.82 - 2, w * 0.7 + 4, groundH * 0.12 + 4);
      ac.fillStyle = GLASS;
      ac.fillRect(x + w * 0.15, gTop + groundH * 0.82, w * 0.7, groundH * 0.12);
    }

    // --- Gable ---------------------------------------------------------------------------------
    // White cornice band where the gable starts.
    ac.fillStyle = TRIM;
    ac.fillRect(ox, oy + bodyTop - 7, CW, 7);
    ac.fillStyle = 'rgba(0,0,0,0.3)';
    ac.fillRect(ox, oy + bodyTop, CW, 2);
    mc.fillStyle = 'rgb(0,0,0)';
    mc.fillRect(ox, oy + bodyTop - 7, CW, 9);
    const gv = Math.round((0.04 + r() * 0.96) * 255);
    if (r() < 0.55) {
      // Loft (hoist) door stacked under the beam, flanked by small windows.
      const gw = CW * 0.16;
      const gh = CH * 0.1;
      const gx = ox + (CW - gw) / 2;
      const gy = oy + CH * 0.085;
      mc.fillStyle = `rgb(0,${gv},0)`;
      mc.fillRect(gx - 14, gy - 14, gw + 28, gh + 28);
      windowAt(gx, gy, gw, gh, gv, 2, 3);
    } else {
      // Pair of small gable windows
      const gw = CW * 0.11;
      const gh = CH * 0.065;
      const gy = oy + CH * 0.12;
      for (const cx of [CW * 0.38, CW * 0.62]) {
        const gx = ox + cx - gw / 2;
        mc.fillStyle = `rgb(0,${gv},0)`;
        mc.fillRect(gx - 12, gy - 12, gw + 24, gh + 24);
        windowAt(gx, gy, gw, gh, gv, 1, 2);
      }
      // oculus
      ac.fillStyle = TRIM;
      ac.beginPath();
      ac.arc(ox + CW / 2, oy + CH * 0.06, 9, 0, Math.PI * 2);
      ac.fill();
      ac.fillStyle = GLASS;
      ac.beginPath();
      ac.arc(ox + CW / 2, oy + CH * 0.06, 6, 0, Math.PI * 2);
      ac.fill();
    }
    // Year stone / cartouche
    if (r() < 0.5) {
      ac.fillStyle = '#d9d1c0';
      ac.fillRect(ox + CW / 2 - 14, oy + CH * 0.19, 28, 9);
    }
  }

  const albedo = new CanvasTexture(a);
  albedo.colorSpace = SRGBColorSpace;
  albedo.minFilter = LinearMipmapLinearFilter;
  albedo.anisotropy = 4;
  const mask = new CanvasTexture(m);
  mask.colorSpace = NoColorSpace;
  return { albedo, mask };
}
