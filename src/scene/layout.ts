import type { Project } from '../data';
import { screenStateOf } from '../data';
import { ROOM } from './room';

export type CrtVariant = 'beige' | 'putty' | 'grey' | 'slate' | 'violet';

export interface Slot {
  /** Bottom-centre of the CRT's front face, world space. */
  x: number;
  y: number;
  z: number;
  rotY: number;
  /** Visible screen width in metres; the case is sized around it. */
  screenW: number;
  variant: CrtVariant;
  kind: 'hero' | 'overflow' | 'archive';
}

/** Case proportions shared by the CRT builder and the layout (for stacking). */
export function crtDims(screenW: number) {
  const sh = screenW * 0.75;
  const top = screenW * 0.13;
  const chin = screenW * 0.24;
  return {
    screenH: sh,
    top,
    chin,
    caseW: screenW * 1.36,
    caseH: sh + top + chin,
    depth: screenW * 1.12,
  };
}

const deskY = ROOM.deskTop;
const BOTTOM_W = 0.3;
const bottomStep = crtDims(BOTTOM_W).caseW + 0.025;
/** Top row rests on the bottom row's cases. */
const topY = deskY + crtDims(BOTTOM_W).caseH + 0.004;

/**
 * Seven hero positions: a stacked wall of CRTs behind the keyboard, as in the reference.
 * Index 0 is the big centre screen; projects fill slots in board order.
 */
const HERO: Slot[] = [
  { x: 0.0, y: topY, z: -0.05, rotY: 0, screenW: 0.42, variant: 'grey', kind: 'hero' },
  { x: -0.53, y: topY, z: -0.03, rotY: 0.1, screenW: 0.27, variant: 'beige', kind: 'hero' },
  { x: 0.57, y: topY, z: -0.04, rotY: -0.08, screenW: 0.35, variant: 'slate', kind: 'hero' },
  { x: -1.5 * bottomStep, y: deskY, z: 0.0, rotY: 0.08, screenW: BOTTOM_W, variant: 'beige', kind: 'hero' },
  { x: -0.5 * bottomStep, y: deskY, z: 0.0, rotY: 0.02, screenW: BOTTOM_W, variant: 'putty', kind: 'hero' },
  { x: 0.5 * bottomStep, y: deskY, z: 0.0, rotY: -0.02, screenW: BOTTOM_W, variant: 'slate', kind: 'hero' },
  { x: 1.5 * bottomStep, y: deskY, z: 0.0, rotY: -0.08, screenW: BOTTOM_W, variant: 'violet', kind: 'hero' },
];

function overflowSlot(i: number): Slot {
  // Small CRTs on the lower right shelf, left to right.
  const [x0] = ROOM.shelfRightX;
  return { x: x0 + 0.17 + (i % 4) * 0.25, y: ROOM.shelfLow, z: -0.26, rotY: -0.12, screenW: 0.15, variant: i % 2 ? 'grey' : 'putty', kind: 'overflow' };
}

function archiveSlot(i: number): Slot {
  // Unplugged CRTs on the high shelf, right to left.
  const [, x1] = ROOM.shelfRightX;
  return { x: x1 - 0.17 - (i % 4) * 0.25, y: ROOM.shelfHigh, z: -0.27, rotY: 0.06 * ((i % 3) - 1), screenW: 0.15, variant: 'grey', kind: 'archive' };
}

export interface Placement {
  project: Project;
  slot: Slot;
}

/** Live projects fill the hero slots in board order, extras overflow to the right shelf, archived go up high. */
export function placeProjects(projects: Project[]): Placement[] {
  const live = projects.filter((p) => screenStateOf(p) !== 'archived');
  const archived = projects.filter((p) => screenStateOf(p) === 'archived');
  const out: Placement[] = [];
  live.forEach((project, i) => {
    out.push({ project, slot: i < HERO.length ? HERO[i] : overflowSlot(i - HERO.length) });
  });
  archived.forEach((project, i) => out.push({ project, slot: archiveSlot(i) }));
  return out;
}

/** Hero slot by wall position (0 = big centre tube). */
export function heroSlot(i: number): Slot {
  return HERO[i] ?? overflowSlot(i - HERO.length);
}
