import fjordUrl from '../../assets/screens/fjord.png';
import type { Project, ScreenState } from '../data';
import { screenStateOf } from '../data';
import type { CalEvent } from '../data/schedule';
import type { Weather, WeatherKind } from '../data/weather';
import { phosphorColor } from '../screens/ScreenCanvas';
import { timeAgo } from '../screens/text';
import { themeImage, tintedArt } from '../screens/themes';
import { sprite, type SpriteName } from './sprites';
import './codex.css';

const PH = '#3ff0d8';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const safeUrl = (url: string) => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : undefined;
  } catch {
    return undefined;
  }
};

const QUEST: Record<ScreenState, { label: string; icon: SpriteName; order: number }> = {
  you: { label: 'SUMMONS!', icon: 'scroll', order: 0 },
  waiting: { label: 'AWAITING RAVEN', icon: 'raven', order: 1 },
  active: { label: 'ON THE MARCH', icon: 'sword', order: 2 },
  idle: { label: 'RESTING AT THE INN', icon: 'campfire', order: 3 },
  archived: { label: 'IN THE VAULT', icon: 'vault', order: 4 },
};

const REALMS = [
  { tz: 'Europe/Amsterdam', city: 'Amsterdam', realm: 'The Canal Keep' },
  { tz: 'America/New_York', city: 'New York', realm: 'The Iron Spires' },
  { tz: 'America/Los_Angeles', city: 'California', realm: 'The Golden Coast' },
  { tz: 'Australia/Sydney', city: 'Sydney', realm: 'The Southern Reach' },
];

const OMENS: Record<WeatherKind, string> = {
  clear: 'Clear skies over the keep',
  partly: 'Clouds drift like slow galleons',
  cloudy: 'A grey shield over the city',
  fog: 'Mists roll in from the IJ',
  drizzle: 'A fine grey drizzle',
  rain: 'Rain marches from the west',
  snow: 'Snow settles on the gables',
  storm: 'Thunder in the north',
};

const LORE = [
  'May your builds be green and your raids be swift.',
  'Every quest begins with a single commit.',
  'Feed the ravens; they carry the merge requests.',
  'Roll for initiative, then roll for coffee.',
  'Here be dragons, and also flaky tests.',
];

function weatherIcon(kind: WeatherKind, isDay: boolean): SpriteName {
  if (kind === 'clear') return isDay ? 'sun' : 'moon';
  if (kind === 'partly' || kind === 'cloudy' || kind === 'fog') return 'cloud';
  return 'rain';
}

/** Full-screen "Codex" UI in the Starfall Tactics screen's style: all projects + meta at a glance. */
export class Codex {
  private readonly root: HTMLDivElement;
  private projects: Project[] = [];
  private weather?: Weather;
  private events: CalEvent[] = [];
  private eventsAreSample = true;
  private clockTimer?: number;
  private openState = false;

