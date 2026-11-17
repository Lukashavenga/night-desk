import { CanvasTexture, SRGBColorSpace, Sprite, SpriteMaterial, type Object3D, type Vector3 } from 'three';

/** A short-lived text sprite that floats up and fades (dice results, "BONK!"). */
export class FloatText {
  private sprites: { s: Sprite; born: number; life: number; rise: number; size: number }[] = [];

  constructor(private readonly parent: Object3D) {}

  spawn(text: string, at: Vector3, opts: { color?: string; size?: number; life?: number; rise?: number; now: number }): void {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 160;
    const ctx = c.getContext('2d')!;
    ctx.font = 'bold 110px VT323, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 14;
    ctx.strokeStyle = 'rgba(20,10,5,0.85)';
    ctx.strokeText(text, 256, 84);
    ctx.fillStyle = opts.color ?? '#ffd27a';
    ctx.shadowColor = opts.color ?? '#ffd27a';
    ctx.shadowBlur = 18;
    ctx.fillText(text, 256, 84);
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    const s = new Sprite(new SpriteMaterial({ map: tex, transparent: true, depthTest: false, toneMapped: false }));
    const size = opts.size ?? 0.09;
    s.scale.set(size * 3.2, size, 1);
    s.position.copy(at);
    s.renderOrder = 10;
    this.parent.add(s);
    this.sprites.push({ s, born: opts.now, life: opts.life ?? 1.4, rise: opts.rise ?? 0.08, size });
  }

  update(now: number): void {
    this.sprites = this.sprites.filter((p) => {
      const k = (now - p.born) / p.life;
      if (k >= 1) {
        this.parent.remove(p.s);
        p.s.material.map?.dispose();
        p.s.material.dispose();
        return false;
      }
      p.s.position.y += p.rise * 0.016;
      const m = p.s.material as SpriteMaterial;
      m.opacity = k < 0.15 ? k / 0.15 : 1 - Math.max(0, (k - 0.6) / 0.4);
      // Slight pop on spawn
      const pop = 1 + 0.3 * Math.max(0, 1 - k * 5);
      p.s.scale.set(p.size * 3.2 * pop, p.size * pop, 1);
      return true;
    });
  }
}
