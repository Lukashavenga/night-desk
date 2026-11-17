/**
 * Small animated pixel-art landscape (mountains, water, stars, moon) seeded per project,
 * drawn at low resolution and scaled up with nearest-neighbour for chunky pixels.
 */
export class PixelVista {
  private readonly c: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly ridges: number[][];
  private readonly stars: [number, number, number][];
  private readonly moonX: number;
  private readonly rgb: [number, number, number];
  private readonly W = 112;
  private readonly H = 56;

  constructor(private readonly seed: number, color: string) {
    this.c = document.createElement('canvas');
    this.c.width = this.W;
    this.c.height = this.H;
    this.ctx = this.c.getContext('2d')!;
    let s = Math.floor(seed * 2 ** 31) || 1;
    const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    this.ridges = [0.32, 0.5, 0.64].map((base, li) => {
      const pts: number[] = [];
      let h = base + (r() - 0.5) * 0.1;
      for (let x = 0; x <= this.W; x++) {
        h += (r() - 0.5) * (0.08 - li * 0.02);
        h = Math.min(base + 0.18, Math.max(base - 0.2, h));
        pts.push(h);
      }
      return pts;
    });
    this.stars = Array.from({ length: 26 }, () => [Math.floor(r() * this.W), Math.floor(r() * this.H * 0.4), r()]);
    this.moonX = 0.6 + r() * 0.3;
    const n = parseInt(color.slice(1), 16);
    this.rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  private col(k: number): string {
    const [r, g, b] = this.rgb;
    return `rgb(${Math.round(r * k)},${Math.round(g * k)},${Math.round(b * k)})`;
  }

  draw(target: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, t: number): void {
    const { ctx, W, H } = this;
    const horizon = Math.floor(H * 0.68);
    ctx.fillStyle = this.col(0.06);
    ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < horizon; i += 2) {
      ctx.fillStyle = this.col(0.04 + (i / horizon) * 0.22);
      ctx.fillRect(0, i, W, 2);
    }
    for (const [sx, sy, p] of this.stars) {
      if (Math.sin(t * (1 + p * 3) + p * 20) > -0.3) {
        ctx.fillStyle = this.col(0.7 + 0.3 * p);
        ctx.fillRect(sx, sy, 1, 1);
      }
    }
    const mx = Math.floor(W * this.moonX);
    ctx.fillStyle = this.col(1);
    ctx.beginPath();
    ctx.arc(mx, 9, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = this.col(0.1);
    ctx.beginPath();
    ctx.arc(mx + 2, 8, 4.4, 0, Math.PI * 2);
    ctx.fill();
    this.ridges.forEach((pts, li) => {
      ctx.fillStyle = this.col([0.32, 0.18, 0.08][li]);
      for (let px = 0; px < W; px++) {
        const top = Math.floor(pts[px] * horizon * 1.05);
        ctx.fillRect(px, top, 1, horizon - top);
      }
      // snow caps on the back range
      if (li === 0) {
        ctx.fillStyle = this.col(0.75);
        for (let px = 1; px < W - 1; px++) {
          const top = Math.floor(pts[px] * horizon * 1.05);
          if (pts[px] < pts[px - 1] && pts[px] < pts[px + 1]) ctx.fillRect(px - 1, top, 3, 1);
        }
      }
    });
    // Water with shimmering reflection lines
    ctx.fillStyle = this.col(0.05);
    ctx.fillRect(0, horizon, W, H - horizon);
    for (let row = horizon + 1; row < H; row += 2) {
      const off = Math.floor((Math.sin(t * 1.3 + row * 0.9 + this.seed * 10) + 1) * 3);
      ctx.fillStyle = this.col(0.25 + 0.2 * Math.sin(row + t));
      for (let px = off; px < W; px += 9) ctx.fillRect(px, row, 3, 1);
    }
    ctx.fillStyle = this.col(0.9);
    const rx = mx - 2 + Math.floor(Math.sin(t * 2) * 1.5);
    for (let row = horizon + 2; row < H; row += 3) ctx.fillRect(rx, row, 4, 1);
    target.imageSmoothingEnabled = false;
    target.drawImage(this.c, x, y, w, h);
    target.imageSmoothingEnabled = true;
  }
}
