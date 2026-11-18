import '@fontsource/silkscreen/400.css';
import '@fontsource/silkscreen/700.css';
import {
  AREA_COLOR, AREAS, COLORS, STALE_DAYS, attentionOf, okUrl,
  type Area, type AttentionKey, type BoardNote, type BoardProject, type BoardState, type BoardStore,
} from '../../data/board';
import type { Weather, WeatherKind } from '../../data/weather';
import { feedback, isMuted, setMuted } from './feedback';
import { icon, type IconName } from './icons';
import './terminal.css';
import dungeonUrl from '../../../assets/terminal/dungeon.png';
import realmUrl from '../../../assets/terminal/realm.jpg';
import eyesUrl from '../../../assets/channels/red-eye.jpg';

/** Thin filigree corner (top-left orientation; CSS mirrors it). Static markup. */
const ORN_C = `<svg viewBox="0 0 64 64" width="64" height="64" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M2 62V18C2 9 9 2 18 2h44"/><path d="M8 62V22c0-8 6-14 14-14h40"/><path d="M14 30c0-9 7-16 16-16M2 18c8 0 12 4 12 12M18 2c0 8 4 12 12 12"/><circle cx="14" cy="14" r="3"/><path d="M22 22l6 6M30 14c4 2 6 6 6 10M14 30c2 4 6 6 10 6"/></svg>`;
/** Vertical vine flourish at the bottom of the rail. */
const ORN_V = `<svg viewBox="0 0 40 90" width="40" height="90" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><path d="M20 0v90M20 20c-10 0-14 8-14 14M20 20c10 0 14 8 14 14M20 46c-8 2-12 8-12 14M20 46c8 2 12 8 12 14M20 70c-5 0-8 4-8 8M20 70c5 0 8 4 8 8"/><path d="M14 8l6-6 6 6-6 6z"/></svg>`;
/** Occult sigil: circle, triangle, eye and crescents, drawn faintly behind the quest cards. */
const SIGIL = `<svg viewBox="0 0 200 200" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true"><circle cx="100" cy="100" r="92" stroke-dasharray="2 4"/><circle cx="100" cy="100" r="78"/><path d="M100 22L168 140H32Z"/><path d="M100 178L32 60h136Z" opacity="0.5"/><path d="M66 100c18-20 50-20 68 0-18 20-50 20-68 0Z"/><circle cx="100" cy="100" r="9"/><path d="M48 120a14 14 0 1 0 0-26 11 11 0 1 1 0 26ZM152 94a14 14 0 1 0 0 26 11 11 0 1 1 0-26Z"/><path d="M100 0v22M100 178v22M0 100h22M178 100h22"/></svg>`;
/** Pixel silhouette of a ruined castle on a crag (bottom-right of the quest window). */
const RUIN = `<svg viewBox="0 0 160 90" shape-rendering="crispEdges" fill="currentColor" aria-hidden="true"><path d="M0 90V80h6v-4h8v-6h6v-4h8V50h-2v-4h2v-2h2v2h2v-2h2v2h2v4h-2v18h4V40h-2v-4h2v-3h2v3h2v-3h2v3h2v4h-2v20h6V30h-3v-5h3v-3h2v3h2v-3h2v3h2v-3h2v3h3v5h-3v6l2-12h1l2-6 2 6h1l2 12V30h-3v-5h3v-3h2v3h2v-3h2v3h3v5h-3v34h8V52h-2v-4h2v-2h2v2h2v-2h2v2h2v4h-2v14h8v4h8v6h10v4h12v10Z"/><path d="M58 90V74q8-10 16 0v16Zm26 0V76q6-8 12 0v14ZM38 60h3v5h-3Zm10-10h3v5h-3Zm28-12h3v6h-3Zm26 4h3v6h-3Z" fill="#000" opacity="0.55"/></svg>`;

type View = 'quests' | 'scrolls' | 'inbox' | 'vault' | 'usage';
type Modal = { kind: 'inspect'; id: string } | { kind: 'edit'; id?: string; prefill?: string } | { kind: 'note'; id?: string; prefill?: string };
type SideWin = 'omen' | 'sky' | 'ledger' | 'log';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const fileName = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 18);

const ATT: Record<AttentionKey, { label: string; glyph: string; cls: string; caption: string }> = {
  you: { label: 'NEEDS YOU', glyph: '!', cls: 'you', caption: 'Quest needs you!' },
  waiting: { label: 'WAITING', glyph: '◷', cls: 'wait', caption: 'Awaiting a raven…' },
  fine: { label: 'STEADY', glyph: '✓', cls: 'fine', caption: '' },
};

const VIEWS: { id: View; label: string; file: string; key: string; icon: IconName }[] = [
  { id: 'quests', label: 'QUESTS', file: 'QUESTS.EXE // PROJECTS', key: '1', icon: 'folder' },
  { id: 'scrolls', label: 'SCROLLS', file: 'SCROLLS.TXT // NOTES', key: '2', icon: 'book' },
  { id: 'inbox', label: 'INVENTORY', file: 'INVENTORY.DAT // INBOX', key: '3', icon: 'sword' },
  { id: 'vault', label: 'VAULT', file: 'VAULT.SYS // ARCHIVE', key: '4', icon: 'crystal' },
  { id: 'usage', label: 'MANA', file: 'MANA.MON // USAGE', key: '5', icon: 'flask' },
];

const SIDE: { id: SideWin; file: string; icon: IconName }[] = [
  { id: 'omen', file: 'OMEN.TXT', icon: 'scroll' },
  { id: 'sky', file: 'SKY.SYS // WEATHER', icon: 'sky' },
  { id: 'ledger', file: 'LEDGER.DAT // SCHEDULE', icon: 'ledger' },
  { id: 'log', file: 'CHRONICLE.LOG', icon: 'quill' },
];

const AREA_ICON: Record<Area, IconName> = { code: 'code', community: 'community', work: 'work', life: 'life' };

const REALMS = [
  { tz: 'Europe/Amsterdam', code: 'AMS' },
  { tz: 'America/New_York', code: 'NYC' },
  { tz: 'America/Los_Angeles', code: 'CAL' },
  { tz: 'Australia/Sydney', code: 'SYD' },
];

const WX: Record<WeatherKind, { glyph: string; text: string }> = {
  clear: { glyph: '☼', text: 'clear' },
  partly: { glyph: '◐', text: 'partly cloudy' },
  cloudy: { glyph: '▒', text: 'overcast' },
  fog: { glyph: '≋', text: 'fog' },
  drizzle: { glyph: '⁘', text: 'drizzle' },
  rain: { glyph: '⁞', text: 'rain' },
  snow: { glyph: '✻', text: 'snow' },
  storm: { glyph: 'ϟ', text: 'storm' },
};

