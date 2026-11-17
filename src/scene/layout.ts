import { ROOM } from './room';

export type CrtVariant = 'beige' | 'putty' | 'grey' | 'slate' | 'violet' | 'black';
/** Physical CRT model: changes proportions and details, so every tube feels different. */
export type CrtModel = 'monitor' | 'tv' | 'portable' | 'terminal' | 'slim';

export interface Slot {
  /** Bottom-centre of the CRT's front face, world space. */
  x: number;
  y: number;
  z: number;
  rotY: number;
  /** Visible screen width in metres; the case is sized around it. */
  screenW: number;
  variant: CrtVariant;
  model: CrtModel;
  /** Little stickers slapped on the case. */
  stickers?: string[];
}

interface ModelSpec {
  cw: number; // case width (excluding side panel) as a factor of screen width
  panel: number; // right-hand control panel width factor
  top: number;
  chin: number;
  depth: number;
}

export const MODELS: Record<CrtModel, ModelSpec> = {
  monitor: { cw: 1.36, panel: 0, top: 0.13, chin: 0.24, depth: 1.12 },
  tv: { cw: 1.14, panel: 0.46, top: 0.16, chin: 0.22, depth: 1.0 },
  portable: { cw: 1.3, panel: 0, top: 0.14, chin: 0.34, depth: 1.05 },
  terminal: { cw: 1.42, panel: 0, top: 0.18, chin: 0.38, depth: 1.15 },
  slim: { cw: 1.22, panel: 0, top: 0.08, chin: 0.2, depth: 0.95 },
};

/** Case proportions shared by the CRT builder and the layout. */
export function crtDims(screenW: number, model: CrtModel = 'monitor') {
  const m = MODELS[model];
  const sh = screenW * 0.75;
  const top = screenW * m.top;
  const chin = screenW * m.chin;
  const panelW = screenW * m.panel;
  return {
    screenH: sh,
    top,
    chin,
    panelW,
    caseW: screenW * m.cw + panelW,
    /** Screen centre offset from the case centre (TVs put their controls on the right). */
    screenX: -panelW / 2,
    caseH: sh + top + chin,
    depth: screenW * m.depth,
  };
}

const deskY = ROOM.deskTop;
const GAP = 0.022;

type RowItem = Omit<Slot, 'x' | 'y' | 'z'> & { z: number };

/** Packs CRTs left→right with small gaps, centred on x = 0. */
function pack(items: RowItem[], y: number): Slot[] {
  const widths = items.map((i) => crtDims(i.screenW, i.model).caseW);
  const total = widths.reduce((a, b) => a + b, 0) + GAP * (items.length - 1);
  let x = -total / 2;
  return items.map((it, k) => {
    const cx = x + widths[k] / 2;
    x += widths[k] + GAP;
    return { ...it, x: cx, y };
  });
}

/** Bottom row, on the desk, left → right. */
const BOTTOM: RowItem[] = [
  { z: 0.0, rotY: 0.08, screenW: 0.25, variant: 'beige', model: 'tv', stickers: ['CH 3'] },
  { z: 0.02, rotY: 0.03, screenW: 0.27, variant: 'putty', model: 'portable' },
  { z: 0.0, rotY: -0.02, screenW: 0.24, variant: 'grey', model: 'terminal', stickers: ['DO NOT TURN OFF'] },
  { z: 0.01, rotY: -0.08, screenW: 0.29, variant: 'violet', model: 'slim', stickers: ['★ HI-SCORE'] },
];
const bottomH = Math.max(...BOTTOM.map((b) => crtDims(b.screenW, b.model).caseH));

/** A wooden plank laid across the bottom row carries the top row. */
export const PLANK = { y: deskY + bottomH, thickness: 0.032, width: 1.72, depth: 0.52, z: -0.22 };
const topY = PLANK.y + PLANK.thickness;

/** Top row, on the plank, left → right (centre one is the big tube). */
const TOP: RowItem[] = [
  { z: -0.03, rotY: 0.1, screenW: 0.28, variant: 'beige', model: 'monitor', stickers: ['INSERT COIN'] },
  { z: -0.05, rotY: 0, screenW: 0.42, variant: 'grey', model: 'monitor' },
  { z: -0.04, rotY: -0.09, screenW: 0.33, variant: 'black', model: 'slim' },
];

const top = pack(TOP, topY);
const bottom = pack(BOTTOM, deskY);

/** Wall positions: 0 = big centre tube, 1 top-left, 2 top-right, 3–6 bottom row L→R. */
const HERO: Slot[] = [top[1], top[0], top[2], ...bottom];

export function heroSlot(i: number): Slot {
  return HERO[i] ?? { ...bottom[0], x: 1.4 + i * 0.3, y: ROOM.shelfLow, z: -0.26, screenW: 0.15, model: 'portable' };
}
