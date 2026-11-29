/**
 * The way out of the 3D room to the OS on its own (board.html): a quiet chip in the corner, which speaks
 * up once per visit if the room can't keep a usable frame rate even at its lowest render scale.
 */
const TOLD_KEY = 'nd.osHint';

export class OsLink {
  private readonly el: HTMLAnchorElement;
  private slowFor = 0;
  private told = false;

  constructor() {
    this.el = document.createElement('a');
    this.el.className = 'os-link';
    this.el.href = './board.html';
    this.el.title = 'The project board without the 3D room: instant, and light on any device';
    this.el.innerHTML = '<b>OS ONLY</b><span></span>';
    document.body.appendChild(this.el);
    try {
      this.told = sessionStorage.getItem(TOLD_KEY) === '1';
    } catch { /* storage unavailable */ }
  }

  /** Hidden while the in-room terminal covers the screen (it has its own link). */
  setHidden(hidden: boolean): void {
    this.el.hidden = hidden;
  }

  /** Call once per frame; `floored` = the render scale is already as low as it goes. */
  update(dt: number, floored: boolean): void {
    if (this.told || !(dt > 0) || dt > 0.5) return;
    this.slowFor = floored && dt > 0.045 ? this.slowFor + dt : Math.max(0, this.slowFor - dt * 2);
    if (this.slowFor < 6) return;
    this.told = true;
    try {
      sessionStorage.setItem(TOLD_KEY, '1');
    } catch { /* storage unavailable */ }
    this.el.querySelector('span')!.textContent = 'Running slow? The board works without the room.';
    this.el.classList.add('hint');
    window.setTimeout(() => this.el.classList.remove('hint'), 12_000);
  }
}
