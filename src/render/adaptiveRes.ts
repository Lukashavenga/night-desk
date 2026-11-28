/**
 * Adaptive resolution: drops the render scale in small steps only while frames are genuinely slow,
 * and creeps back up once there is headroom. A device that keeps up never changes; one that can't
 * trades a little sharpness for a smooth frame rate instead of stuttering. If raising the scale
 * makes it slow again, it holds the lower scale for a minute instead of oscillating.
 */
export class AdaptiveResolution {
  private avg = 16.7;
  private slowFor = 0;
  private fastFor = 0;
  private scale: number;
  private lastRaise = -Infinity;
  private holdUntil = 0;
  private t = 0;

  constructor(
    private readonly max: number,
    private readonly min: number,
    private readonly apply: (pixelRatio: number) => void,
  ) {
    this.scale = max;
  }

  get pixelRatio(): number {
    return this.scale;
  }

  /** Call once per frame with the frame's delta in seconds. */
  update(dt: number): void {
    if (!(dt > 0) || dt > 0.25) return; // tab switches and one-off hitches say nothing about load
    this.t += dt;
    const ms = dt * 1000;
    this.avg += (ms - this.avg) * 0.06;
    if (this.avg > 26) {
      this.slowFor += dt;
      this.fastFor = 0;
    } else if (this.avg < 18) {
      // At (or near) the display's refresh rate: there may be headroom.
      this.fastFor += dt;
      this.slowFor = 0;
    } else {
      this.slowFor = 0;
      this.fastFor = 0;
    }
    if (this.slowFor > 1.5 && this.scale > this.min) {
      // Slow again right after raising it: that scale is too much, stay below it for a while.
      if (this.t - this.lastRaise < 4) this.holdUntil = this.t + 60;
      this.set(Math.max(this.min, this.scale - 0.15));
      this.slowFor = 0;
      this.avg = 20;
    } else if (this.fastFor > 5 && this.scale < this.max && this.t > this.holdUntil) {
      this.set(Math.min(this.max, this.scale + 0.1));
      this.lastRaise = this.t;
      this.fastFor = 0;
    }
  }

  private set(s: number): void {
    this.scale = Math.round(s * 100) / 100;
    this.apply(this.scale);
  }
}
