export const AMSTERDAM = { lat: 52.37, lon: 4.89, tz: 'Europe/Amsterdam' } as const;

/** Offset of Amsterdam wall-clock time from UTC at a given instant, in minutes. */
export function amsterdamOffsetMin(d: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: AMSTERDAM.tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(d);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
  return Math.round((asUtc - Math.floor(d.getTime() / 60_000) * 60_000) / 60_000);
}

/**
 * Scene clock. Real time by default; `?time=17:30` (Amsterdam wall time today) or an ISO
 * string pins the start, `?speed=600` runs a time-lapse.
 */
export class SceneTime {
  private readonly base: number;
  private readonly start = performance.now();
  readonly speed: number;

  constructor(params: URLSearchParams) {
    this.speed = Number(params.get('speed') ?? 1) || 1;
    const t = params.get('time');
    this.base = Date.now();
    if (t && /^\d{1,2}:\d{2}$/.test(t)) {
      const [h, m] = t.split(':').map(Number);
      const now = new Date();
      const off = amsterdamOffsetMin(now);
      const local = new Date(now.getTime() + off * 60_000); // Amsterdam wall time expressed in UTC fields
      const wall = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), h, m);
      this.base = wall - off * 60_000;
    } else if (t && !Number.isNaN(Date.parse(t))) {
      this.base = Date.parse(t);
    }
  }

  now(): Date {
    return new Date(this.base + (performance.now() - this.start) * this.speed);
  }
}

/** HH, MM, SS of Amsterdam wall-clock time. */
export function amsterdamClock(d: Date): { h: number; m: number; s: number } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: AMSTERDAM.tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(d);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { h: get('hour'), m: get('minute'), s: get('second') };
}