function daysAgo(d?: string): number | null {
  if (!d) return null;
  const t = Date.parse(d);
  return Number.isNaN(t) ? null : Math.floor((Date.now() - t) / 864e5);
}
function agoTime(d?: string): string {
  if (!d) return '';
  const t = Date.parse(d);
  if (Number.isNaN(t)) return '';
  const m = Math.floor((Date.now() - t) / 6e4);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.floor(h / 24);
  return days < 30 ? `${days}d ago` : `${Math.round(days / 30)}mo ago`;
}
const fmtDate = (d?: string) => {
  const t = Date.parse(d ?? '');
  return Number.isNaN(t) ? '' : new Date(t).toLocaleString('en-GB', { timeZone: 'Europe/Amsterdam', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};
const repoSlug = (u: string) => /github\.com\/([^/\s]+)\/([^/\s#?]+)/i.exec(u)?.slice(1).join('/').replace(/\.git$/, '') ?? '';
/** 0..1 "heat": how recently a quest was touched (1 = just now, 0 = gone cold at STALE_DAYS). */
const heatOf = (p: BoardProject) => {
  const t = Date.parse(p.updatedAt ?? '');
  if (Number.isNaN(t)) return 0;
  return Math.max(0, 1 - (Date.now() - t) / (STALE_DAYS * 864e5));
};
const meter = (pct: number, cls = '') => `<span class="tm-meter ${cls} ${pct >= 80 ? 'hi' : pct >= 60 ? 'mid' : ''}"><i style="width:${Math.max(0, Math.min(100, pct))}%"></i></span>`;

/**
 * NIGHT//DESK: the Project Board as a retro CRT desktop OS. Windows with striped title bars,
 * achievement-style quest tiles, a boot sequence, tactile feedback, and a light RPG voice.
 */
export class Terminal {
  private readonly root: HTMLDivElement;
  private state: BoardState;
  private weather?: Weather;
  private view: View = 'quests';
  private area: Area | 'all' = 'all';
  private att: AttentionKey | '' = '';
  private q = '';
  private topic = 'all';
  private reminderOffset = 0;
  private modal?: Modal;
  private pickedColor = '';
  private log: string[] = [];
  private openState = false;
  private clockTimer?: number;
  private bootTimer?: number;
  private dragId?: string;
  private dragGroup?: Area;
  private armed = new Map<string, number>();
  private minimized = new Set<SideWin>();
  private maximized?: string;
  private lastType = 0;

  constructor(private readonly store: BoardStore, private readonly onExit: () => void) {
    this.state = store.get();
    this.root = document.createElement('div');
    this.root.className = 'tm';
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Night Desk');
    document.body.appendChild(this.root);
    this.buildShell();
    store.subscribe((s) => {
      this.state = s;
      if (this.openState) this.renderDynamic();
    });
    this.root.addEventListener('click', (e) => void this.onClick(e));
    this.root.addEventListener('input', (e) => this.onInput(e));
    this.root.addEventListener('submit', (e) => void this.onSubmit(e));
    this.root.addEventListener('keydown', (e) => this.onKey(e));
    this.root.addEventListener('dragstart', (e) => this.onDragStart(e));
    this.root.addEventListener('dragover', (e) => this.onDragOver(e));
    this.root.addEventListener('drop', (e) => e.preventDefault());
    this.root.addEventListener('dragend', () => void this.onDragEnd());
  }

  get isOpen(): boolean {
    return this.openState;
  }

  setWeather(w: Weather): void {
    this.weather = w;
    if (this.openState) {
      this.renderMenubar();
      this.renderSide();
      this.narrate();
    }
  }

  open(view?: View): void {
    if (view) this.view = view;
    this.openState = true;
    this.root.hidden = false;
    this.root.classList.remove('off');
    void this.root.offsetWidth;
    this.root.classList.add('on');
    this.renderDynamic();
    this.tickClocks();
    this.clockTimer = window.setInterval(() => this.tickClocks(), 1000);
    this.boot();
  }

  close(): Promise<void> {
    this.openState = false;
    window.clearInterval(this.clockTimer);
    window.clearTimeout(this.bootTimer);
    this.closeModal(true);
    feedback('close');
    this.root.classList.remove('on');
    this.root.classList.add('off');
    return new Promise((res) => window.setTimeout(() => {
      if (!this.openState) this.root.hidden = true;
      res();
    }, 380));
  }

  // ---------------------------------------------------------------------------
  // Shell

  private $<T extends Element>(sel: string): T | null {
    return this.root.querySelector<T>(sel);
  }

  private win(id: string, title: string, iconName: IconName, body: string, extra = '', controls: ('min' | 'max' | 'close')[] = ['min', 'max', 'close']): string {
    return `<section class="tm-win ${extra}" data-win="${id}" aria-label="${esc(title)}">
      <header class="tm-wbar"><span class="tm-wicon">${icon(iconName, 14)}</span><span class="tm-wtitle">${esc(title)}</span><span class="tm-wstripes"></span>
        <span class="tm-wctrls">${controls.map((c) => `<button class="tm-wbtn" data-wctl="${c}" data-target="${id}" aria-label="${c === 'min' ? 'Minimize' : c === 'max' ? 'Maximize' : 'Close'} ${esc(title)}">${c === 'min' ? '_' : c === 'max' ? '□' : '×'}</button>`).join('')}</span></header>
      <div class="tm-wbody">${body}</div>
    </section>`;
  }

  private buildShell(): void {
    this.root.innerHTML = `
      <div class="tm-screen">
        <div class="tm-boot" aria-hidden="true"></div>
        <nav class="tm-rail" aria-label="Sections">
          <span class="tm-railmark">${icon('eye', 30)}</span>
          ${VIEWS.map((v) => `<button class="tm-railbtn" data-view="${v.id}" title="${v.label} (${v.key})" aria-label="${v.label}">${icon(v.icon, 30)}</button>`).join('')}
          <button class="tm-railbtn" data-act="sound" title="Sound" aria-label="Toggle sound">${icon('gear', 30)}</button>
          <span class="tm-railorn">${ORN_V}</span>
        </nav>
        <span class="tm-orn tl">${ORN_C}</span><span class="tm-orn tr">${ORN_C}</span><span class="tm-orn bl">${ORN_C}</span><span class="tm-orn br">${ORN_C}</span>
        <header class="tm-menubar"></header>
        <div class="tm-desktop" style="--wall:url(${dungeonUrl})">
          <section class="tm-realm" aria-label="The realm">
            <img class="tm-realmart" src="${realmUrl}" alt="" />
            <div class="tm-realmfade"></div>
            <div class="tm-narrate"><span class="tm-nc tl"></span><span class="tm-nc tr"></span><span class="tm-nc bl"></span><span class="tm-nc br"></span><p class="tm-ntext"></p></div>
            <img class="tm-realmeyes" src="${eyesUrl}" alt="" />
            <span class="tm-orn sm tl">${ORN_C}</span><span class="tm-orn sm tr">${ORN_C}</span>
            <div class="tm-realmtag">THE_REALM.PCX</div>
          </section>
          ${this.win('main', 'QUESTS.EXE', 'code', `<div class="tm-sigil" aria-hidden="true">${SIGIL}</div><div class="tm-ruin" aria-hidden="true">${RUIN}</div><div class="tm-tabs" role="tablist"></div><div class="tm-toolbar"></div><div class="tm-content" tabindex="-1"></div>`, 'tm-main', ['min', 'max', 'close'])}
          <div class="tm-side">${SIDE.map((s, i) => this.win(s.id, s.file, s.icon, `<div class="tm-sidebody" data-side="${s.id}"></div>`, `tm-sidewin`).replace('class="tm-win', `style="--d:${0.12 + (i + 1) * 0.09}s" class="tm-win`)).join('')}</div>
        </div>
        <footer class="tm-taskbar">
          <form class="tm-cmd" autocomplete="off"><label><span class="tm-prompt">C:\\QUESTS&gt;</span><input name="cmd" placeholder="help" spellcheck="false" aria-label="Command line" /></label></form>
          <div class="tm-tasks"></div>
          <div class="tm-log" aria-live="polite"></div>
        </footer>
        <div class="tm-scrim"></div>
        <div class="tm-modalwrap"></div>
        <div class="tm-toasts" role="status"></div>
        <div class="tm-glare" aria-hidden="true"></div>
      </div>`;
  }

  // ---------------------------------------------------------------------------
  // Boot: monitored line + spinner → WELCOME BACK card → windows cascade in.

  private boot(): void {
    const el = this.$<HTMLDivElement>('.tm-boot')!;
    const desk = this.$<HTMLElement>('.tm-desktop')!;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let quick = false;
    try {
      quick = sessionStorage.getItem('nd-booted') === '1' || new URLSearchParams(location.search).has('quickboot');
      sessionStorage.setItem('nd-booted', '1');
    } catch { /* ignore */ }
    desk.classList.remove('cascade');
    const live = this.live();
    const you = live.filter((p) => attentionOf(p) === 'you').length;
    const wait = live.filter((p) => attentionOf(p) === 'waiting').length;
    const finish = () => {
      window.clearTimeout(this.bootTimer);
      el.className = 'tm-boot done';
      void desk.offsetWidth;
      desk.classList.add('cascade');
      window.setTimeout(() => this.$<HTMLInputElement>('.tm-cmd input')?.focus({ preventScroll: true }), 500);
      this.say(you ? `> ${you} quest${you > 1 ? 's' : ''} await${you > 1 ? '' : 's'} your hand. type help.` : '> the realm is quiet. type help.');
    };
    if (reduced || quick) {
      el.className = 'tm-boot done';
      feedback('open');
      return finish();
    }
    feedback('boot');
    el.className = 'tm-boot';
    el.innerHTML = `
      <div class="tm-b1">
        <p class="tm-monitored">&gt; This connection is monitored for your safety.</p>
        <div class="tm-spinner"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="38" class="track"/><circle cx="50" cy="50" r="38" class="arc"/></svg></div>
        <p class="tm-loading">LOADING QUEST LOG <span class="pct">0%</span></p>
        <p class="tm-loading2">uplink AMS-01 · ${live.length} quests · ${this.state.notes.length} scrolls</p>
      </div>
      <div class="tm-b2">
        <div class="tm-welcome">
          <div class="tm-wtop"><h1>WELCOME<br>BACK!</h1><div class="tm-wicons">${icon('computer', 56)}${icon('cassette', 46)}</div></div>
          <div class="tm-rainbow"><i></i><i></i><i></i><i></i></div>
          <p>Great to see you again, ${esc(this.state.projects.find((p) => p.updatedBy)?.updatedBy ?? 'adventurer')}.</p>
          <p class="dim">${you ? `<b class="you">${you}</b> quest${you > 1 ? 's' : ''} need${you > 1 ? '' : 's'} you` : 'no quests need you'}${wait ? ` · <b class="wait">${wait}</b> awaiting ravens` : ''}.</p>
          <button class="tm-btn primary block" data-act="enter">ENTER THE DESK <span>→</span></button>
          <p class="tm-skip">press any key</p>
        </div>
      </div>`;
    el.classList.add('play');
    const pct = el.querySelector('.pct')!;
    const t0 = performance.now();
    const tick = () => {
      const k = Math.min(1, (performance.now() - t0) / 1100);
      pct.textContent = `${Math.round(k * 100)}%`;
      if (k < 1 && el.classList.contains('play')) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    this.bootTimer = window.setTimeout(() => {
      el.classList.add('welcome');
      feedback('achieve');
      this.bootTimer = window.setTimeout(finish, 2200);
    }, 1250);
    const skip = (e: Event) => {
      if (!this.openState || el.classList.contains('done')) return;
      e.preventDefault();
      finish();
    };
    el.addEventListener('click', skip, { once: true });
    const keySkip = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return;
      window.removeEventListener('keydown', keySkip, true);
      skip(e);
    };
    window.addEventListener('keydown', keySkip, true);
  }

  private say(...lines: string[]): void {
    this.log = [...this.log, ...lines].slice(-2);
    const el = this.$('.tm-log');
    if (el) el.innerHTML = this.log.map((l) => `<p>${esc(l)}</p>`).join('');
  }

  /** Achievement-style popup. */
  private toast(title: string, sub = '', iconName: IconName = 'scroll', sound: 'success' | 'achieve' | 'tap' = 'success'): void {
    feedback(sound);
    const box = this.$<HTMLDivElement>('.tm-toasts')!;
    const el = document.createElement('div');
    el.className = 'tm-toast';
    el.innerHTML = `<span class="i">${icon(iconName, 34)}</span><span><b>${esc(title)}</b>${sub ? `<em>${esc(sub)}</em>` : ''}</span>`;
    box.appendChild(el);
    window.setTimeout(() => el.classList.add('out'), 2300);
    window.setTimeout(() => el.remove(), 2700);
  }

  private shake(el: Element | null): void {
    if (!el) return;
    el.classList.remove('tm-shake');
    void (el as HTMLElement).offsetWidth;
    el.classList.add('tm-shake');
    feedback('error');
  }

  // ---------------------------------------------------------------------------
  // Render

  /** Text-adventure narration over the dungeon banner, typed out letter by letter. */
  private narrate(): void {
    const el = this.$<HTMLElement>('.tm-ntext');
    if (!el) return;
    const live = this.live();
    const you = live.filter((p) => attentionOf(p) === 'you');
    const wait = live.filter((p) => attentionOf(p) === 'waiting');
    const w = this.weather;
    const lines = [
      `${live.length} screens hum in the dark of the room in which you sit.`,
      you.length
        ? `${you.length === 1 ? `one of them, ${you[0].name.toLowerCase()},` : `${you.length} of them`} flicker${you.length === 1 ? 's' : ''} red and demand${you.length === 1 ? 's' : ''} your hand.`
        : 'none of them demand your hand tonight.',
      wait.length ? `a raven is still out, carrying word for ${wait[0].waitingOn.toLowerCase() || 'someone'}.` : '',
      w ? `beyond the glass, ${WX[w.kind].text} over amsterdam. ${Math.round(w.temp)} degrees.` : '',
    ].filter(Boolean);
    const text = lines.join(' ');
    if (el.dataset.text === text) return;
    el.dataset.text = text;
    window.clearInterval((el as unknown as { _t: number })._t);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      el.textContent = text;
      return;
    }
    let i = 0;
    el.textContent = '';
    (el as unknown as { _t: number })._t = window.setInterval(() => {
      i = Math.min(text.length, i + 2);
      el.textContent = text.slice(0, i);
      if (i >= text.length) window.clearInterval((el as unknown as { _t: number })._t);
    }, 28);
  }

  private renderDynamic(): void {
    this.narrate();
    this.renderMenubar();
    this.renderMain();
    this.renderSide();
    this.renderTasks();
    if (this.modal) this.renderModal();
  }

  private live(): BoardProject[] {
    return this.state.projects.filter((p) => p.status !== 'archived');
  }

  private tickClocks(): void {
    const el = this.$('.tm-clocks');
    if (!el) return;
    const now = new Date();
    el.innerHTML = REALMS.map((r, i) => {
      const t = new Intl.DateTimeFormat('en-GB', { timeZone: r.tz, hour: '2-digit', minute: '2-digit', second: i === 0 ? '2-digit' : undefined, hourCycle: 'h23' }).format(now);
      return `<span class="${i === 0 ? 'home' : ''}"><i>${r.code}</i>${t}</span>`;
    }).join('');
  }

  private renderMenubar(): void {
    const el = this.$('.tm-menubar');
    if (!el) return;
    const w = this.weather;
    const u = this.state.usage;
    el.innerHTML = `
      <div class="tm-logo"><span class="tm-jp">ナイト・デスク</span><b>NIGHT//DESK</b></div>
      <div class="tm-board"><span class="tm-pipe"></span>PROJECT BOARD // v0.9.3</div>
      <div class="tm-clocks" aria-label="World clocks"></div>
      <div class="tm-mwx">${w ? `<span class="g">${WX[w.kind].glyph}</span><b>${Math.round(w.temp)}°</b><span class="dim">${WX[w.kind].text}</span>` : '<span class="dim">no signal</span>'}</div>
      ${u ? `<div class="tm-mmana" title="Claude usage"><span>SES</span>${meter(u.session.pct)}<span>${u.session.pct}%</span><span>WK</span>${meter(u.week.pct)}<span>${u.week.pct}%</span></div>` : ''}
      <button class="tm-mbtn" data-act="sound" aria-label="${isMuted() ? 'Unmute' : 'Mute'} sounds" title="Sound">${isMuted() ? '♪̸' : '♪'}</button>
      <button class="tm-mbtn power" data-act="exit" aria-label="Back to the desk" title="Back to the desk (Esc)">⏻</button>`;
    this.tickClocks();
  }

  private renderMain(): void {
    const v = VIEWS.find((x) => x.id === this.view)!;
    const win = this.$<HTMLElement>('[data-win="main"]');
    if (!win) return;
    win.querySelector('.tm-wtitle')!.textContent = v.file;
    win.querySelector('.tm-wicon')!.innerHTML = icon(v.icon, 14);
    const s = this.state;
    const counts: Record<View, string> = {
      quests: String(this.live().length), scrolls: String(s.notes.length), inbox: String(s.inbox.length),
      vault: String(s.projects.filter((p) => p.status === 'archived').length), usage: s.usage ? `${s.usage.week.pct}%` : '—',
    };
    this.$('.tm-tabs')!.innerHTML = VIEWS.map((x) => `<button role="tab" aria-selected="${x.id === this.view}" class="tm-tab ${x.id === this.view ? 'on' : ''}" data-view="${x.id}" title="${x.label} (${x.key})">${x.label}<i>${counts[x.id]}</i></button>`).join('');
    this.root.querySelectorAll<HTMLElement>('.tm-railbtn[data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === this.view));
    this.renderToolbar();
    this.renderContent();
  }

  private renderToolbar(): void {
    const el = this.$('.tm-toolbar');
    if (!el) return;
    if (this.view === 'quests') {
      const counts: Record<string, number> = { all: this.live().length };
      this.live().forEach((p) => (counts[p.category] = (counts[p.category] ?? 0) + 1));
      const ac = { you: 0, waiting: 0, fine: 0 };
      this.live().forEach((p) => ac[attentionOf(p)]++);
      const existing = this.$<HTMLInputElement>('.tm-search');
      const keepFocus = document.activeElement === existing;
      el.innerHTML = `
        <div class="tm-filters">
          ${(['you', 'waiting', 'fine'] as AttentionKey[]).map((a) => `<button class="tm-att-chip ${ATT[a].cls} ${this.att === a ? 'on' : ''}" data-att="${a}"><span>${ATT[a].glyph}</span><b>${ac[a]}</b>${ATT[a].label}</button>`).join('')}
          <span class="tm-sep"></span>
          ${[['all', 'ALL'], ...Object.entries(AREAS).map(([k, v]) => [k, v.toUpperCase()])].filter(([k]) => k === 'all' || counts[k]).map(([k, l]) =>
            `<button class="tm-chip ${this.area === k ? 'on' : ''}" data-area="${k}" style="--c:${k === 'all' ? 'var(--g)' : AREA_COLOR[k as Area]}">${l}<i>${counts[k] ?? 0}</i></button>`).join('')}
        </div>
        <div class="tm-tright"><label class="tm-searchwrap"><span aria-hidden="true">⌕</span><input class="tm-search" placeholder="search quests  /" value="${esc(this.q)}" aria-label="Search quests" /></label>
        <button class="tm-btn primary" data-act="new">+ NEW QUEST</button></div>`;
      if (keepFocus) {
        const sIn = this.$<HTMLInputElement>('.tm-search');
        sIn?.focus();
        sIn?.setSelectionRange(sIn.value.length, sIn.value.length);
      }
    } else if (this.view === 'scrolls') {
      const topics = [...new Set(this.state.notes.map((n) => n.topic || 'General'))].sort();
      el.innerHTML = `<div class="tm-filters">${topics.length > 1 ? [['all', 'ALL'], ...topics.map((t) => [t, t.toUpperCase()])].map(([k, l]) => `<button class="tm-chip ${this.topic === k ? 'on' : ''}" data-topic="${esc(k)}">${esc(l)}</button>`).join('') : ''}</div>
        <div class="tm-tright"><button class="tm-btn primary" data-act="new-note">+ NEW SCROLL</button></div>`;
    } else {
      const sub: Record<View, string> = { quests: '', scrolls: '', inbox: 'loose ideas — promote one to a quest when it is real', vault: 'sealed quests', usage: 'Claude usage this session and week' };
      el.innerHTML = `<p class="tm-sub">${sub[this.view]}</p>`;
    }
  }

  private filtered(): boolean {
    return this.area !== 'all' || !!this.q || !!this.att;
  }

  private renderContent(): void {
    const el = this.$('.tm-content');
    if (!el) return;
    const html = { quests: () => this.questsHTML(), scrolls: () => this.scrollsHTML(), inbox: () => this.inboxHTML(), vault: () => this.vaultHTML(), usage: () => this.usageHTML() }[this.view]();
    el.innerHTML = html;
  }

  private questsHTML(): string {
    const q = this.q.toLowerCase();
    const rest = this.live()
      .filter((p) => this.area === 'all' || p.category === this.area)
      .filter((p) => !this.att || attentionOf(p) === this.att)
      .filter((p) => !q || [p.name, p.nextAction, p.lastStopped, p.notes, p.waitingOn].join(' ').toLowerCase().includes(q));
    const groups = [...this.state.groups, ...(Object.keys(AREAS) as Area[]).filter((g) => !this.state.groups.includes(g))];
    const drag = !this.filtered();
    let html = '';
    let i = 0;
    for (const g of groups) {
      const list = rest.filter((p) => p.category === g).sort((a, b) => (a.order ?? 1e6) - (b.order ?? 1e6) || a.name.localeCompare(b.name));
      if (!list.length && this.filtered()) continue;
      html += `<section class="tm-group" data-group="${g}" style="--c:${AREA_COLOR[g]}">
        <div class="tm-glabel" ${drag ? 'draggable="true"' : ''} data-gdrag="${g}"><span class="h" aria-hidden="true">⋮⋮</span>${AREAS[g].toUpperCase()}<i>${list.length}</i><span class="rule"></span></div>
        <div class="tm-tiles" data-group="${g}">${list.map((p) => this.tileHTML(p, drag, i++)).join('') || '<div class="tm-drop">drop a quest here</div>'}</div>
      </section>`;
    }
    return html || `<p class="tm-empty">&gt; no quests answer${this.q ? ` to “${esc(this.q)}”` : ''}. the room is quiet.</p>`;
  }

  private tileHTML(p: BoardProject, drag: boolean, i: number): string {
    const a = attentionOf(p);
    const A = ATT[a];
    const col = COLORS[p.color] ?? AREA_COLOR[p.category];
    const heat = heatOf(p);
    const n = daysAgo(p.updatedAt);
    const cold = n !== null && n >= STALE_DAYS;
    const why = a === 'waiting' ? `waiting on ${p.waitingOn || 'someone'}` : p.nextAction;
    const gh = p.github;
    const jump = okUrl(p.claudeUrl) ? p.claudeUrl : okUrl(p.repoUrl) ? p.repoUrl : '';
    const caption = a === 'waiting' ? `Awaiting a raven from ${p.waitingOn || 'someone'}…` : cold ? 'Going cold…' : A.caption;
    return `<div class="tm-tilewrap" style="--i:${i}">
      <article class="tm-tile att-${A.cls}" style="--c:${col}" data-id="${esc(p.id)}" tabindex="0" ${drag ? 'draggable="true"' : ''} aria-label="${esc(p.name)}: ${A.label.toLowerCase()}">
        <div class="tm-heat" title="Heat: how recently this quest was touched">${meter(Math.round(heat * 100), 'heat')}</div>
        <div class="tm-tmeta"><span class="tm-att ${A.cls}"><span>${A.glyph}</span>${A.label}</span><span>${n === null ? '—' : agoTime(p.updatedAt)}</span></div>
        <div class="tm-ticon">${icon(AREA_ICON[p.category], 64, 'var(--c)', 'var(--hi)')}</div>
        <h3>${esc(p.name)}</h3>
        ${why ? `<p class="tm-why">${esc(why)}</p>` : '<p class="tm-why dim">—</p>'}
        <div class="tm-tfoot">
          <span class="tm-gh">${gh?.openIssues ? `⌥ ${gh.openIssues.length}${gh.openPRs ? ` · PR ${gh.openPRs}` : ''}` : p.status === 'parked' ? 'parked' : ''}</span>
          <span class="tm-tbtns"><button class="tm-ico" data-edit="${esc(p.id)}" aria-label="Configure ${esc(p.name)}" title="Configure">⚙</button>
          ${jump ? `<a class="tm-jump" href="${esc(jump)}" target="_blank" rel="noopener noreferrer" title="Jump in">JUMP IN ▸</a>` : ''}</span>
        </div>
      </article>
      ${caption ? `<p class="tm-caption ${A.cls}${cold ? ' cold' : ''}">${esc(caption)}</p>` : ''}
    </div>`;
  }

  private scrollsHTML(): string {
    const notes = this.state.notes;
    const topics = [...new Set(notes.map((n) => n.topic || 'General'))].sort();
    let html = '';
    for (const t of topics) {
      if (this.topic !== 'all' && this.topic !== t) continue;
      const g = notes.filter((n) => (n.topic || 'General') === t).sort((a, b) => Number(b.pinned) - Number(a.pinned) || (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
      html += `<section class="tm-group"><div class="tm-glabel static">${esc(t.toUpperCase())}<i>${g.length}</i><span class="rule"></span></div>
        <div class="tm-notes">${g.map((n) => `<button class="tm-note ${n.pinned ? 'pinned' : ''}" data-note="${esc(n.id)}"><span class="t">${esc(n.text)}</span><span class="f">${n.remind ? '<span title="In the daily omen">↻</span>' : ''}${n.pinned ? '<span title="Pinned">▲</span>' : ''}</span></button>`).join('')}</div></section>`;
    }
    return html || '<p class="tm-empty">&gt; no scrolls yet. write one with “+ NEW SCROLL” or type: note &lt;text&gt;</p>';
  }

  private inboxHTML(): string {
    const items = this.state.inbox;
    return `<div class="tm-inv">
      <ul class="tm-slots">${items.map((it, i) => `<li class="tm-slot"><span class="b">${icon('chest', 22)}</span><span class="t">${esc(it.text)}</span><span class="d">${esc(it.added)}</span>
        <button class="tm-btn sm" data-promote="${i}">→ QUEST</button><button class="tm-ico" data-rm="${i}" aria-label="Discard">✕</button></li>`).join('') || '<li class="tm-empty">&gt; your pack is empty. a rare and peaceful thing.</li>'}</ul>
      <form class="tm-inline" data-form="inbox"><span>&gt;</span><input name="idea" placeholder="capture an idea…" aria-label="Capture an idea" /><button class="tm-btn">STOW</button></form>
    </div>`;
  }

  private vaultHTML(): string {
    const arch = this.state.projects.filter((p) => p.status === 'archived').sort((a, b) => (b.archivedAt ?? '').localeCompare(a.archivedAt ?? ''));
    if (!arch.length) return '<p class="tm-empty">&gt; the vault is empty.</p>';
    return `<table class="tm-table"><thead><tr><th>QUEST</th><th>SEALED</th><th>WHY</th><th>LAST STATE</th><th></th></tr></thead><tbody>
      ${arch.map((p) => `<tr><td>${esc(p.name)}</td><td>${esc(p.archivedAt ?? '')}</td><td>${esc(p.archiveReason || '—')}</td><td>${esc(p.lastStopped || '—')}</td><td><button class="tm-btn sm" data-unarch="${esc(p.id)}">UNSEAL</button></td></tr>`).join('')}
    </tbody></table>`;
  }

  private usageHTML(): string {
    const u = this.state.usage;
    if (!u) return '<p class="tm-empty">&gt; no mana readings yet.</p>';
    return `<div class="tm-usage">
      ${u.forecast ? `<p class="tm-warn">⚠ ${esc(u.forecast)}</p>` : ''}
      <div class="tm-upair">
        <div class="tm-ucard"><div class="tm-uhead">${icon('mana', 28)}<span>CURRENT SESSION</span></div><div class="big">${u.session.pct}%</div>${meter(u.session.pct, 'lg')}<div class="dim">resets ${esc(u.session.resets)}</div></div>
        <div class="tm-ucard"><div class="tm-uhead">${icon('mana', 28)}<span>THIS WEEK</span></div><div class="big">${u.week.pct}%</div>${meter(u.week.pct, 'lg')}<div class="dim">resets ${esc(u.week.resets)}${u.plan ? ` · ${esc(u.plan)} plan` : ''}</div></div>
      </div>
      <div class="tm-ucard"><div class="tm-uhead"><span>THIS WEEK BY PRODUCT</span></div>
        ${u.byProduct.map((r) => `<div class="tm-urow"><span>${esc(r.name)}</span>${meter(r.pct)}<span>${r.pct}%</span></div>`).join('')}</div>
      <p class="dim">captured ${esc(agoTime(u.capturedAt))} · ${esc(fmtDate(u.capturedAt))}</p>
    </div>`;
  }

  private renderSide(): void {
    const set = (id: SideWin, html: string) => {
      const el = this.$(`[data-side="${id}"]`);
      if (el) el.innerHTML = html;
    };
    const pool = this.state.notes.filter((n) => n.remind).sort((a, b) => a.id.localeCompare(b.id));
    const dayIdx = Math.floor(Date.now() / 864e5);
    const rem = pool.length ? pool[(((dayIdx + this.reminderOffset) % pool.length) + pool.length) % pool.length] : undefined;
    set('omen', `${rem ? `<p class="tm-omen">“${esc(rem.text)}”</p><p class="dim">— ${esc(rem.topic || 'General')}</p>` : '<p class="dim">no scrolls marked for the daily omen.</p>'}
      <button class="tm-btn sm" data-act="next-rem">ANOTHER ↻</button>`);
    const w = this.weather;
    set('sky', w ? `<div class="tm-wxbig"><span class="g">${WX[w.kind].glyph}</span><b>${Math.round(w.temp)}°</b><span>${WX[w.kind].text}<em>Amsterdam · wind ${Math.round(w.wind)} km/h${w.live ? '' : ' · offline'}</em></span></div>
      <div class="tm-wxrow"><span>TODAY</span><span>${WX[w.today.kind].glyph}</span><span>${Math.round(w.today.max)}° / ${Math.round(w.today.min)}°</span><span>${Math.round(w.today.rainChance)}% rain</span></div>
      <div class="tm-wxrow"><span>TMRW</span><span>${WX[w.tomorrow.kind].glyph}</span><span>${Math.round(w.tomorrow.max)}° / ${Math.round(w.tomorrow.min)}°</span><span>${Math.round(w.tomorrow.rainChance)}% rain</span></div>` : '<p class="dim">no signal from the sky.</p>');
    const sch = this.state.schedule;
    const now = Date.now();
    const dayKey = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(d);
    const today = dayKey(new Date());
    const tomorrow = dayKey(new Date(now + 864e5));
    let last = '';
    const events = (sch?.events ?? []).filter((e) => Date.parse(e.start) > now - 3600_000).sort((a, b) => Date.parse(a.start) - Date.parse(b.start)).slice(0, 5).map((e) => {
      const d = new Date(e.start);
      const k = dayKey(d);
      const label = k === today ? 'TODAY' : k === tomorrow ? 'TOMORROW' : new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', weekday: 'short', day: 'numeric', month: 'short' }).format(d).toUpperCase();
      const head = label !== last ? `<div class="tm-day">${label}</div>` : '';
      last = label;
      const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
      const t = `${e.title} ${e.location ?? ''}`.toLowerCase();
      const ic: IconName = /coffee|brunch|lunch|dinner|drink|café|cafe/.test(t) ? 'cup' : /boulder|climb|hike|run|gym|walk/.test(t) ? 'mountain' : /stream|live|broadcast|radio/.test(t) ? 'broadcast' : 'computer';
      return `${head}<div class="tm-ev"><span>${time}</span><span class="tm-evic">${icon(ic, 18)}</span><span>${esc(e.title)}${e.location ? `<em>${esc(e.location)}</em>` : ''}</span></div>`;
    }).join('');
    set('ledger', `${events || '<p class="dim">no entries.</p>'}${sch ? `<p class="dim tm-src">${sch.source === 'sample' ? 'sample entries · filled by the Claude schedule' : `synced ${esc(agoTime(sch.capturedAt))}`}</p>` : ''}`);
    const feed = [...this.state.projects].filter((p) => p.updatedAt).sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')).slice(0, 5);
    set('log', feed.map((p) => `<button class="tm-feed" data-open="${esc(p.id)}"><span class="dot" style="--c:${COLORS[p.color] ?? AREA_COLOR[p.category]}"></span><span>${esc(p.name)}</span><em>${esc(agoTime(p.updatedAt))}</em></button>`).join(''));
    this.root.querySelectorAll<HTMLElement>('.tm-sidewin').forEach((w) => w.classList.toggle('min', this.minimized.has(w.dataset.win as SideWin)));
  }

  private renderTasks(): void {
    const el = this.$('.tm-tasks');
    if (!el) return;
    const ac = { you: 0, waiting: 0, fine: 0 };
    this.live().forEach((p) => ac[attentionOf(p)]++);
    el.innerHTML = `${[...this.minimized].map((id) => {
      const s = SIDE.find((x) => x.id === id)!;
      return `<button class="tm-task" data-restore="${id}" title="Restore ${s.file}">${icon(s.icon, 14)}${s.file}</button>`;
    }).join('')}
      <span class="tm-tstat you" title="Need you">! ${ac.you}</span><span class="tm-tstat wait" title="Waiting">◷ ${ac.waiting}</span><span class="tm-tstat fine" title="Steady">✓ ${ac.fine}</span>`;
  }

  // ---------------------------------------------------------------------------
  // Modal windows (inspect / configure / scroll)

  private openModal(m: Modal): void {
    const wasOpen = !!this.modal;
    this.modal = m;
    if (m.kind === 'edit') {
      const p = m.id ? this.state.projects.find((x) => x.id === m.id) : undefined;
      this.pickedColor = p?.color ?? '';
    }
    this.renderModal();
    const wrap = this.$<HTMLElement>('.tm-modalwrap')!;
    wrap.classList.add('open');
    if (!wasOpen) {
      wrap.classList.remove('pop');
      void wrap.offsetWidth;
      wrap.classList.add('pop');
    }
    this.$('.tm-scrim')!.classList.add('open');
    feedback('open');
    window.setTimeout(() => (wrap.querySelector<HTMLElement>('[autofocus]') ?? wrap.querySelector<HTMLElement>('.tm-modal button, .tm-modal input, .tm-modal textarea'))?.focus(), 160);
  }

  private closeModal(silent = false): void {
    if (!this.modal) return;
    this.modal = undefined;
    this.$<HTMLElement>('.tm-modalwrap')!.classList.remove('open', 'pop');
    this.$('.tm-scrim')!.classList.remove('open');
    if (!silent) feedback('close');
  }

  private renderModal(): void {
    const wrap = this.$<HTMLElement>('.tm-modalwrap');
    const m = this.modal;
    if (!wrap || !m) return;
    if (m.kind === 'inspect') {
      const p = this.state.projects.find((x) => x.id === m.id);
      if (!p) return this.closeModal(true);
      wrap.innerHTML = this.inspectHTML(p);
    } else if (m.kind === 'edit') {
      const p = m.id ? this.state.projects.find((x) => x.id === m.id) : undefined;
      wrap.innerHTML = this.editHTML(p, m.prefill);
    } else {
      const n = m.id ? this.state.notes.find((x) => x.id === m.id) : undefined;
      wrap.innerHTML = this.noteHTML(n, m.prefill);
    }
  }

  private modalWin(title: string, iconName: IconName, color: string, body: string, foot: string): string {
    return `<section class="tm-win tm-modal" style="--c:${color}" role="dialog" aria-label="${esc(title)}">
      <header class="tm-wbar"><span class="tm-wicon">${icon(iconName, 14)}</span><span class="tm-wtitle">${esc(title)}</span><span class="tm-wstripes"></span>
        <span class="tm-wctrls"><button class="tm-wbtn" data-act="close-modal" aria-label="Close">×</button></span></header>
      <div class="tm-wbody tm-mbody">${body}</div>
      <footer class="tm-mfoot">${foot}</footer>
    </section>`;
  }

  private inspectHTML(p: BoardProject): string {
    const a = attentionOf(p);
    const A = ATT[a];
    const col = COLORS[p.color] ?? AREA_COLOR[p.category];
    const sec = (t: string, v: string, empty: string) => `<div class="tm-field"><div class="tm-flabel">${t}</div><div class="tm-fval ${v ? '' : 'empty'}">${v ? esc(v).replace(/\n/g, '<br>') : empty}</div></div>`;
    const slug = repoSlug(p.repoUrl);
    const gh = p.github;
    let ghHTML = '';
    if (slug) {
      const issues = gh?.openIssues;
      ghHTML = `<div class="tm-ghbox"><div class="tm-flabel">GITHUB · ${esc(slug)}${issues ? `<span>${issues.length} open</span>` : ''}</div>
        ${issues ? (issues.length ? `<ul>${issues.slice(0, 12).map((i) => `<li><a href="${okUrl(i.url) ? esc(i.url) : '#'}" target="_blank" rel="noopener noreferrer"><b>#${esc(i.number)}</b> ${esc(i.title)}</a>${i.labels?.length ? `<em>${esc(i.labels.slice(0, 2).join(', '))}</em>` : ''}</li>`).join('')}</ul>` : '<p class="dim">no open issues. well met.</p>') : '<p class="dim">issues appear once GitHub is connected.</p>'}
        ${gh?.commits?.length ? `<div class="tm-flabel" style="margin-top:10px">LATEST ON MAIN</div><ul>${gh.commits.slice(0, 3).map((c) => `<li><a href="${okUrl(c.url) ? esc(c.url) : '#'}" target="_blank" rel="noopener noreferrer"><b>${esc(c.sha.slice(0, 7))}</b> ${esc(c.message.split('\n')[0])}</a><em>${esc(agoTime(c.date))}</em></li>`).join('')}</ul>` : ''}
        ${typeof gh?.openPRs === 'number' ? `<p class="dim">${gh.openPRs} open PR${gh.openPRs === 1 ? '' : 's'}</p>` : ''}
        <div class="tm-links"><a href="https://github.com/${esc(slug)}/issues" target="_blank" rel="noopener noreferrer">ISSUES ↗</a><a href="https://github.com/${esc(slug)}/pulls" target="_blank" rel="noopener noreferrer">PRS ↗</a><a href="https://github.com/${esc(slug)}" target="_blank" rel="noopener noreferrer">REPO ↗</a></div></div>`;
    } else if (p.category === 'code') {
      ghHTML = '<div class="tm-ghbox"><div class="tm-flabel">GITHUB</div><p class="dim">add the repo URL in ⚙ configure to see open issues here.</p></div>';
    }
    const heat = Math.round(heatOf(p) * 100);
    const body = `<div class="tm-ihero"><div class="tm-ticon">${icon(AREA_ICON[p.category], 72, col)}</div>
        <div><h2 style="color:${col}">${esc(p.name)}</h2><div class="tm-att ${A.cls} big"><span>${A.glyph}</span>${A.label}</div>
        <div class="tm-iheat"><span class="dim">HEAT</span>${meter(heat, 'heat')}<span class="dim">${heat}%</span></div></div></div>
      ${a === 'waiting' ? sec('WAITING ON', p.waitingOn, '—') : ''}
      ${sec('WHAT IT NEEDS FROM YOU', p.nextAction, 'nothing set')}
      ${sec('WHERE I STOPPED', p.lastStopped, '—')}
      ${ghHTML}
      ${p.notes ? sec('NOTES', p.notes, '') : ''}
      <p class="dim">${esc(AREAS[p.category])} · updated ${esc(agoTime(p.updatedAt)) || 'never'}${p.updatedBy ? ` by ${esc(p.updatedBy)}` : ''}${p.updatedAt ? ` · ${esc(fmtDate(p.updatedAt))}` : ''}</p>`;
    const foot = `<button class="tm-btn" data-edit="${esc(p.id)}">⚙ CONFIGURE</button>
      <span class="grow"></span>
      ${okUrl(p.repoUrl) && !slug ? `<a class="tm-btn" href="${esc(p.repoUrl)}" target="_blank" rel="noopener noreferrer">LINK ↗</a>` : ''}
      ${okUrl(p.claudeUrl) ? `<a class="tm-btn primary" href="${esc(p.claudeUrl)}" target="_blank" rel="noopener noreferrer">JUMP IN ▸</a>` : '<span class="dim">no Claude link yet</span>'}`;
    return this.modalWin(`INSPECT — ${fileName(p.name)}.QST`, AREA_ICON[p.category], col, body, foot);
  }

  private editHTML(p: BoardProject | undefined, prefill = ''): string {
    const v = p ?? { name: prefill, category: 'life' as Area, attention: '' as const, lastStopped: '', nextAction: '', waitingOn: '', claudeUrl: '', repoUrl: '', notes: '', color: '' };
    const opt = (val: string, label: string, cur: string) => `<option value="${val}" ${val === cur ? 'selected' : ''}>${label}</option>`;
    const body = `<form class="tm-form" data-form="project">
        <label>NAME<input name="name" required value="${esc(v.name)}" ${p ? '' : 'autofocus'} /></label>
        <div class="tm-frow"><label>AREA<select name="category">${(Object.keys(AREAS) as Area[]).map((k) => opt(k, AREAS[k], v.category)).join('')}</select></label>
          <label>ATTENTION<select name="attention">${opt('', 'Auto (from fields)', v.attention)}${opt('you', 'Needs you', v.attention)}${opt('waiting', 'Waiting on someone', v.attention)}${opt('fine', 'Steady', v.attention)}</select></label></div>
        <div><div class="tm-flabel">COLOUR</div><div class="tm-swatches">
          <button type="button" class="tm-sw none ${this.pickedColor ? '' : 'on'}" data-color="" title="Area default" aria-label="Area default colour">✕</button>
          ${Object.entries(COLORS).map(([k, c]) => `<button type="button" class="tm-sw ${this.pickedColor === k ? 'on' : ''}" data-color="${k}" title="${k}" aria-label="${k}" style="--c:${c}"></button>`).join('')}</div></div>
        <label>WHERE I STOPPED<textarea name="lastStopped" placeholder="the exact spot, so returning takes 30 seconds">${esc(v.lastStopped)}</textarea></label>
        <label>WHAT IT NEEDS FROM YOU<textarea name="nextAction" placeholder="why this plate needs you (shown on the tile)" ${p ? 'autofocus' : ''}>${esc(v.nextAction)}</textarea></label>
        <label>WAITING ON<input name="waitingOn" placeholder="person, reply, event… (optional)" value="${esc(v.waitingOn)}" /></label>
        <div class="tm-frow"><label>CLAUDE LINK<input name="claudeUrl" placeholder="https://claude.ai/…" value="${esc(v.claudeUrl)}" /></label>
          <label>REPO / OTHER LINK<input name="repoUrl" placeholder="https://github.com/…" value="${esc(v.repoUrl)}" /></label></div>
        <label>NOTES<textarea name="notes" placeholder="context">${esc(v.notes)}</textarea></label>
        ${p?.updatedAt ? `<p class="dim">last updated ${esc(fmtDate(p.updatedAt))} (${esc(agoTime(p.updatedAt))})${p.updatedBy ? ` by ${esc(p.updatedBy)}` : ''}</p>` : ''}
        <button type="submit" hidden></button>
      </form>`;
    const foot = `${p ? `<button class="tm-btn danger" data-act="archive" data-id="${esc(p.id)}">SEAL IN VAULT</button><button class="tm-btn ghost danger" data-act="delete" data-id="${esc(p.id)}">DELETE</button>` : ''}
      <span class="grow"></span><span class="dim tm-hint">ctrl+↵</span>
      <button class="tm-btn primary" data-act="save-project" data-id="${esc(p?.id ?? '')}">${p ? 'SAVE' : 'ACCEPT QUEST'} ▸</button>`;
    return this.modalWin(p ? `CONFIGURE — ${fileName(p.name)}.QST` : 'NEW_QUEST.QST', p ? AREA_ICON[p.category] : 'scroll', p ? (COLORS[p.color] ?? AREA_COLOR[p.category]) : 'var(--g)', body, foot);
  }

  private noteHTML(n: BoardNote | undefined, prefill = ''): string {
    const topics = [...new Set(this.state.notes.map((x) => x.topic).filter(Boolean))];
    const body = `<form class="tm-form" data-form="note">
        <label>TOPIC<input name="topic" list="tm-topics" placeholder="e.g. Mindset, Work" value="${esc(n?.topic ?? (this.topic !== 'all' ? this.topic : ''))}" /></label>
        <datalist id="tm-topics">${topics.map((t) => `<option value="${esc(t)}">`).join('')}</datalist>
        <label>SCROLL<textarea name="text" required autofocus style="min-height:150px" placeholder="something to remember or reflect on">${esc(n?.text ?? prefill)}</textarea></label>
        <label class="check"><input type="checkbox" name="remind" ${n ? (n.remind ? 'checked' : '') : 'checked'} /> include in the daily omen</label>
        <label class="check"><input type="checkbox" name="pinned" ${n?.pinned ? 'checked' : ''} /> pin to top</label>
        <button type="submit" hidden></button>
      </form>`;
    const foot = `${n ? `<button class="tm-btn ghost danger" data-act="delete-note" data-id="${esc(n.id)}">BURN SCROLL</button>` : ''}<span class="grow"></span>
      <button class="tm-btn primary" data-act="save-note" data-id="${esc(n?.id ?? '')}">SAVE ▸</button>`;
    return this.modalWin(n ? `${fileName(n.topic || 'SCROLL')}.TXT` : 'NEW_SCROLL.TXT', 'scroll', 'var(--amber)', body, foot);
  }

  // ---------------------------------------------------------------------------
  // Actions

  private async saveProject(id: string): Promise<void> {
    const f = this.$<HTMLFormElement>('form[data-form="project"]');
    if (!f) return;
    const val = (k: string) => (f.elements.namedItem(k) as HTMLInputElement).value.trim();
    const name = val('name');
    if (!name) {
      this.shake(this.$('.tm-modal'));
      (f.elements.namedItem('name') as HTMLInputElement).focus();
      return;
    }
    for (const k of ['claudeUrl', 'repoUrl']) {
      if (val(k) && !okUrl(val(k))) {
        this.shake(this.$('.tm-modal'));
        this.say('> the rune is malformed: links must start with https://');
        (f.elements.namedItem(k) as HTMLInputElement).focus();
        return;
      }
    }
    const before = id ? this.state.projects.find((p) => p.id === id) : undefined;
    const data: Partial<BoardProject> & { name: string } = {
      name, category: val('category') as Area, attention: val('attention') as BoardProject['attention'], lastStopped: val('lastStopped'),
      nextAction: val('nextAction'), waitingOn: val('waitingOn'), claudeUrl: val('claudeUrl'), repoUrl: val('repoUrl'), notes: val('notes'), color: this.pickedColor,
    };
    const nid = await this.store.saveProject(data, id || undefined);
    this.closeModal(true);
    if (!id) {
      this.toast('NEW QUEST ACCEPTED', name, AREA_ICON[data.category ?? 'life'], 'achieve');
      this.say(`> a new quest begins: ${name}.`);
      this.openModal({ kind: 'inspect', id: nid });
    } else {
      const after = this.state.projects.find((p) => p.id === id);
      const resolved = before && after && attentionOf(before) === 'you' && attentionOf(after) !== 'you';
      if (resolved) this.toast('SUMMONS ANSWERED', `${name} is steady again`, 'd20', 'achieve');
      else this.toast('QUEST LOG UPDATED', name, AREA_ICON[data.category ?? 'life']);
      this.say(`> the quest log of ${name} is amended.`);
    }
  }

  private arm(key: string, btn: HTMLElement, label: string): boolean {
    if (this.armed.has(key)) return true;
    const orig = btn.textContent ?? '';
    btn.textContent = label;
    btn.classList.add('armed');
    feedback('error');
    this.armed.set(key, window.setTimeout(() => {
      this.armed.delete(key);
      btn.textContent = orig;
      btn.classList.remove('armed');
    }, 3000));
    return false;
  }

  private async onClick(e: MouseEvent): Promise<void> {
    const t = e.target as HTMLElement;
    if (t.closest('a')) {
      feedback('tap');
      return;
    }
    if (t.classList.contains('tm-scrim')) return this.closeModal();
    const btn = t.closest<HTMLElement>('[data-act],[data-view],[data-att],[data-area],[data-topic],[data-edit],[data-note],[data-promote],[data-rm],[data-unarch],[data-color],[data-open],[data-wctl],[data-restore]');
    if (!btn) {
      const tile = t.closest<HTMLElement>('.tm-tile');
      if (tile) {
        tile.classList.add('pressed');
        window.setTimeout(() => tile.classList.remove('pressed'), 160);
        this.openModal({ kind: 'inspect', id: tile.dataset.id! });
      }
      return;
    }
    const d = btn.dataset;
    if (!d.act || !['save-project', 'save-note', 'archive', 'delete', 'delete-note', 'exit', 'enter'].includes(d.act)) feedback('tap');
    if (d.wctl) return this.windowControl(d.wctl, d.target!);
    if (d.restore) {
      this.minimized.delete(d.restore as SideWin);
      this.renderSide();
      this.renderTasks();
      const w = this.$<HTMLElement>(`[data-win="${d.restore}"]`);
      w?.classList.remove('restore');
      void w?.offsetWidth;
      w?.classList.add('restore');
      return;
    }
    if (d.view) return this.go(d.view as View);
    if (d.att !== undefined) {
      this.att = this.att === d.att ? '' : (d.att as AttentionKey);
      this.view = 'quests';
      return this.renderMain();
    }
    if (d.area) {
      this.area = d.area as Area | 'all';
      return this.renderMain();
    }
    if (d.topic) {
      this.topic = d.topic;
      return this.renderMain();
    }
    if (d.edit) return this.openModal({ kind: 'edit', id: d.edit });
    if (d.open) return this.openModal({ kind: 'inspect', id: d.open });
    if (d.note) return this.openModal({ kind: 'note', id: d.note });
    if (d.color !== undefined) {
      this.pickedColor = d.color;
      this.root.querySelectorAll('.tm-sw').forEach((s) => s.classList.toggle('on', (s as HTMLElement).dataset.color === d.color));
      return;
    }
    if (d.promote !== undefined) {
      const items = [...this.state.inbox];
      const [it] = items.splice(Number(d.promote), 1);
      await this.store.setInbox(items);
      this.say(`> “${it.text}” leaves your pack and takes shape as a quest.`);
      return this.openModal({ kind: 'edit', prefill: it.text });
    }
    if (d.rm !== undefined) {
      const items = [...this.state.inbox];
      const [it] = items.splice(Number(d.rm), 1);
      await this.store.setInbox(items);
      return this.say(`> you discard “${it.text}”.`);
    }
    if (d.unarch) {
      const p = this.state.projects.find((x) => x.id === d.unarch);
      await this.store.unarchive(d.unarch);
      this.toast('QUEST UNSEALED', p?.name ?? '', 'vault', 'achieve');
      return;
    }
    switch (d.act) {
      case 'enter': {
        const b = this.$<HTMLElement>('.tm-boot');
        b?.click();
        return;
      }
      case 'exit': return this.onExit();
      case 'sound':
        setMuted(!isMuted());
        this.renderMenubar();
        if (!isMuted()) feedback('success');
        return;
      case 'new': return this.openModal({ kind: 'edit' });
      case 'new-note': return this.openModal({ kind: 'note' });
      case 'close-modal': return this.closeModal();
      case 'next-rem': this.reminderOffset++; return this.renderSide();
      case 'save-project': return this.saveProject(d.id ?? '');
      case 'save-note': return this.saveNote(d.id ?? '');
      case 'archive': {
        if (!this.arm('archive', btn, 'REALLY SEAL?')) return;
        const p = this.state.projects.find((x) => x.id === d.id);
        await this.store.archive(d.id!);
        this.closeModal(true);
        this.toast('SEALED IN THE VAULT', p?.name ?? '', 'vault');
        return;
      }
      case 'delete':
        if (!this.arm('delete', btn, 'REALLY DELETE?')) return;
        await this.store.deleteProject(d.id!);
        this.closeModal(true);
        this.toast('QUEST ABANDONED', '', 'scroll', 'tap');
        return;
      case 'delete-note':
        if (!this.arm('delete-note', btn, 'REALLY BURN?')) return;
        await this.store.deleteNote(d.id!);
        this.closeModal(true);
        this.toast('SCROLL BURNED', '', 'scroll', 'tap');
        return;
    }
  }

  private windowControl(ctl: string, target: string): void {
    if (target === 'main') {
      if (ctl === 'close' || ctl === 'min') return this.onExit();
    } else if (ctl === 'min' || ctl === 'close') {
      const w = this.$<HTMLElement>(`[data-win="${target}"]`);
      w?.classList.add('minimizing');
      feedback('close');
      window.setTimeout(() => {
        w?.classList.remove('minimizing');
        this.minimized.add(target as SideWin);
        this.renderSide();
        this.renderTasks();
      }, 220);
      return;
    }
    if (ctl === 'max') {
      this.maximized = this.maximized === target ? undefined : target;
      this.root.querySelectorAll<HTMLElement>('.tm-win[data-win]').forEach((w) => w.classList.toggle('max', w.dataset.win === this.maximized));
      this.$('.tm-desktop')!.classList.toggle('has-max', !!this.maximized);
      feedback('open');
    }
  }

  private async saveNote(id: string): Promise<void> {
    const f = this.$<HTMLFormElement>('form[data-form="note"]');
    if (!f) return;
    const text = (f.elements.namedItem('text') as HTMLTextAreaElement).value.trim();
    if (!text) return this.shake(this.$('.tm-modal'));
    await this.store.saveNote({
      text, topic: (f.elements.namedItem('topic') as HTMLInputElement).value.trim(),
      remind: (f.elements.namedItem('remind') as HTMLInputElement).checked, pinned: (f.elements.namedItem('pinned') as HTMLInputElement).checked,
    }, id || undefined);
    this.closeModal(true);
    this.toast(id ? 'SCROLL REWRITTEN' : 'SCROLL WRITTEN', text.slice(0, 40), 'scroll');
  }

  private go(v: View): void {
    if (this.view === v) return;
    this.view = v;
    this.renderMain();
    const c = this.$<HTMLElement>('.tm-content');
    c?.scrollTo({ top: 0 });
    c?.classList.remove('swap');
    void c?.offsetWidth;
    c?.classList.add('swap');
  }

  private onInput(e: Event): void {
    const t = e.target as HTMLInputElement;
    const now = performance.now();
    if (now - this.lastType > 40) {
      feedback('type');
      this.lastType = now;
    }
    if (t.classList.contains('tm-search')) {
      this.q = t.value.trim();
      this.renderContent();
    }
  }

  private async onSubmit(e: Event): Promise<void> {
    e.preventDefault();
    const f = e.target as HTMLFormElement;
    if (f.classList.contains('tm-cmd')) {
      const input = f.elements.namedItem('cmd') as HTMLInputElement;
      const line = input.value.trim();
      input.value = '';
      if (line) await this.run(line);
      return;
    }
    switch (f.dataset.form) {
      case 'inbox': {
        const input = f.elements.namedItem('idea') as HTMLInputElement;
        const v = input.value.trim();
        if (!v) return this.shake(f);
        await this.store.setInbox([...this.state.inbox, { text: v, added: new Date().toISOString().slice(0, 10) }]);
        this.toast('ITEM STOWED', v.slice(0, 40), 'chest');
        this.$<HTMLInputElement>('form[data-form="inbox"] input')?.focus();
        return;
      }
      case 'project': return this.saveProject((this.modal as { id?: string })?.id ?? '');
      case 'note': return this.saveNote((this.modal as { id?: string })?.id ?? '');
    }
  }

  private find(name: string): BoardProject | undefined {
    const q = name.toLowerCase();
    return this.state.projects.find((p) => p.name.toLowerCase() === q) ?? this.state.projects.find((p) => p.name.toLowerCase().includes(q) || p.id.includes(q));
  }

  /** The command line: a tiny text-adventure parser over the board's actions. */
  private async run(line: string): Promise<void> {
    const [verb, ...rest] = line.split(/\s+/);
    const arg = rest.join(' ');
    const v = verb.toLowerCase();
    this.say(`C:\\QUESTS> ${line}`);
    const viewAlias: Record<string, View> = { quests: 'quests', quest: 'quests', projects: 'quests', board: 'quests', scrolls: 'scrolls', notes: 'scrolls', inbox: 'inbox', inventory: 'inbox', inv: 'inbox', ideas: 'inbox', vault: 'vault', archive: 'vault', archived: 'vault', mana: 'usage', usage: 'usage' };
    const fail = (msg: string) => {
      this.shake(this.$('.tm-taskbar'));
      this.say(msg);
    };
    if (v === 'help' || v === '?') { feedback('tap'); return this.say('verbs: go <quests|scrolls|inventory|vault|mana> · find · look · edit · new · idea · note · seal · roll · clear · exit'); }
    if (v === 'go' || v === 'cd' || viewAlias[v]) {
      const target = viewAlias[(v === 'go' || v === 'cd' ? arg : v).toLowerCase()];
      if (!target) return fail('> you cannot go that way.');
      this.go(target);
      return this.say(`> you enter the ${target === 'usage' ? 'mana well' : target === 'inbox' ? 'inventory' : target}.`);
    }
    if (v === 'find' || v === 'search' || v === 'grep') {
      this.q = arg;
      this.view = 'quests';
      this.renderMain();
      const n = this.$<HTMLElement>('.tm-content')?.querySelectorAll('.tm-tile').length ?? 0;
      return this.say(`> ${n} quest${n === 1 ? '' : 's'} answer to “${arg}”.`);
    }
    if (v === 'look' || v === 'inspect' || v === 'cat' || v === 'open') {
      const p = this.find(arg);
      if (!p) return fail('> you see no such quest here.');
      this.openModal({ kind: 'inspect', id: p.id });
      return this.say(`> you unfurl the scroll of ${p.name}.`);
    }
    if (v === 'edit' || v === 'config' || v === 'configure') {
      const p = this.find(arg);
      if (!p) return fail('> you see no such quest here.');
      return this.openModal({ kind: 'edit', id: p.id });
    }
    if (v === 'new' || v === 'quest') return this.openModal({ kind: 'edit', prefill: arg });
    if (v === 'idea' || v === 'stow' || v === 'capture') {
      if (!arg) return fail('> an idea needs words.');
      await this.store.setInbox([...this.state.inbox, { text: arg, added: new Date().toISOString().slice(0, 10) }]);
      this.toast('ITEM STOWED', arg.slice(0, 40), 'chest');
      return this.say(`> you tuck “${arg}” into your pack.`);
    }
    if (v === 'note' || v === 'scroll') {
      if (!arg) return this.openModal({ kind: 'note' });
      await this.store.saveNote({ text: arg, topic: 'General', remind: false, pinned: false });
      this.toast('SCROLL WRITTEN', arg.slice(0, 40), 'scroll');
      return;
    }
    if (v === 'seal') {
      const p = this.find(arg);
      if (!p) return fail('> you see no such quest here.');
      await this.store.archive(p.id);
      this.toast('SEALED IN THE VAULT', p.name, 'vault');
      return;
    }
    if (v === 'roll') {
      const n = 1 + Math.floor(Math.random() * 20);
      if (n === 20) this.toast('NATURAL TWENTY!', 'the dice favour you', 'd20', 'achieve');
      else feedback(n === 1 ? 'error' : 'tap');
      return this.say(`> the d20 tumbles… ${n}${n === 1 ? '. the dice frown upon you.' : '.'}`);
    }
    if (v === 'clear' || v === 'cls') {
      this.log = [];
      return this.say('');
    }
    if (v === 'exit' || v === 'quit' || v === 'logout') return this.onExit();
    return fail(`> “${verb}” is not a word the terminal knows. type help.`);
  }

  private onKey(e: KeyboardEvent): void {
    const t = e.target as HTMLElement;
    const typing = /INPUT|TEXTAREA|SELECT/.test(t.tagName);
    if (e.key === 'Escape') {
      e.stopPropagation();
      if (this.modal) this.closeModal();
      else if (this.maximized) this.windowControl('max', this.maximized);
      else if (typing) (t as HTMLInputElement).blur();
      else this.onExit();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      this.$<HTMLInputElement>('.tm-cmd input')?.focus();
      return;
    }
    if (typing || this.modal) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && this.modal) {
        e.preventDefault();
        if (this.modal.kind === 'edit') void this.saveProject(this.modal.id ?? '');
        if (this.modal.kind === 'note') void this.saveNote(this.modal.id ?? '');
      }
      return;
    }
    const v = VIEWS.find((x) => x.key === e.key);
    if (v) {
      feedback('tap');
      return this.go(v.id);
    }
    if (e.key === '/') {
      e.preventDefault();
      if (this.view !== 'quests') this.go('quests');
      this.$<HTMLInputElement>('.tm-search')?.focus();
      return;
    }
    if (e.key === 'n') return this.openModal(this.view === 'scrolls' ? { kind: 'note' } : { kind: 'edit' });
    const tiles = [...this.root.querySelectorAll<HTMLElement>('.tm-tile')];
    const i = tiles.indexOf(document.activeElement as HTMLElement);
    const cols = Math.max(1, Math.round((this.$<HTMLElement>('.tm-tiles')?.clientWidth ?? 600) / 230));
    const move = (to: number) => {
      e.preventDefault();
      const el = tiles[Math.max(0, Math.min(tiles.length - 1, to))];
      if (el && el !== document.activeElement) {
        el.focus();
        feedback('type');
      }
    };
    if (e.key === 'j' || e.key === 'ArrowRight') move(i + 1);
    else if (e.key === 'k' || e.key === 'ArrowLeft') move(i - 1);
    else if (e.key === 'ArrowDown') move(i < 0 ? 0 : i + cols);
    else if (e.key === 'ArrowUp') move(i - cols);
    else if (e.key === 'Enter' && i >= 0) this.openModal({ kind: 'inspect', id: tiles[i].dataset.id! });
    else if (e.key === 'e' && i >= 0) this.openModal({ kind: 'edit', id: tiles[i].dataset.id! });
  }

  // ---------------------------------------------------------------------------
  // Drag and drop (tiles between areas, and area groups)

  private onDragStart(e: DragEvent): void {
    const t = e.target as HTMLElement;
    const tile = t.closest<HTMLElement>('.tm-tile');
    const g = t.closest<HTMLElement>('[data-gdrag]');
    if (tile) {
      this.dragId = tile.dataset.id;
      tile.closest('.tm-tilewrap')?.classList.add('dragging');
    } else if (g) {
      this.dragGroup = g.dataset.gdrag as Area;
      g.closest('.tm-group')?.classList.add('dragging');
    }
    feedback('tap');
    e.dataTransfer?.setData('text/plain', this.dragId ?? this.dragGroup ?? '');
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
  }

  private onDragOver(e: DragEvent): void {
    if (this.dragId) {
      const box = (e.target as HTMLElement).closest<HTMLElement>('.tm-tiles');
      if (!box) return;
      e.preventDefault();
      const dragging = this.root.querySelector<HTMLElement>('.tm-tilewrap.dragging');
      if (!dragging) return;
      const after = [...box.querySelectorAll<HTMLElement>('.tm-tilewrap:not(.dragging)')].find((c) => {
        const r = c.getBoundingClientRect();
        return e.clientY < r.bottom && e.clientX < r.left + r.width / 2;
      });
      box.querySelector('.tm-drop')?.remove();
      if (after) box.insertBefore(dragging, after);
      else box.appendChild(dragging);
    } else if (this.dragGroup) {
      const sec = (e.target as HTMLElement).closest<HTMLElement>('.tm-group');
      const content = this.$<HTMLElement>('.tm-content');
      const dragging = this.root.querySelector<HTMLElement>('.tm-group.dragging');
      if (!sec || !content || !dragging || sec === dragging) return;
      e.preventDefault();
      const r = sec.getBoundingClientRect();
      content.insertBefore(dragging, e.clientY < r.top + r.height / 2 ? sec : sec.nextSibling);
    }
  }

  private async onDragEnd(): Promise<void> {
    if (this.dragId) {
      this.dragId = undefined;
      const items: { id: string; category: Area; order: number }[] = [];
      let idx = 0;
      this.root.querySelectorAll<HTMLElement>('.tm-tiles').forEach((box) => {
        box.querySelectorAll<HTMLElement>('.tm-tile').forEach((c) => {
          idx++;
          items.push({ id: c.dataset.id!, category: box.dataset.group as Area, order: idx * 10 });
        });
      });
      await this.store.reorder(items);
      this.toast('QUEST LOG REORDERED', '', 'scroll', 'tap');
    } else if (this.dragGroup) {
      this.dragGroup = undefined;
      const groups = [...this.root.querySelectorAll<HTMLElement>('.tm-group[data-group]')].map((g) => g.dataset.group as Area);
      await this.store.setGroups(groups);
      this.toast('REALMS REARRANGED', '', 'scroll', 'tap');
    }
  }
}