  constructor(private readonly onClose: () => void) {
    this.root = document.createElement('div');
    this.root.className = 'codex';
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Night Desk Codex');
    document.body.appendChild(this.root);
    this.root.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('[data-close]')) this.onClose();
      if (t.closest('[data-roll]')) this.roll(t.closest('[data-roll]') as HTMLElement);
    });
  }

  get isOpen(): boolean {
    return this.openState;
  }

  setProjects(p: Project[]): void {
    this.projects = p;
    if (this.openState) this.renderQuests();
  }

  setWeather(w: Weather): void {
    this.weather = w;
    if (this.openState) this.renderWeather();
  }

  setEvents(e: CalEvent[], sample: boolean): void {
    this.events = e;
    this.eventsAreSample = sample;
    if (this.openState) this.renderSchedule();
  }

  open(): void {
    this.openState = true;
    this.render();
    this.root.hidden = false;
    this.root.classList.remove('off');
    void this.root.offsetWidth;
    this.root.classList.add('on');
    this.tick();
    this.clockTimer = window.setInterval(() => this.tick(), 1000);
    (this.root.querySelector('[data-close]') as HTMLElement | null)?.focus({ preventScroll: true });
  }

  /** CRT power-off, then hide. Resolves when the animation is done. */
  close(): Promise<void> {
    this.openState = false;
    window.clearInterval(this.clockTimer);
    this.root.classList.remove('on');
    this.root.classList.add('off');
    return new Promise((res) => window.setTimeout(() => {
      if (!this.openState) this.root.hidden = true;
      res();
    }, 380));
  }

  // ---------------------------------------------------------------------------

  private render(): void {
    const lore = LORE[Math.floor(Math.random() * LORE.length)];
    this.root.innerHTML = `
      <div class="cx-screen">
        <header class="cx-banner">
          <img class="cx-art" alt="" />
          <div class="cx-banner-text">
            <div class="cx-runes">ᚾ ᛁ ᚷ ᚺ ᛏ · ᛞ ᛖ ᛋ ᚲ</div>
            <h1>THE NIGHT DESK CODEX</h1>
            <p>Chronicle of every quest in the realm</p>
          </div>
          <button class="cx-back" data-close aria-label="Return to the desk">◂ RETURN TO DESK</button>
        </header>
        <div class="cx-grid">
          <section class="cx-col">
            <h2>${sprite('sun', PH)} SUNDIALS OF THE FOUR REALMS</h2>
            <div class="cx-clocks"></div>
            <h2>${sprite('scroll', PH)} THE HERALD</h2>
            <div class="cx-herald"></div>
          </section>
          <section class="cx-col cx-quests-col">
            <h2>${sprite('sword', PH)} QUEST LOG</h2>
            <div class="cx-quests"></div>
          </section>
          <section class="cx-col">
            <h2>${sprite('potion', PH)} THE SCRYING POOL · AMSTERDAM</h2>
            <div class="cx-weather"></div>
            <h2>${sprite('ship', PH)} LEDGER OF DAYS · AMSTERDAM</h2>
            <div class="cx-schedule"></div>
          </section>
        </div>
        <footer class="cx-foot">
          <span class="cx-sprites">${sprite('sword', PH)}${sprite('potion', PH)}<button class="cx-d20" data-roll title="Roll the d20">${sprite('d20', PH)}<span></span></button>${sprite('ship', PH)}${sprite('rune', PH)}</span>
          <span class="cx-lore">“${esc(lore)}”</span>
          <span class="cx-hint">ESC · RETURN</span>
        </footer>
      </div>`;
    const img = themeImage(fjordUrl, () => this.openState && this.setArt());
    if (img) this.setArt();
    this.renderQuests();
    this.renderWeather();
    this.renderSchedule();
  }

  private setArt(): void {
    const img = themeImage(fjordUrl, () => undefined);
    const el = this.root.querySelector<HTMLImageElement>('.cx-art');
    if (img && el) el.src = tintedArt(img, PH).toDataURL();
  }

  private tick(): void {
    const box = this.root.querySelector('.cx-clocks');
    if (!box) return;
    const now = new Date();
    const amsDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(now);
    box.innerHTML = REALMS.map((r, i) => {
      const time = new Intl.DateTimeFormat('en-GB', { timeZone: r.tz, hour: '2-digit', minute: '2-digit', second: i === 0 ? '2-digit' : undefined, hourCycle: 'h23' }).format(now);
      const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: r.tz, hour: '2-digit', hourCycle: 'h23' }).format(now));
      const day = new Intl.DateTimeFormat('en-CA', { timeZone: r.tz }).format(now);
      const rel = day > amsDay ? '+1 day' : day < amsDay ? '−1 day' : '';
      const wd = new Intl.DateTimeFormat('en-GB', { timeZone: r.tz, weekday: 'short' }).format(now).toUpperCase();
      return `<div class="cx-clock ${i === 0 ? 'big' : ''}">
          <span class="cx-ico">${sprite(hour >= 7 && hour < 19 ? 'sun' : 'moon', PH)}</span>
          <span class="cx-city">${r.city}<small>${r.realm}</small></span>
          <span class="cx-time">${time}<small>${wd} ${rel}</small></span>
        </div>`;
    }).join('');
  }

  private renderQuests(): void {
    const list = this.root.querySelector('.cx-quests');
    const herald = this.root.querySelector('.cx-herald');
    if (!list || !herald) return;
    const sorted = [...this.projects].sort((a, b) => QUEST[screenStateOf(a)].order - QUEST[screenStateOf(b)].order);
    list.innerHTML = sorted.map((p) => {
      const st = screenStateOf(p);
      const q = QUEST[st];
      const color = st === 'archived' ? '#5f7f7a' : phosphorColor(p);
      const detail =
        st === 'you' ? esc(p.nextAction || 'Your seal is needed')
          : st === 'waiting' ? `Awaiting word from <b>${esc(p.waitingOn || 'someone')}</b>${p.nextAction ? ` · then: ${esc(p.nextAction)}` : ''}`
            : esc(p.nextAction ? `Next: ${p.nextAction}` : '—');
      const gh = p.github;
      const meta = [
        `last camp ${esc(timeAgo(p.lastStopped))}`,
        gh?.branch ? `⎇ ${esc(gh.branch)}` : '',
        gh?.openPrs ? `${gh.openPrs} open PR${gh.openPrs === 1 ? '' : 's'}` : '',
      ].filter(Boolean).join(' · ');
      const jump = safeUrl(p.claudeUrl);
      const repo = safeUrl(p.repoUrl);
      return `<article class="cx-quest st-${st}" style="--c:${color}">
          <span class="cx-qicon">${sprite(q.icon, color)}</span>
          <div class="cx-qbody">
            <div class="cx-qhead"><span class="cx-qname">${esc(p.name)}</span><span class="cx-qstate">${q.label}</span></div>
            <div class="cx-qdetail">${detail}</div>
            <div class="cx-qmeta">${meta}</div>
          </div>
          <div class="cx-qact">
            ${jump ? `<a href="${jump}" target="_blank" rel="noopener noreferrer">ENTER ▸</a>` : ''}
            ${repo ? `<a class="sec" href="${repo}" target="_blank" rel="noopener noreferrer">ARCHIVES</a>` : ''}
          </div>
        </article>`;
    }).join('');
    const count = (s: ScreenState) => this.projects.filter((p) => screenStateOf(p) === s).length;
    const lines: string[] = [];
    if (count('you')) lines.push(`<span class="alert">${count('you')} summons await your seal</span>`);
    if (count('waiting')) lines.push(`${count('waiting')} raven${count('waiting') > 1 ? 's' : ''} in flight`);
    if (count('active')) lines.push(`${count('active')} quest${count('active') > 1 ? 's' : ''} on the march`);
    if (count('idle')) lines.push(`${count('idle')} hero${count('idle') > 1 ? 'es' : ''} resting at the inn`);
    if (count('archived')) lines.push(`${count('archived')} tale${count('archived') > 1 ? 's' : ''} sealed in the vault`);
    herald.innerHTML = lines.map((l) => `<p>› ${l}</p>`).join('') || '<p>› The realm is quiet.</p>';
  }

  private renderWeather(): void {
    const box = this.root.querySelector('.cx-weather');
    const w = this.weather;
    if (!box || !w) return;
    box.innerHTML = `
      <div class="cx-wnow">
        <span class="cx-wico">${sprite(weatherIcon(w.kind, w.isDay), PH, '#7fd6ff', 64)}</span>
        <span class="cx-wtemp">${Math.round(w.temp)}°</span>
        <span class="cx-women">${OMENS[w.kind]}<small>today ${Math.round(w.today.max)}° / ${Math.round(w.today.min)}° · ${Math.round(w.today.rainChance)}% rain · wind ${Math.round(w.wind)} km/h</small></span>
      </div>
      <div class="cx-wtom">
        <span>${sprite(weatherIcon(w.tomorrow.kind, true), PH, '#7fd6ff', 30)}</span>
        <span>TOMORROW</span>
        <span>${Math.round(w.tomorrow.max)}° / ${Math.round(w.tomorrow.min)}°</span>
        <span>${Math.round(w.tomorrow.rainChance)}% rain</span>
      </div>
      ${w.live ? '' : '<p class="cx-note">the pool is clouded — offline</p>'}`;
  }

  private renderSchedule(): void {
    const box = this.root.querySelector('.cx-schedule');
    if (!box) return;
    const now = Date.now();
    const upcoming = this.events.filter((e) => Date.parse(e.start) > now - 2 * 3600_000).sort((a, b) => Date.parse(a.start) - Date.parse(b.start)).slice(0, 6);
    const dayKey = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(d);
    const today = dayKey(new Date());
    const tomorrow = dayKey(new Date(now + 86_400_000));
    let last = '';
    const rows = upcoming.map((e) => {
      const d = new Date(e.start);
      const k = dayKey(d);
      const label = k === today ? 'TODAY' : k === tomorrow ? 'TOMORROW' : new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', weekday: 'long', day: 'numeric', month: 'short' }).format(d).toUpperCase();
      const head = label !== last ? `<div class="cx-day">${label}</div>` : '';
      last = label;
      const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
      return `${head}<div class="cx-event"><span class="t">${time}</span><span class="n">${esc(e.title)}</span>${e.location ? `<span class="l">${esc(e.location)}</span>` : ''}</div>`;
    }).join('');
    box.innerHTML = (rows || '<p class="cx-note">No entries in the ledger.</p>') + (this.eventsAreSample ? '<p class="cx-note">sample entries · connect a calendar to fill the ledger</p>' : '');
  }

  private roll(btn: HTMLElement): void {
    const out = btn.querySelector('span');
    if (!out) return;
    btn.classList.remove('rolled');
    void btn.offsetWidth;
    btn.classList.add('rolled');
    out.textContent = String(1 + Math.floor(Math.random() * 20));
  }
}
