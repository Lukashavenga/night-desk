/** Faint "digital rain" behind the terminal. Pauses when hidden; static for reduced motion. */
export class DigitalRain {
  private ctx: CanvasRenderingContext2D;
  private drops: number[] = [];
  private raf = 0;
  private last = 0;
  private readonly glyphs = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉ0123456789<>/{}[]=+*#$%:;'.split('');
  private readonly size = 16;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  start(): void {
    this.resize();
    window.addEventListener('resize', this.resize);
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      for (let i = 0; i < 40; i++) this.frame(0);
      return;
    }
    const loop = (t: number) => {
      this.raf = requestAnimationFrame(loop);
      if (t - this.last < 60) return; // ~16 fps is plenty for rain
      this.last = t;
      this.frame(t);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.resize);
  }

  private resize = () => {
    const r = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.max(1, Math.floor(r.width));
    this.canvas.height = Math.max(1, Math.floor(r.height));
    const cols = Math.ceil(this.canvas.width / this.size);
    this.drops = Array.from({ length: cols }, () => Math.random() * -60);
  };

  private frame(_t: number): void {
    const { ctx, canvas, size } = this;
    ctx.fillStyle = 'rgba(2, 8, 6, 0.16)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.font = `${size}px "VT323", monospace`;
    for (let i = 0; i < this.drops.length; i++) {
      const y = this.drops[i] * size;
      const ch = this.glyphs[(Math.random() * this.glyphs.length) | 0];
      ctx.fillStyle = Math.random() > 0.96 ? '#d8ffef' : '#3ff0b0';
      ctx.fillText(ch, i * size, y);
      if (y > canvas.height && Math.random() > 0.975) this.drops[i] = Math.random() * -20;
      this.drops[i] += 0.5 + (i % 3) * 0.18;
    }
  }
}
