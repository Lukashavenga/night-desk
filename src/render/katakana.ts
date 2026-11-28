/**
 * A handful of katakana as hand-placed strokes in a unit box (x right, y down), so the neon sign
 * can bend glass tubes along them and the stickers can paint them, with no dependency on a CJK
 * font being installed. Corners are rounded the way a glass bender would.
 */
export type Pt = [number, number];
export type Stroke = Pt[];

const DAKUTEN: Stroke[] = [[[0.8, 0.0], [0.85, 0.13]], [[0.93, 0.0], [0.98, 0.13]]];

export const KANA: Record<string, Stroke[]> = {
  'ナ': [
    [[0.08, 0.36], [0.92, 0.36]],
    [[0.56, 0.05], [0.56, 0.5], [0.5, 0.72], [0.36, 0.88], [0.18, 0.97]],
  ],
  'イ': [
    [[0.8, 0.05], [0.56, 0.32], [0.32, 0.5], [0.08, 0.63]],
    [[0.56, 0.36], [0.56, 0.97]],
  ],
  'ト': [
    [[0.36, 0.03], [0.36, 0.97]],
    [[0.4, 0.42], [0.62, 0.53], [0.84, 0.66]],
  ],
  'デ': [
    [[0.18, 0.18], [0.7, 0.18]],
    [[0.04, 0.42], [0.86, 0.42]],
    [[0.46, 0.42], [0.46, 0.62], [0.4, 0.8], [0.27, 0.92], [0.14, 0.98]],
    ...DAKUTEN,
  ],
  'ス': [
    [[0.14, 0.14], [0.8, 0.14], [0.68, 0.38], [0.5, 0.6], [0.3, 0.8], [0.07, 0.95]],
    [[0.52, 0.62], [0.72, 0.78], [0.93, 0.95]],
  ],
  'ク': [
    [[0.42, 0.03], [0.29, 0.21], [0.1, 0.4]],
    [[0.3, 0.2], [0.84, 0.2], [0.76, 0.46], [0.6, 0.7], [0.4, 0.88], [0.18, 0.98]],
  ],
  'ゲ': [
    [[0.32, 0.03], [0.2, 0.24], [0.04, 0.45]],
    [[0.2, 0.27], [0.76, 0.27]],
    [[0.54, 0.27], [0.52, 0.5], [0.42, 0.74], [0.22, 0.97]],
    ...DAKUTEN,
  ],
  'ー': [[[0.08, 0.5], [0.92, 0.5]]],
  'ム': [
    [[0.42, 0.05], [0.28, 0.42], [0.12, 0.8], [0.5, 0.78], [0.86, 0.74]],
    [[0.66, 0.5], [0.78, 0.66], [0.9, 0.84]],
  ],
  'ビ': [
    [[0.18, 0.06], [0.18, 0.88], [0.32, 0.94], [0.84, 0.94]],
    [[0.2, 0.44], [0.72, 0.32]],
    ...DAKUTEN,
  ],
};

/**
 * Densifies a stroke into a smooth polyline: straight runs stay straight and every interior vertex
 * becomes a quadratic bend of radius `r` (in unit-box units), clamped to half the shorter segment.
 */
export function bendStroke(s: Stroke, r = 0.09, steps = 6): Pt[] {
  if (s.length < 3) return s.slice();
  const out: Pt[] = [s[0]];
  for (let i = 1; i < s.length - 1; i++) {
    const [ax, ay] = s[i - 1];
    const [bx, by] = s[i];
    const [cx, cy] = s[i + 1];
    const l0 = Math.hypot(bx - ax, by - ay);
    const l1 = Math.hypot(cx - bx, cy - by);
    const rr = Math.min(r, l0 / 2, l1 / 2);
    const p0: Pt = [bx - ((bx - ax) / l0) * rr, by - ((by - ay) / l0) * rr];
    const p1: Pt = [bx + ((cx - bx) / l1) * rr, by + ((cy - by) / l1) * rr];
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const u = 1 - t;
      out.push([u * u * p0[0] + 2 * u * t * bx + t * t * p1[0], u * u * p0[1] + 2 * u * t * by + t * t * p1[1]]);
    }
  }
  out.push(s[s.length - 1]);
  return out;
}

/** Paints a word's strokes into a canvas box (top-left x, y; glyph size; vertical or horizontal run). */
export function paintKana(
  c: CanvasRenderingContext2D, word: string, x: number, y: number, size: number, opts: { vertical?: boolean; weight?: number; gap?: number } = {},
): void {
  const { vertical = false, weight = 0.13, gap = 0.12 } = opts;
  c.save();
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.lineWidth = size * weight;
  [...word].forEach((ch, i) => {
    const ox = vertical ? x : x + i * size * (1 + gap);
    const oy = vertical ? y + i * size * (1 + gap) : y;
    for (const s of KANA[ch] ?? []) {
      const pts = bendStroke(s);
      c.beginPath();
      pts.forEach(([px, py], k) => (k ? c.lineTo(ox + px * size, oy + py * size) : c.moveTo(ox + px * size, oy + py * size)));
      c.stroke();
    }
  });
  c.restore();
}
