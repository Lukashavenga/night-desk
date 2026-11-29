import '@fontsource/silkscreen/400.css';
import '@fontsource/silkscreen/700.css';
import {
  AREA_COLOR, AREAS, COLORS, STALE_DAYS, attentionOf, okUrl,
  type Area, type AttentionKey, type BoardNote, type BoardProject, type BoardState, type BoardStore, type InboxItem,
} from '../../data/board';
import type { Weather, WeatherKind } from '../../data/weather';
import { feedback, isMuted, setMuted } from './feedback';
import { icon, type IconName } from './icons';
import './terminal.css';
import dungeonUrl from '../../../assets/terminal/dungeon.png';
import { quoteOfTheDay } from './quotes';
import realmUrl from '../../../assets/terminal/fjord-banner.jpg';
import eyesUrl from '../../../assets/terminal/speaker.jpg';

type View = 'quests' | 'scrolls' | 'inbox' | 'vault' | 'usage';
type Modal =
  | { kind: 'inspect'; id: string }
  | { kind: 'edit'; id?: string; prefill?: string; fromInbox?: InboxItem }
  | { kind: 'note'; id?: string; prefill?: string }
  | { kind: 'system' };
type SideWin = 'omen' | 'sky' | 'ledger' | 'log';
type WinId = 'main' | SideWin;
type WinState = 'open' | 'min' | 'closed';
type ToastAction = { label: string; run: () => void | Promise<void> };

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const fileName = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 18);
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const ATT: Record<AttentionKey, { label: string; glyph: string; cls: string; caption: string }> = {
  you: { label: 'NEEDS YOU', glyph: '!', cls: 'you', caption: 'Quest needs you!' },
  waiting: { label: 'WAITING', glyph: '◷', cls: 'wait', caption: 'Awaiting a raven…' },
  fine: { label: 'STEADY', glyph: '✓', cls: 'fine', caption: '' },
};

const VIEWS: { id: View; label: string; short: string; file: string; dir: string; key: string; icon: IconName }[] = [
  { id: 'quests', label: 'QUESTS', short: 'QUESTS', file: 'QUESTS.EXE // PROJECTS', dir: 'QUESTS', key: '1', icon: 'folder' },
  { id: 'scrolls', label: 'SCROLLS', short: 'SCROLLS', file: 'SCROLLS.TXT // NOTES', dir: 'SCROLLS', key: '2', icon: 'book' },
  { id: 'inbox', label: 'INVENTORY', short: 'PACK', file: 'INVENTORY.DAT // INBOX', dir: 'PACK', key: '3', icon: 'sword' },
  { id: 'vault', label: 'VAULT', short: 'VAULT', file: 'VAULT.SYS // ARCHIVE', dir: 'VAULT', key: '4', icon: 'crystal' },
  { id: 'usage', label: 'MANA', short: 'MANA', file: 'MANA.MON // USAGE', dir: 'MANA', key: '5', icon: 'flask' },
];

const SIDE: { id: SideWin; file: string; short: string; icon: IconName }[] = [
  { id: 'omen', file: 'OMEN.TXT', short: 'OMEN', icon: 'scroll' },
  { id: 'sky', file: 'SKY.SYS // WEATHER', short: 'SKY', icon: 'sky' },
  { id: 'ledger', file: 'LEDGER.DAT // SCHEDULE', short: 'LEDGER', icon: 'ledger' },
  { id: 'log', file: 'CHRONICLE.LOG', short: 'CHRONICLE', icon: 'quill' },
];
const WIN_IDS: WinId[] = ['main', ...SIDE.map((s) => s.id)];

const AREA_ICON: Record<Area, IconName> = { code: 'code', community: 'community', work: 'work', life: 'life' };

const REALMS = [
  { tz: 'Europe/Amsterdam', code: 'AMS', name: 'Amsterdam' },
  { tz: 'America/New_York', code: 'NYC', name: 'New York' },
  { tz: 'America/Los_Angeles', code: 'CAL', name: 'California' },
  { tz: 'Australia/Sydney', code: 'SYD', name: 'Sydney' },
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

const COMMANDS: [string, string][] = [
  ['help', 'this screen'],
  ['go <view>', 'quests · scrolls · inventory · vault · mana'],
  ['find <words>', 'filter the quest log (find alone clears it)'],
  ['look <quest>', 'inspect a quest'],
  ['edit <quest>', 'configure a quest'],
  ['new [name]', 'begin a new quest'],
  ['idea <text>', 'stow an idea in your inventory'],
  ['note [text]', 'write a scroll'],
  ['seal <quest>', 'seal a quest in the vault'],
  ['unseal <quest>', 'bring a quest back from the vault'],
  ['roll', 'roll a d20'],
  ['sound [on|off]', 'toggle the speaker'],
  ['time', 'the hour in each realm'],
  ['clear', 'clear the log'],
  ['reboot', 'restart NIGHT//DESK'],
  ['os · room', 'the OS on its own · the 3D room'],
  ['exit', 'back to the desk'],
];
const VERBS = ['help', 'go', 'find', 'look', 'edit', 'new', 'idea', 'note', 'seal', 'unseal', 'roll', 'sound', 'time', 'clear', 'reboot', 'os', 'room', 'exit', 'quests', 'scrolls', 'inventory', 'vault', 'mana'];
const KEYS: [string, string][] = [
  ['1 – 5', 'switch view'],
  ['/', 'search quests'],
  ['n', 'new quest or scroll'],
  ['arrows · j k', 'move between quests'],
  ['enter · space', 'inspect the focused quest'],
  ['e', 'configure the focused quest'],
  ['alt + arrows', 'move the focused quest'],
  ['ctrl + k', 'command line'],
  ['↑ ↓ · tab', 'command history · complete'],
  ['ctrl + enter', 'save the open form'],
  ['?', 'this screen'],
  ['esc', 'close · back to the desk'],
];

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
const meter = (pct: number, cls = '', label = '') => `<span class="tm-meter ${cls} ${pct >= 80 ? 'hi' : pct >= 60 ? 'mid' : ''}" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}"${label ? ` aria-label="${esc(label)}"` : ''}><i style="width:${Math.max(0, Math.min(100, pct))}%"></i></span>`;

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const FOCUS_KEYS = ['task', 'wctl', 'view', 'att', 'area', 'topic', 'edit', 'note', 'open', 'promote', 'rm', 'unarch', 'launch', 'color', 'act', 'id'];
const WIN_KEY = 'nd-board-wins';
const FOLD_KEY = 'nd-board-folds';
/** Phone layout (matches the max-width: 760px block in terminal.css). */
const isPhone = () => matchMedia('(max-width: 760px)').matches;
/** Phones show either the quest window or the "world" (banner + OMEN / SKY / LEDGER / CHRONICLE). */
type Pane = 'main' | 'world';

/**
 * NIGHT//DESK: the Project Board as a retro CRT desktop OS. A small window manager (focus,
 * minimise to the taskbar, maximise, close), a boot sequence, a command line with history and
 * completion, achievement toasts, tactile feedback, and a light RPG voice.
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
  private modalReturn?: HTMLElement;
  private modalTimer?: number;
  private pickedColor = '';
  private log: string[] = [];
  private openState = false;
  private booting = false;
  private bootAbort?: AbortController;
  private clockTimer?: number;
  private narrateTimer?: number;
  private cascadeTimer?: number;
  private dragId?: string;
  private dragGroup?: Area;
  private dragBefore = '';
  private dropped = false;
  private armed = new Map<string, number>();
  private wins: Record<WinId, WinState> = { main: 'open', omen: 'open', sky: 'open', ledger: 'open', log: 'open' };
  private active: WinId = 'main';
  private maximized?: WinId;
  private pane: Pane = 'main';
  private folds = new Set<SideWin>();
  private cmdOpen = false;
  private swipe?: { x: number; y: number; t: number };
  private history: string[] = [];
  private histIdx = -1;
  private histDraft = '';
  private lastType = 0;
  private measure?: CanvasRenderingContext2D;
  private caretIdle?: number;
  private readonly onWinKey = (e: KeyboardEvent) => this.onKey(e);
  private readonly onSelection = () => {
    if (document.activeElement === this.cmdInput) this.updateCaret();
  };

  /** `app`: the standalone board page (board.html): no desk to exit to, so exit controls hide. */
  constructor(private readonly store: BoardStore, private readonly onExit: () => void, opts: { app?: boolean } = {}) {
    this.state = store.get();
    try {
      const saved = JSON.parse(localStorage.getItem(WIN_KEY) ?? '{}') as Partial<Record<WinId, WinState>>;
      for (const id of WIN_IDS) if (saved[id] === 'min' || saved[id] === 'closed') this.wins[id] = saved[id];
      const folds = JSON.parse(localStorage.getItem(FOLD_KEY) ?? '[]') as SideWin[];
      for (const id of folds) if (SIDE.some((x) => x.id === id)) this.folds.add(id);
    } catch { /* ignore */ }
    this.root = document.createElement('div');
    this.root.className = opts.app ? 'tm tm-app' : 'tm';
    this.root.hidden = true;
    this.root.setAttribute('role', 'application');
    this.root.setAttribute('aria-label', 'NIGHT//DESK project board');
    document.body.appendChild(this.root);
    this.buildShell();
    store.subscribe((s) => {
      this.state = s;
      if (this.openState) this.renderDynamic();
    });
    this.root.addEventListener('click', (e) => void this.onClick(e));
    this.root.addEventListener('dblclick', (e) => this.onDblClick(e));
    this.root.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    this.root.addEventListener('focusin', (e) => this.onFocusIn(e));
    this.root.addEventListener('input', (e) => this.onInput(e));
    this.root.addEventListener('submit', (e) => void this.onSubmit(e));
    this.root.addEventListener('dragstart', (e) => this.onDragStart(e));
    this.root.addEventListener('dragover', (e) => this.onDragOver(e));
    this.root.addEventListener('dragleave', (e) => this.onDragLeave(e));
    this.root.addEventListener('drop', (e) => {
      e.preventDefault();
      this.dropped = true;
    });
    this.root.addEventListener('dragend', () => void this.onDragEnd());
    this.root.addEventListener('touchstart', (e) => this.onTouchStart(e), { passive: true });
    this.root.addEventListener('touchend', (e) => this.onTouchEnd(e), { passive: true });
    const cmd = this.cmdInput;
    for (const ev of ['keyup', 'click', 'focus', 'blur', 'scroll']) cmd.addEventListener(ev, () => this.updateCaret());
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
    if (this.openState) {
      if (view) this.go(view);
      return;
    }
    if (view) {
      this.view = view;
      if (this.wins.main !== 'open') this.wins.main = 'open';
    }
    // Phones have no taskbar to restore a minimised quest log from: always start on it.
    if (isPhone()) {
      if (this.wins.main !== 'open') this.wins.main = 'open';
      this.maximized = undefined;
      this.setPane('main', true);
    }
    this.openState = true;
    this.root.hidden = false;
    this.root.classList.remove('off');
    void this.root.offsetWidth;
    this.root.classList.add('on');
    window.addEventListener('keydown', this.onWinKey, true);
    document.addEventListener('selectionchange', this.onSelection);
    this.applyWins();
    this.renderDynamic();
    this.setIntro();
    this.tickClocks();
    this.clockTimer = window.setInterval(() => this.tickClocks(), 1000);
    this.boot();
  }

  close(): Promise<void> {
    if (!this.openState) return Promise.resolve();
    this.openState = false;
    this.booting = false;
    this.bootAbort?.abort();
    window.clearInterval(this.clockTimer);
    window.clearInterval(this.narrateTimer);
    window.clearTimeout(this.cascadeTimer);
    this.toggleCmd(false);
    window.removeEventListener('keydown', this.onWinKey, true);
    document.removeEventListener('selectionchange', this.onSelection);
    this.closeModal(true, true);
    if (this.maximized) this.setMax(undefined, true);
    feedback('close');
    this.root.classList.remove('on');
    this.root.classList.add('off');
    (document.activeElement as HTMLElement | null)?.blur?.();
    return new Promise((res) => window.setTimeout(() => {
      if (!this.openState) this.root.hidden = true;
      res();
    }, reducedMotion() ? 0 : 380));
  }

  // ---------------------------------------------------------------------------
  // Shell

  private $<T extends Element = HTMLElement>(sel: string): T | null {
    return this.root.querySelector<T>(sel);
  }

  private get cmdInput(): HTMLInputElement {
    return this.$<HTMLInputElement>('.tm-cmd input')!;
  }

  private winEl(id: WinId): HTMLElement | null {
    return this.$(`.tm-win[data-win="${id}"]`);
  }

  private winTitle(id: WinId): string {
    return id === 'main' ? VIEWS.find((v) => v.id === this.view)!.file : SIDE.find((s) => s.id === id)!.file;
  }

  /** Window chrome shared by every window and dialog: icon, title, control buttons. */
  private chrome(id: string, title: string, iconName: IconName, ctrls?: string): string {
    const names = { min: 'Minimise', max: 'Maximise', close: 'Close' };
    const glyph = { min: '_', max: '□', close: '×' };
    ctrls ??= (['min', 'max', 'close'] as const).map((c) => `<button type="button" class="tm-wbtn ${c}" data-wctl="${c}" data-target="${id}" aria-label="${names[c]} ${esc(title)}" title="${names[c]}">${glyph[c]}</button>`).join('');
    return `<header class="tm-wbar"><span class="tm-wicon">${icon(iconName, 14)}</span><h2 class="tm-wtitle" id="tm-wt-${id}">${esc(title)}</h2><span class="tm-wctrls">${ctrls}</span></header>`;
  }

  private win(id: WinId, title: string, iconName: IconName, body: string, extra = '', style = ''): string {
    // Side windows fold on phones: the whole title bar is the toggle (hidden on desktop).
    const fold = id === 'main' ? '' : `<button type="button" class="tm-fold" data-fold="${id}" aria-controls="tm-wb-${id}" aria-expanded="${!this.folds.has(id)}" aria-label="${esc(title)}: show or hide"></button>`;
    return `<section class="tm-win ${extra}${id !== 'main' && this.folds.has(id) ? ' folded' : ''}" data-win="${id}" aria-labelledby="tm-wt-${id}" ${style}>
      ${this.chrome(id, title, iconName).replace('</header>', `${fold}</header>`)}
      <div class="tm-wbody" id="tm-wb-${id}">${body}</div>
    </section>`;
  }

  private buildShell(): void {
    const tabs = VIEWS.map((v) => `<button type="button" role="tab" id="tm-tab-${v.id}" class="tm-tab" data-view="${v.id}" aria-controls="tm-panel" title="${v.label} (${v.key})">${v.label}<i></i></button>`).join('');
    this.root.innerHTML = `
      <div class="tm-screen">
        <div class="tm-boot" aria-hidden="true"></div>
        <nav class="tm-rail" aria-label="Views">
          <span class="tm-railmark" aria-hidden="true">${icon('eye', 30)}</span>
          ${VIEWS.map((v) => `<button type="button" class="tm-railbtn" data-view="${v.id}" title="${v.label} (${v.key})" aria-label="${v.label}">${icon(v.icon, 30)}<span class="tm-raillbl" aria-hidden="true">${v.short}</span></button>`).join('')}
          <button type="button" class="tm-railbtn world" data-world="" title="Omen, sky, ledger" aria-label="World: omen, sky, ledger and chronicle">${icon('sky', 30)}<span class="tm-raillbl" aria-hidden="true">WORLD</span></button>
          <button type="button" class="tm-railbtn sys" data-act="system" title="System &amp; help (?)" aria-label="System and help">${icon('gear', 30)}</button>
        </nav>
        <span class="tm-orn bl" aria-hidden="true"></span><span class="tm-orn br" aria-hidden="true"></span>
        <header class="tm-menubar">
          <div class="tm-logo"><span class="tm-jp" aria-hidden="true">ナイト・デスク</span><b>NIGHT//DESK</b></div>
          <div class="tm-board"><span class="tm-pipe" aria-hidden="true"></span><span>PROJECT BOARD<span class="ver"> // v0.9.3</span></span></div>
          <div class="tm-clocks" role="group" aria-label="World clocks"></div>
          <div class="tm-mwx"></div>
          <div class="tm-mmana" title="Claude usage"></div>
          <button type="button" class="tm-mbtn cmdbtn" data-act="cmd" aria-label="Command line" aria-expanded="false" title="Command line">&gt;_</button>
          <button type="button" class="tm-mbtn sysbtn" data-act="system" aria-label="System and help" title="System &amp; help">${icon('gear', 18)}</button>
          <button type="button" class="tm-mbtn sound" data-act="sound">♪</button>
          <button type="button" class="tm-demo" data-act="system" title="Demo data: what you change stays in this browser" hidden>DEMO</button>
          <a class="tm-mbtn room" href="./?enter" aria-label="Enter the 3D room" title="Enter the 3D room">ROOM</a>
          <button type="button" class="tm-mbtn power" data-act="exit" aria-label="Back to the desk" title="Back to the desk (Esc)">⏻</button>
        </header>
        <div class="tm-desktop" style="--wall:url(${dungeonUrl})">
          <section class="tm-realm" aria-label="Narration">
            <div class="tm-realmart"><img src="${realmUrl}" alt="" /></div>
            <div class="tm-narrate"><p class="tm-ntext"><span class="full" aria-hidden="true"></span><span class="typed"></span></p></div>
            <img class="tm-realmeyes" src="${eyesUrl}" alt="" />
            <span class="tm-speaker">VESPER</span>
            <div class="tm-realmtag" aria-hidden="true">LONGSHIP.PCX</div>
          </section>
          <div class="tm-dicons" role="group" aria-label="Desktop">
            ${VIEWS.map((v) => `<button type="button" class="tm-dicon" data-launch="${v.id}">${icon(v.icon, 40)}<span>${v.file.split(' ')[0]}</span></button>`).join('')}
          </div>
          ${this.win('main', VIEWS[0].file, 'folder', `<div class="tm-tabs" role="tablist" aria-label="Views">${tabs}</div><div class="tm-toolbar"></div><div class="tm-content" id="tm-panel" role="tabpanel" tabindex="-1"></div>`, 'tm-main')}
          <div class="tm-side">${SIDE.map((s, i) => this.win(s.id, s.file, s.icon, `<div class="tm-sidebody" data-side="${s.id}"></div>`, 'tm-sidewin', `style="--d:${(0.12 + (i + 1) * 0.08).toFixed(2)}s"`)).join('')}</div>
        </div>
        <footer class="tm-taskbar">
          <form class="tm-cmd" autocomplete="off"><label><span class="tm-prompt">C:\\QUESTS&gt;</span><span class="tm-cmdfield"><input name="cmd" spellcheck="false" autocapitalize="off" aria-label="Command line (type help)" /><span class="tm-ghost" aria-hidden="true">type help<span class="k"> · ctrl+k</span></span><i class="tm-caret" aria-hidden="true"></i></span></label></form>
          <div class="tm-wtasks" role="toolbar" aria-label="Windows">
            ${WIN_IDS.map((id) => {
              const s = SIDE.find((x) => x.id === id);
              return `<button type="button" class="tm-task" data-task="${id}">${icon(s?.icon ?? 'folder', 14)}<span>${s?.short ?? 'QUESTS.EXE'}</span></button>`;
            }).join('')}
          </div>
          <div class="tm-tstats"></div>
          <div class="tm-log" role="log" aria-live="polite"></div>
        </footer>
        <div class="tm-scrim"></div>
        <div class="tm-modalwrap"></div>
        <div class="tm-toasts" role="status" aria-live="polite"></div>
        <div class="tm-glare" aria-hidden="true"></div>
      </div>`;
  }

  // ---------------------------------------------------------------------------
  // Boot: POST lines + spinner → WELCOME BACK card → windows cascade in.

  private boot(full = false): void {
    this.bootAbort?.abort();
    const ac = new AbortController();
    this.bootAbort = ac;
    const el = this.$<HTMLDivElement>('.tm-boot')!;
    const desk = this.$<HTMLElement>('.tm-desktop')!;
    let quick = false;
    try {
      quick = !full && (sessionStorage.getItem('nd-booted') === '1' || new URLSearchParams(location.search).has('quickboot'));
      sessionStorage.setItem('nd-booted', '1');
    } catch { /* ignore */ }
    desk.classList.remove('cascade');
    const live = this.live();
    const you = live.filter((p) => attentionOf(p) === 'you').length;
    const wait = live.filter((p) => attentionOf(p) === 'waiting').length;
    const timers: number[] = [];
    ac.signal.addEventListener('abort', () => timers.forEach((t) => window.clearTimeout(t)));
    const later = (fn: () => void, ms: number) => timers.push(window.setTimeout(fn, ms));
    this.booting = true;
    const finish = () => {
      if (!this.booting) return;
      this.booting = false;
      ac.abort();
      el.className = 'tm-boot done';
      el.setAttribute('aria-hidden', 'true');
      void desk.offsetWidth;
      desk.classList.add('cascade');
      window.clearTimeout(this.cascadeTimer);
      this.cascadeTimer = window.setTimeout(() => desk.classList.remove('cascade'), 1100);
      // Only grab the keyboard focus on desktop: on phones it would pop the soft keyboard.
      window.setTimeout(() => {
        if (!this.openState || this.modal) return;
        if (matchMedia('(pointer: fine)').matches) this.cmdInput.focus({ preventScroll: true });
        else this.$<HTMLElement>('.tm-content')?.focus({ preventScroll: true });
      }, 450);
      this.say(you ? `> ${you} quest${you > 1 ? 's' : ''} await${you > 1 ? '' : 's'} your hand. type help.` : '> the realm is quiet. type help.');
    };
    if (quick || (reducedMotion() && !full)) {
      feedback('open');
      return finish();
    }
    feedback('boot');
    el.className = 'tm-boot';
    el.removeAttribute('aria-hidden');
    const post = ['NIGHT//DESK BIOS v0.9.3', 'MEMORY ........ 640K OK', 'MOUNT C:\\QUESTS ........ OK', `READ ${live.length} QUESTS · ${this.state.notes.length} SCROLLS ........ OK`, 'UPLINK AMS-01 ........ OK'];
    el.innerHTML = `
      <div class="tm-b1">
        <div class="tm-post"><p class="tm-monitored">&gt; This connection is monitored for your safety.</p>${post.map((l, i) => `<p style="--i:${i}">${esc(l)}</p>`).join('')}</div>
        <div class="tm-spinner"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="38" class="track"/><circle cx="50" cy="50" r="38" class="arc"/></svg></div>
        <div class="tm-loadwrap"><p class="tm-loading">LOADING QUEST LOG <span class="pct">0%</span></p><span class="tm-loadbar"><i></i></span></div>
      </div>
      <div class="tm-b2">
        <div class="tm-welcome" role="dialog" aria-label="Welcome">
          <div class="tm-wtop"><h1>WELCOME<br>BACK!</h1><div class="tm-wicons">${icon('computer', 56)}${icon('cassette', 46)}</div></div>
          <div class="tm-rainbow"><i></i><i></i><i></i><i></i></div>
          <p>Great to see you again, ${esc(this.state.projects.find((p) => p.updatedBy)?.updatedBy ?? 'adventurer')}.</p>
          <p class="dim">${you ? `<b class="you">${you}</b> quest${you > 1 ? 's' : ''} need${you > 1 ? '' : 's'} you` : 'no quests need you'}${wait ? ` · <b class="wait">${wait}</b> awaiting ravens` : ''}.</p>
          <button type="button" class="tm-btn primary block" data-act="enter">ENTER THE DESK <span>→</span></button>
          <p class="tm-skip">press any key</p>
        </div>
      </div>`;
    el.classList.add('play');
    const pct = el.querySelector('.pct')!;
    const bar = el.querySelector<HTMLElement>('.tm-loadbar i')!;
    const t0 = performance.now();
    const tick = () => {
      if (ac.signal.aborted) return;
      const k = Math.min(1, (performance.now() - t0) / 1150);
      pct.textContent = `${Math.round(k * 100)}%`;
      bar.style.width = `${k * 100}%`;
      if (k < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    later(() => {
      el.classList.add('welcome');
      feedback('achieve');
      el.querySelector<HTMLElement>('[data-act="enter"]')?.focus({ preventScroll: true });
      later(finish, 2400);
    }, 1300);
    el.addEventListener('click', (e) => {
      e.preventDefault();
      finish();
    }, { signal: ac.signal });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' || e.key === 'Tab' || e.ctrlKey || e.altKey || e.metaKey) return;
      e.preventDefault();
      e.stopPropagation();
      finish();
    }, { capture: true, signal: ac.signal });
  }

  private say(...lines: string[]): void {
    this.log = [...this.log, ...lines].filter((l) => l !== '').slice(-2);
    const el = this.$('.tm-log');
    if (el) el.innerHTML = this.log.map((l) => `<p title="${esc(l)}">${esc(l)}</p>`).join('');
  }

  /** Achievement-style popup, optionally with an action button (e.g. UNDO). */
  private toast(title: string, sub = '', iconName: IconName = 'scroll', sound: 'success' | 'achieve' | 'tap' = 'success', action?: ToastAction): void {
    feedback(sound);
    const box = this.$<HTMLDivElement>('.tm-toasts')!;
    const el = document.createElement('div');
    el.className = `tm-toast${action ? ' has-act' : ''}`;
    el.innerHTML = `<span class="i">${icon(iconName, 34)}</span><span class="tx"><b>${esc(title)}</b>${sub ? `<em>${esc(sub)}</em>` : ''}</span>${action ? `<button type="button" class="tm-btn sm">${esc(action.label)}</button>` : ''}`;
    const dismiss = () => {
      if (el.classList.contains('out')) return;
      el.classList.add('out');
      window.setTimeout(() => el.remove(), reducedMotion() ? 0 : 360);
    };
    el.querySelector('button')?.addEventListener('click', (e) => {
      e.stopPropagation();
      dismiss();
      feedback('tap');
      void action!.run();
    });
    box.appendChild(el);
    while (box.children.length > 3) box.firstElementChild!.remove();
    window.setTimeout(dismiss, action ? 5200 : 2600);
  }

  private shake(el: Element | null): void {
    feedback('error');
    if (!el) return;
    el.classList.remove('tm-shake');
    void (el as HTMLElement).offsetWidth;
    el.classList.add('tm-shake');
    el.addEventListener('animationend', () => el.classList.remove('tm-shake'), { once: true });
  }

  // ---------------------------------------------------------------------------
  // Window manager

  private persistWins(): void {
    try {
      localStorage.setItem(WIN_KEY, JSON.stringify(this.wins));
    } catch { /* ignore */ }
  }

  /** Reflect window states (open / minimised / closed, active, maximised) in the DOM. */
  private applyWins(): void {
    for (const id of WIN_IDS) {
      const w = this.winEl(id);
      if (!w) continue;
      const st = this.wins[id];
      w.classList.toggle('is-min', st === 'min');
      w.classList.toggle('is-closed', st === 'closed');
      w.classList.toggle('active', st === 'open' && this.active === id);
      w.classList.toggle('max', this.maximized === id);
      w.querySelector('[data-wctl="max"]')?.setAttribute('aria-pressed', String(this.maximized === id));
    }
    const desk = this.$<HTMLElement>('.tm-desktop')!;
    if (this.maximized) desk.dataset.max = this.maximized;
    else delete desk.dataset.max;
    desk.classList.toggle('main-off', this.wins.main !== 'open');
    desk.classList.toggle('side-off', SIDE.every((s) => this.wins[s.id] !== 'open'));
    this.renderTasks();
  }

  private setActive(id: WinId): void {
    if (this.active === id || this.wins[id] !== 'open') return;
    this.active = id;
    this.applyWins();
  }

  private firstOpen(): WinId | undefined {
    return WIN_IDS.find((id) => this.wins[id] === 'open');
  }

  /**
   * Window-manager animation, then `done`. Minimise / restore / close fly a ghost copy of the
   * window (to or from its taskbar button) in a layer above the desktop, so no scroll container
   * clips it and the real layout never jumps.
   */
  private animateWin(id: WinId, kind: 'min' | 'close' | 'open' | 'max', done?: () => void): void {
    const w = this.winEl(id);
    const screen = this.$<HTMLElement>('.tm-screen');
    if (!w || !screen || reducedMotion() || !w.getClientRects().length) {
      done?.();
      return;
    }
    let finished = false;
    if (kind === 'max') {
      w.classList.remove('anim-max');
      void w.offsetWidth;
      w.classList.add('anim-max');
      window.setTimeout(() => w.classList.remove('anim-max'), 300);
      done?.();
      return;
    }
    const sr = screen.getBoundingClientRect();
    const wr = w.getBoundingClientRect();
    const br = this.$(`[data-task="${id}"]`)?.getBoundingClientRect();
    const vis = !!br && br.width > 0;
    const ghost = w.cloneNode(true) as HTMLElement;
    ghost.removeAttribute('data-win');
    ghost.removeAttribute('aria-labelledby');
    ghost.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id'));
    ghost.setAttribute('aria-hidden', 'true');
    ghost.inert = true;
    ghost.classList.remove('is-min', 'is-closed', 'anim-max');
    ghost.classList.add('tm-ghostwin', `fly-${kind}`);
    Object.assign(ghost.style, { left: `${wr.left - sr.left}px`, top: `${wr.top - sr.top}px`, width: `${wr.width}px`, height: `${wr.height}px` });
    ghost.style.setProperty('--tx', `${vis ? Math.round(br!.left + br!.width / 2 - (wr.left + wr.width / 2)) : 0}px`);
    ghost.style.setProperty('--ty', `${vis ? Math.round(br!.top + br!.height / 2 - (wr.top + wr.height / 2)) : 80}px`);
    screen.appendChild(ghost);
    // Keep scroll positions inside the copy (cloneNode drops them).
    const src = w.querySelectorAll<HTMLElement>('.tm-content, .tm-sidebody');
    ghost.querySelectorAll<HTMLElement>('.tm-content, .tm-sidebody').forEach((el, i) => (el.scrollTop = src[i]?.scrollTop ?? 0));
    w.style.visibility = 'hidden';
    const end = () => {
      if (finished) return;
      finished = true;
      ghost.remove();
      w.style.visibility = '';
      done?.();
    };
    ghost.addEventListener('animationend', (e) => e.target === ghost && end());
    window.setTimeout(end, 450);
  }

  private setWin(id: WinId, st: WinState, opts: { animate?: boolean; activate?: boolean } = {}): void {
    const prev = this.wins[id];
    if (prev === st) {
      if (st === 'open' && opts.activate !== false) this.setActive(id);
      return;
    }
    if (st !== 'open' && this.maximized === id) this.maximized = undefined;
    if (st === 'open') {
      this.wins[id] = 'open';
      if (opts.activate !== false) this.active = id;
      this.applyWins();
      if (opts.animate !== false) this.animateWin(id, 'open');
      feedback('open');
    } else {
      const commit = () => {
        this.wins[id] = st;
        if (this.active === id) this.active = this.firstOpen() ?? 'main';
        this.applyWins();
        if (this.winEl(id)?.contains(document.activeElement)) this.$<HTMLElement>(`[data-task="${id}"]`)?.focus({ preventScroll: true });
      };
      feedback('close');
      if (opts.animate === false || prev !== 'open') commit();
      else this.animateWin(id, st === 'min' ? 'min' : 'close', commit);
    }
    this.persistWins();
  }

  private setMax(id: WinId | undefined, silent = false): void {
    if (id && this.wins[id] !== 'open') this.setWin(id, 'open', { animate: false });
    this.maximized = id;
    if (id) this.active = id;
    this.applyWins();
    if (!silent) {
      feedback('open');
      this.animateWin(id ?? this.active, 'max');
    }
  }

  private windowControl(ctl: string, target: WinId): void {
    if (ctl === 'max') return this.setMax(this.maximized === target ? undefined : target);
    this.setWin(target, ctl === 'min' ? 'min' : 'closed');
    if (target === 'main') this.say(ctl === 'min' ? '> the quest log folds into the taskbar.' : '> the quest log closes. its icons wait on the desktop.');
  }

  /** Taskbar button: restore, focus, or minimise (like a real taskbar). */
  private taskClick(id: WinId): void {
    if (this.wins[id] !== 'open') return this.setWin(id, 'open');
    if (this.maximized && this.maximized !== id) this.setMax(undefined, true);
    if (this.active === id) return this.setWin(id, 'min');
    this.setActive(id);
    const w = this.winEl(id);
    w?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
    w?.classList.remove('flash');
    void w?.offsetWidth;
    w?.classList.add('flash');
  }

  private renderTasks(): void {
    for (const id of WIN_IDS) {
      const b = this.$<HTMLElement>(`[data-task="${id}"]`);
      if (!b) continue;
      const st = this.wins[id];
      const title = this.winTitle(id);
      b.classList.toggle('open', st === 'open');
      b.classList.toggle('min', st === 'min');
      b.classList.toggle('closed', st === 'closed');
      b.classList.toggle('active', st === 'open' && this.active === id);
      b.setAttribute('aria-pressed', String(st === 'open'));
      const label = `${title} — ${st === 'open' ? (this.active === id ? 'focused; click to minimise' : 'open; click to focus') : st === 'min' ? 'minimised; click to restore' : 'closed; click to open'}`;
      b.setAttribute('aria-label', label);
      b.title = label;
      if (id === 'main') {
        const v = VIEWS.find((x) => x.id === this.view)!;
        b.querySelector('span')!.textContent = title.split(' ')[0];
        if (b.dataset.icon !== v.icon) {
          b.dataset.icon = v.icon;
          b.querySelector('svg')!.outerHTML = icon(v.icon, 14);
        }
      }
    }
    const el = this.$('.tm-tstats');
    if (!el) return;
    const ac = { you: 0, waiting: 0, fine: 0 };
    this.live().forEach((p) => ac[attentionOf(p)]++);
    el.innerHTML = `<button type="button" class="tm-tstat you" data-att="you" title="Needs you: ${ac.you}" aria-label="Show quests that need you (${ac.you})">! ${ac.you}</button><button type="button" class="tm-tstat wait" data-att="waiting" title="Waiting: ${ac.waiting}" aria-label="Show waiting quests (${ac.waiting})">◷ ${ac.waiting}</button><button type="button" class="tm-tstat fine" data-att="fine" title="Steady: ${ac.fine}" aria-label="Show steady quests (${ac.fine})">✓ ${ac.fine}</button>`;
  }

  // ---------------------------------------------------------------------------
  // Render

  /** Keep keyboard focus on "the same" control across a re-render that replaces it. */
  private keepFocus(fn: () => void): void {
    const a = document.activeElement as HTMLElement | null;
    if (!a || a === document.body || !this.root.contains(a)) return fn();
    const tag = a.tagName.toLowerCase();
    let sel = '';
    for (const k of FOCUS_KEYS) {
      const v = a.dataset[k];
      if (v === undefined) continue;
      sel = `[data-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}="${CSS.escape(v)}"]`;
      if (k === 'wctl') sel += `[data-target="${CSS.escape(a.dataset.target ?? '')}"]`;
      break;
    }
    const field = a as HTMLInputElement;
    if (!sel && field.name) sel = `[name="${CSS.escape(field.name)}"]`;
    if (!sel && a.classList.contains('tm-search')) sel = '.tm-search';
    const range = typeof field.selectionStart === 'number' && (tag === 'input' || tag === 'textarea') ? [field.selectionStart, field.selectionEnd] as const : undefined;
    fn();
    if (a.isConnected || !sel) return;
    const next = this.root.querySelector<HTMLElement>(`${tag}${sel}`);
    if (!next) return;
    next.focus({ preventScroll: true });
    if (range && (next instanceof HTMLInputElement || next instanceof HTMLTextAreaElement)) {
      try {
        next.setSelectionRange(range[0], range[1]);
      } catch { /* not a text input */ }
    }
  }

  /** Vesper's line over the banner, typed out letter by letter. */
  private narrate(): void {
    const p = this.$<HTMLElement>('.tm-ntext');
    const el = p?.querySelector<HTMLElement>('.typed');
    if (!p || !el) return;
    // Vesper speaks one line of old wisdom about work and time (one per day).
    const q = quoteOfTheDay();
    const text = `vesper murmurs: "${q.text}" — ${q.by}`;
    if (p.dataset.text === text) return;
    p.dataset.text = text;
    // The full text sits invisibly underneath, so the box has its final size while it types.
    p.querySelector('.full')!.textContent = text;
    window.clearInterval(this.narrateTimer);
    if (reducedMotion()) {
      el.textContent = text;
      return;
    }
    let i = 0;
    el.textContent = '';
    this.narrateTimer = window.setInterval(() => {
      i = Math.min(text.length, i + 2);
      el.textContent = text.slice(0, i);
      if (i >= text.length) window.clearInterval(this.narrateTimer);
    }, 28);
  }

  private renderDynamic(): void {
    this.keepFocus(() => {
      this.narrate();
      this.renderMenubar();
      this.renderMain();
      this.renderSide();
      this.renderTasks();
      // Forms are never re-rendered under the user's fingers; inspect panels follow the data.
      if (this.modal?.kind === 'inspect') this.renderModal();
    });
  }

  private live(): BoardProject[] {
    return this.state.projects.filter((p) => p.status !== 'archived');
  }

  private clockText(): { code: string; name: string; t: string }[] {
    const now = new Date();
    return REALMS.map((r, i) => ({
      code: r.code, name: r.name,
      t: new Intl.DateTimeFormat('en-GB', { timeZone: r.tz, hour: '2-digit', minute: '2-digit', second: i === 0 ? '2-digit' : undefined, hourCycle: 'h23' }).format(now),
    }));
  }

  private tickClocks(): void {
    const el = this.$('.tm-clocks');
    if (!el) return;
    const c = this.clockText();
    if (el.children.length !== c.length) el.innerHTML = c.map((r, i) => `<span class="${i === 0 ? 'home' : ''}" title="${r.name}"><i>${r.code}</i><time></time></span>`).join('');
    el.querySelectorAll('time').forEach((t, i) => {
      if (t.textContent !== c[i].t) t.textContent = c[i].t;
    });
  }

  private renderMenubar(): void {
    this.$('.tm-demo')?.toggleAttribute('hidden', !this.state.sample);
    const w = this.weather;
    const u = this.state.usage;
    const wx = this.$('.tm-mwx');
    if (wx) wx.innerHTML = w ? `<span class="g" aria-hidden="true">${WX[w.kind].glyph}</span><b>${Math.round(w.temp)}°</b><span class="dim">${WX[w.kind].text}</span>` : '<span class="dim">no signal</span>';
    const mana = this.$<HTMLElement>('.tm-mmana');
    if (mana) {
      mana.hidden = !u;
      if (u) mana.innerHTML = `<span>SES</span>${meter(u.session.pct, '', 'Session usage')}<span>${u.session.pct}%</span><span>WK</span>${meter(u.week.pct, '', 'Weekly usage')}<span>${u.week.pct}%</span>`;
    }
    this.renderSound();
    this.tickClocks();
  }

  private renderSound(): void {
    const m = isMuted();
    this.root.querySelectorAll<HTMLElement>('[data-act="sound"]').forEach((b) => {
      b.classList.toggle('off', m);
      b.setAttribute('aria-pressed', String(!m));
      b.setAttribute('aria-label', m ? 'Sound off: turn on' : 'Sound on: turn off');
      b.title = m ? 'Sound off' : 'Sound on';
    });
  }

  private renderMain(): void {
    const v = VIEWS.find((x) => x.id === this.view)!;
    const win = this.winEl('main');
    if (!win) return;
    win.querySelector('.tm-wtitle')!.textContent = v.file;
    win.querySelector('.tm-wicon')!.innerHTML = icon(v.icon, 14);
    win.querySelectorAll('.tm-wbtn').forEach((b) => b.setAttribute('aria-label', `${(b as HTMLElement).title} ${v.file}`));
    this.$('.tm-prompt')!.textContent = `C:\\${v.dir}>`;
    const s = this.state;
    const counts: Record<View, string> = {
      quests: String(this.live().length), scrolls: String(s.notes.length), inbox: String(s.inbox.length),
      vault: String(s.projects.filter((p) => p.status === 'archived').length), usage: s.usage ? `${s.usage.week.pct}%` : '—',
    };
    this.root.querySelectorAll<HTMLElement>('.tm-tab').forEach((t) => {
      const on = t.dataset.view === this.view;
      t.classList.toggle('on', on);
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      t.querySelector('i')!.textContent = counts[t.dataset.view as View];
    });
    this.$('.tm-content')!.setAttribute('aria-labelledby', `tm-tab-${this.view}`);
    this.root.querySelectorAll<HTMLElement>('.tm-railbtn[data-view]').forEach((b) => {
      const on = b.dataset.view === this.view && this.wins.main === 'open' && this.pane === 'main';
      b.classList.toggle('on', on);
      if (on) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    this.renderToolbar();
    this.renderContent();
    this.renderTasks();
  }

  private renderToolbar(): void {
    const el = this.$('.tm-toolbar');
    if (!el) return;
    if (this.view === 'quests') {
      const counts: Record<string, number> = { all: this.live().length };
      this.live().forEach((p) => (counts[p.category] = (counts[p.category] ?? 0) + 1));
      const ac = { you: 0, waiting: 0, fine: 0 };
      this.live().forEach((p) => ac[attentionOf(p)]++);
      el.innerHTML = `
        <div class="tm-filters" role="group" aria-label="Filter quests">
          ${(['you', 'waiting', 'fine'] as AttentionKey[]).map((a) => `<button type="button" class="tm-att-chip ${ATT[a].cls} ${this.att === a ? 'on' : ''}" data-att="${a}" aria-pressed="${this.att === a}"><span aria-hidden="true">${ATT[a].glyph}</span><b>${ac[a]}</b>${ATT[a].label}</button>`).join('')}
          <span class="tm-sep" aria-hidden="true"></span>
          ${[['all', 'ALL'], ...Object.entries(AREAS).map(([k, v]) => [k, v.toUpperCase()])].filter(([k]) => k === 'all' || counts[k] || this.area === k).map(([k, l]) =>
            `<button type="button" class="tm-chip ${this.area === k ? 'on' : ''}" data-area="${k}" aria-pressed="${this.area === k}" style="--c:${k === 'all' ? 'var(--g)' : AREA_COLOR[k as Area]}">${l}<i>${counts[k] ?? 0}</i></button>`).join('')}
        </div>
        <div class="tm-tright"><label class="tm-searchwrap"><span aria-hidden="true">⌕</span><input class="tm-search" type="search" placeholder="search quests  /" value="${esc(this.q)}" aria-label="Search quests" spellcheck="false" />
          <button type="button" class="tm-sclear" data-act="clear-search" aria-label="Clear search" title="Clear search" ${this.q ? '' : 'hidden'}>×</button></label>
        <button type="button" class="tm-btn primary" data-act="new">+ NEW QUEST</button></div>`;
    } else if (this.view === 'scrolls') {
      const topics = [...new Set(this.state.notes.map((n) => n.topic || 'General'))].sort();
      if (this.topic !== 'all' && !topics.includes(this.topic)) this.topic = 'all';
      el.innerHTML = `<div class="tm-filters" role="group" aria-label="Filter scrolls">${topics.length > 1 ? [['all', 'ALL'], ...topics.map((t) => [t, t.toUpperCase()])].map(([k, l]) => `<button type="button" class="tm-chip ${this.topic === k ? 'on' : ''}" data-topic="${esc(k)}" aria-pressed="${this.topic === k}">${esc(l)}</button>`).join('') : ''}</div>
        <div class="tm-tright"><button type="button" class="tm-btn primary" data-act="new-note">+ NEW SCROLL</button></div>`;
    } else {
      const sub: Record<View, string> = { quests: '', scrolls: '', inbox: 'loose ideas — promote one to a quest when it is real', vault: 'sealed quests — unseal one to bring it back', usage: 'Claude usage this session and week' };
      el.innerHTML = `<p class="tm-sub">${sub[this.view]}</p>`;
    }
  }

  private filtered(): boolean {
    return this.area !== 'all' || !!this.q || !!this.att;
  }

  private renderContent(): void {
    const el = this.$('.tm-content');
    if (!el) return;
    el.innerHTML = { quests: () => this.questsHTML(), scrolls: () => this.scrollsHTML(), inbox: () => this.inboxHTML(), vault: () => this.vaultHTML(), usage: () => this.usageHTML() }[this.view]();
  }

  /** Staggered entrance for tiles and rows, only on a view switch (not on every data change). */
  private setIntro(): void {
    const c = this.$<HTMLElement>('.tm-content');
    if (!c) return;
    c.classList.remove('intro');
    void c.offsetWidth;
    c.classList.add('intro');
    window.setTimeout(() => c.classList.remove('intro'), 900);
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
      html += `<section class="tm-group" data-group="${g}" style="--c:${AREA_COLOR[g]}" aria-label="${AREAS[g]}">
        <div class="tm-glabel" ${drag ? 'draggable="true" title="Drag to reorder areas"' : ''} data-gdrag="${g}"><span class="h" aria-hidden="true">⋮⋮</span>${AREAS[g].toUpperCase()}<i>${list.length}</i><span class="rule"></span></div>
        <div class="tm-tiles" data-group="${g}">${list.map((p) => this.tileHTML(p, drag, i++)).join('') || '<div class="tm-drop">drop a quest here</div>'}</div>
      </section>`;
    }
    const why = this.q ? ` to “${esc(this.q)}”` : this.att ? ` marked ${ATT[this.att].label.toLowerCase()}` : '';
    return html || `<div class="tm-empty"><p>&gt; no quests answer${why}. the room is quiet.</p>${this.filtered() ? '<button type="button" class="tm-btn sm" data-act="clear-filters">CLEAR FILTERS</button>' : ''}</div>`;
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
      <article class="tm-tile att-${A.cls}" style="--c:${col}" data-id="${esc(p.id)}" tabindex="0" ${drag ? 'draggable="true"' : ''} aria-label="${esc(p.name)}: ${A.label.toLowerCase()}${why ? ` — ${esc(why)}` : ''}">
        <div class="tm-heat" title="Heat: how recently this quest was touched">${meter(Math.round(heat * 100), 'heat', 'Heat')}</div>
        <div class="tm-tmeta"><span class="tm-att ${A.cls}"><span aria-hidden="true">${A.glyph}</span>${A.label}</span><span>${n === null ? '—' : agoTime(p.updatedAt)}</span></div>
        <div class="tm-ticon">${icon(AREA_ICON[p.category], 64, 'var(--c)', 'var(--hi)')}</div>
        <h3>${esc(p.name)}</h3>
        ${why ? `<p class="tm-why">${esc(why)}</p>` : '<p class="tm-why dim">—</p>'}
        <div class="tm-tfoot">
          <span class="tm-gh">${gh?.openIssues ? `<span title="${gh.openIssues.length} open issues">⌥${gh.openIssues.length}</span>${gh.openPRs ? ` <span class="pr" title="${gh.openPRs} open PRs">PR${gh.openPRs}</span>` : ''}` : p.status === 'parked' ? 'parked' : ''}</span>
          <span class="tm-tbtns"><button type="button" class="tm-ico" data-edit="${esc(p.id)}" aria-label="Configure ${esc(p.name)}" title="Configure (e)">⚙</button>
          ${jump ? `<a class="tm-jump" href="${esc(jump)}" target="_blank" rel="noopener noreferrer" title="Jump in" aria-label="Jump into ${esc(p.name)}">JUMP IN ▸</a>` : ''}</span>
        </div>
      </article>
      ${caption ? `<p class="tm-caption ${A.cls}${cold ? ' cold' : ''}">${esc(caption)}</p>` : ''}
    </div>`;
  }

  private scrollsHTML(): string {
    const notes = this.state.notes;
    const topics = [...new Set(notes.map((n) => n.topic || 'General'))].sort();
    let html = '';
    let i = 0;
    for (const t of topics) {
      if (this.topic !== 'all' && this.topic !== t) continue;
      const g = notes.filter((n) => (n.topic || 'General') === t).sort((a, b) => Number(b.pinned) - Number(a.pinned) || (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
      html += `<section class="tm-group" aria-label="${esc(t)}"><div class="tm-glabel static">${esc(t.toUpperCase())}<i>${g.length}</i><span class="rule"></span></div>
        <div class="tm-notes">${g.map((n) => `<button type="button" class="tm-note ${n.pinned ? 'pinned' : ''}" data-note="${esc(n.id)}" style="--i:${i++}"><span class="t">${esc(n.text)}</span><span class="f">${n.remind ? '<span title="In the daily omen" aria-label="in the daily omen">↻</span>' : ''}${n.pinned ? '<span title="Pinned" aria-label="pinned">▲</span>' : ''}</span></button>`).join('')}</div></section>`;
    }
    return html || '<div class="tm-empty"><p>&gt; no scrolls yet. write one with “+ NEW SCROLL” or type: note &lt;text&gt;</p></div>';
  }

  private inboxHTML(): string {
    const items = this.state.inbox;
    return `<div class="tm-inv">
      <ul class="tm-slots">${items.map((it, i) => `<li class="tm-slot" style="--i:${i}"><span class="b" aria-hidden="true">${icon('chest', 22)}</span><span class="t">${esc(it.text)}</span><span class="d">${esc(it.added)}</span>
        <span class="tm-slotbtns"><button type="button" class="tm-btn sm" data-promote="${i}" aria-label="Promote “${esc(it.text)}” to a quest">→ QUEST</button><button type="button" class="tm-ico" data-rm="${i}" aria-label="Discard “${esc(it.text)}”" title="Discard">✕</button></span></li>`).join('') || '<li class="tm-empty"><p>&gt; your pack is empty. a rare and peaceful thing.</p></li>'}</ul>
      <form class="tm-inline" data-form="inbox"><span aria-hidden="true">&gt;</span><input name="idea" placeholder="capture an idea…" aria-label="Capture an idea" /><button type="submit" class="tm-btn">STOW</button></form>
    </div>`;
  }

  private vaultHTML(): string {
    const arch = this.state.projects.filter((p) => p.status === 'archived').sort((a, b) => (b.archivedAt ?? '').localeCompare(a.archivedAt ?? ''));
    if (!arch.length) return '<div class="tm-empty"><p>&gt; the vault is empty.</p></div>';
    return `<table class="tm-table"><thead><tr><th scope="col">QUEST</th><th scope="col">SEALED</th><th scope="col">WHY</th><th scope="col">LAST STATE</th><th scope="col"><span class="sr">Actions</span></th></tr></thead><tbody>
      ${arch.map((p, i) => `<tr style="--i:${i}"><td data-l="QUEST">${esc(p.name)}</td><td data-l="SEALED">${esc(p.archivedAt ?? '')}</td><td data-l="WHY">${esc(p.archiveReason || '—')}</td><td data-l="LAST STATE">${esc(p.lastStopped || '—')}</td><td class="act"><button type="button" class="tm-btn sm" data-unarch="${esc(p.id)}" aria-label="Unseal ${esc(p.name)}">UNSEAL</button></td></tr>`).join('')}
    </tbody></table>`;
  }

  private usageHTML(): string {
    const u = this.state.usage;
    if (!u) return '<div class="tm-empty"><p>&gt; no mana readings yet.</p></div>';
    return `<div class="tm-usage">
      ${u.forecast ? `<p class="tm-warn">⚠ ${esc(u.forecast)}</p>` : ''}
      <div class="tm-upair">
        <div class="tm-ucard"><div class="tm-uhead">${icon('mana', 28)}<span>CURRENT SESSION</span></div><div class="big">${u.session.pct}%</div>${meter(u.session.pct, 'lg', 'Session usage')}<div class="dim">resets ${esc(u.session.resets)}</div></div>
        <div class="tm-ucard"><div class="tm-uhead">${icon('mana', 28)}<span>THIS WEEK</span></div><div class="big">${u.week.pct}%</div>${meter(u.week.pct, 'lg', 'Weekly usage')}<div class="dim">resets ${esc(u.week.resets)}${u.plan ? ` · ${esc(u.plan)} plan` : ''}</div></div>
      </div>
      <div class="tm-ucard"><div class="tm-uhead"><span>THIS WEEK BY PRODUCT</span></div>
        ${u.byProduct.map((r) => `<div class="tm-urow"><span>${esc(r.name)}</span>${meter(r.pct, '', r.name)}<span>${r.pct}%</span></div>`).join('')}</div>
      <p class="dim">captured ${esc(agoTime(u.capturedAt))} · ${esc(fmtDate(u.capturedAt))}</p>
    </div>`;
  }

  private renderSide(): void {
    const set = (id: SideWin, html: string) => {
      const el = this.$(`[data-side="${id}"]`);
      if (el && el.innerHTML !== html) el.innerHTML = html;
    };
    const pool = this.state.notes.filter((n) => n.remind).sort((a, b) => a.id.localeCompare(b.id));
    const dayIdx = Math.floor(Date.now() / 864e5);
    const rem = pool.length ? pool[(((dayIdx + this.reminderOffset) % pool.length) + pool.length) % pool.length] : undefined;
    set('omen', `${rem ? `<blockquote class="tm-omen">“${esc(rem.text)}”</blockquote><p class="dim">— ${esc(rem.topic || 'General')}</p>` : '<p class="dim">no scrolls marked for the daily omen.</p>'}
      ${pool.length > 1 ? '<button type="button" class="tm-btn sm" data-act="next-rem">ANOTHER ↻</button>' : ''}`);
    const w = this.weather;
    set('sky', w ? `<div class="tm-wxbig"><span class="g" aria-hidden="true">${WX[w.kind].glyph}</span><b>${Math.round(w.temp)}°</b><span>${WX[w.kind].text}<em>Amsterdam · wind ${Math.round(w.wind)} km/h${w.live ? '' : ' · offline'}</em></span></div>
      <div class="tm-wxrow"><span>TODAY</span><span aria-hidden="true">${WX[w.today.kind].glyph}</span><span>${Math.round(w.today.max)}° / ${Math.round(w.today.min)}°</span><span>${Math.round(w.today.rainChance)}% rain</span></div>
      <div class="tm-wxrow"><span>TMRW</span><span aria-hidden="true">${WX[w.tomorrow.kind].glyph}</span><span>${Math.round(w.tomorrow.max)}° / ${Math.round(w.tomorrow.min)}°</span><span>${Math.round(w.tomorrow.rainChance)}% rain</span></div>` : '<p class="dim">no signal from the sky.</p>');
    const sch = this.state.schedule;
    const now = Date.now();
    const dayKey = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(d);
    const today = dayKey(new Date());
    const tomorrow = dayKey(new Date(now + 864e5));
    let last = '';
    const events = (sch?.events ?? []).filter((e) => Date.parse(e.start) > now - 3600_000).sort((a, b) => Date.parse(a.start) - Date.parse(b.start)).slice(0, 4).map((e) => {
      const d = new Date(e.start);
      const k = dayKey(d);
      const label = k === today ? 'TODAY' : k === tomorrow ? 'TOMORROW' : new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', weekday: 'short', day: 'numeric', month: 'short' }).format(d).toUpperCase();
      const head = label !== last ? `<div class="tm-day">${label}</div>` : '';
      last = label;
      const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
      const t = `${e.title} ${e.location ?? ''}`.toLowerCase();
      const ic: IconName = /coffee|brunch|lunch|dinner|drink|café|cafe/.test(t) ? 'cup' : /boulder|climb|hike|run|gym|walk/.test(t) ? 'mountain' : /stream|live|broadcast|radio/.test(t) ? 'broadcast' : 'computer';
      return `${head}<div class="tm-ev"><span>${time}</span><span class="tm-evic" aria-hidden="true">${icon(ic, 18)}</span><span>${esc(e.title)}${e.location ? `<em>${esc(e.location)}</em>` : ''}</span></div>`;
    }).join('');
    set('ledger', `${events || '<p class="dim">no entries.</p>'}${sch ? `<p class="dim tm-src">${sch.source === 'sample' ? 'sample entries · filled by the Claude schedule' : `synced ${esc(agoTime(sch.capturedAt))}`}</p>` : ''}`);
    const feed = [...this.state.projects].filter((p) => p.updatedAt).sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')).slice(0, 5);
    set('log', feed.map((p) => `<button type="button" class="tm-feed" data-open="${esc(p.id)}"><span class="dot" style="--c:${COLORS[p.color] ?? AREA_COLOR[p.category]}"></span><span>${esc(p.name)}</span><em>${esc(agoTime(p.updatedAt))}</em></button>`).join('') || '<p class="dim">nothing stirs.</p>');
  }

  // ---------------------------------------------------------------------------
  // Modal windows (inspect / configure / scroll / system)

  private openModal(m: Modal): void {
    const wasOpen = !!this.modal;
    if (!wasOpen) {
      const a = document.activeElement as HTMLElement | null;
      this.modalReturn = a && this.root.contains(a) ? a : undefined;
    }
    window.clearTimeout(this.modalTimer);
    this.disarmAll();
    this.modal = m;
    if (m.kind === 'edit') {
      const p = m.id ? this.state.projects.find((x) => x.id === m.id) : undefined;
      this.pickedColor = p?.color ?? '';
    }
    this.renderModal();
    if (!this.modal) return;
    const wrap = this.$<HTMLElement>('.tm-modalwrap')!;
    wrap.classList.remove('closing');
    wrap.classList.add('open');
    if (!wasOpen) {
      wrap.classList.remove('pop');
      void wrap.offsetWidth;
      wrap.classList.add('pop');
    }
    this.$('.tm-scrim')!.classList.add('open');
    this.root.querySelector('.tm-screen')!.classList.add('modal-open');
    feedback('open');
    const target = wrap.querySelector<HTMLElement>('[autofocus]') ?? wrap.querySelector<HTMLElement>('.tm-mbody ' + FOCUSABLE.split(', ').join(', .tm-mbody ')) ?? wrap.querySelector<HTMLElement>(FOCUSABLE);
    target?.focus({ preventScroll: true });
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) target.setSelectionRange(target.value.length, target.value.length);
  }

  private closeModal(silent = false, instant = false): void {
    if (!this.modal) return;
    this.modal = undefined;
    this.disarmAll();
    const wrap = this.$<HTMLElement>('.tm-modalwrap')!;
    this.$('.tm-scrim')!.classList.remove('open');
    this.root.querySelector('.tm-screen')!.classList.remove('modal-open');
    const done = () => {
      if (this.modal) return;
      wrap.classList.remove('open', 'pop', 'closing');
      wrap.innerHTML = '';
    };
    window.clearTimeout(this.modalTimer);
    if (instant || reducedMotion()) done();
    else {
      wrap.classList.add('closing');
      this.modalTimer = window.setTimeout(done, 170);
    }
    if (!silent) feedback('close');
    const back = this.modalReturn;
    this.modalReturn = undefined;
    if (!this.openState) return;
    if (back?.isConnected && !back.closest('[hidden], .is-min, .is-closed')) back.focus({ preventScroll: true });
    else if (back?.dataset.id) this.$<HTMLElement>(`.tm-tile[data-id="${CSS.escape(back.dataset.id)}"]`)?.focus({ preventScroll: true });
    else this.$<HTMLElement>('.tm-content')?.focus({ preventScroll: true });
  }

  private renderModal(): void {
    const wrap = this.$<HTMLElement>('.tm-modalwrap');
    const m = this.modal;
    if (!wrap || !m) return;
    this.disarmAll();
    if (m.kind === 'inspect') {
      const p = this.state.projects.find((x) => x.id === m.id);
      if (!p) return this.closeModal(true);
      wrap.innerHTML = this.inspectHTML(p);
    } else if (m.kind === 'edit') {
      const p = m.id ? this.state.projects.find((x) => x.id === m.id) : undefined;
      wrap.innerHTML = this.editHTML(p, m.prefill);
    } else if (m.kind === 'note') {
      const n = m.id ? this.state.notes.find((x) => x.id === m.id) : undefined;
      wrap.innerHTML = this.noteHTML(n, m.prefill);
    } else {
      wrap.innerHTML = this.systemHTML();
      this.renderSound();
    }
  }

  private modalWin(title: string, iconName: IconName, color: string, body: string, foot: string): string {
    return `<section class="tm-win tm-modal" style="--c:${color}" role="dialog" aria-modal="true" aria-labelledby="tm-wt-modal">
      ${this.chrome('modal', title, iconName, '<button type="button" class="tm-wbtn close" data-act="close-modal" aria-label="Close (Esc)" title="Close (Esc)">×</button>')}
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
        ${gh?.commits?.length ? `<div class="tm-flabel tm-gap">LATEST ON MAIN</div><ul>${gh.commits.slice(0, 3).map((c) => `<li><a href="${okUrl(c.url) ? esc(c.url) : '#'}" target="_blank" rel="noopener noreferrer"><b>${esc(c.sha.slice(0, 7))}</b> ${esc(c.message.split('\n')[0])}</a><em>${esc(agoTime(c.date))}</em></li>`).join('')}</ul>` : ''}
        ${typeof gh?.openPRs === 'number' ? `<p class="dim">${gh.openPRs} open PR${gh.openPRs === 1 ? '' : 's'}</p>` : ''}
        <div class="tm-links"><a href="https://github.com/${esc(slug)}/issues" target="_blank" rel="noopener noreferrer">ISSUES ↗</a><a href="https://github.com/${esc(slug)}/pulls" target="_blank" rel="noopener noreferrer">PRS ↗</a><a href="https://github.com/${esc(slug)}" target="_blank" rel="noopener noreferrer">REPO ↗</a></div></div>`;
    } else if (p.category === 'code') {
      ghHTML = '<div class="tm-ghbox"><div class="tm-flabel">GITHUB</div><p class="dim">add the repo URL in ⚙ configure to see open issues here.</p></div>';
    }
    const heat = Math.round(heatOf(p) * 100);
    const body = `<div class="tm-ihero"><div class="tm-ticon">${icon(AREA_ICON[p.category], 72, col)}</div>
        <div><h3 class="tm-ititle" style="color:${col}">${esc(p.name)}</h3><div class="tm-att ${A.cls} big"><span aria-hidden="true">${A.glyph}</span>${A.label}</div>
        <div class="tm-iheat"><span class="dim">HEAT</span>${meter(heat, 'heat', 'Heat')}<span class="dim">${heat}%</span></div></div></div>
      ${a === 'waiting' ? sec('WAITING ON', p.waitingOn, '—') : ''}
      ${sec('WHAT IT NEEDS FROM YOU', p.nextAction, 'nothing set')}
      ${sec('WHERE I STOPPED', p.lastStopped, '—')}
      ${ghHTML}
      ${p.notes ? sec('NOTES', p.notes, '') : ''}
      <p class="dim">${esc(AREAS[p.category])} · ${p.status === 'archived' ? 'sealed in the vault · ' : ''}updated ${esc(agoTime(p.updatedAt)) || 'never'}${p.updatedBy ? ` by ${esc(p.updatedBy)}` : ''}${p.updatedAt ? ` · ${esc(fmtDate(p.updatedAt))}` : ''}</p>`;
    const foot = `<button type="button" class="tm-btn" data-edit="${esc(p.id)}">⚙ CONFIGURE</button>
      <span class="grow"></span>
      ${okUrl(p.repoUrl) && !slug ? `<a class="tm-btn" href="${esc(p.repoUrl)}" target="_blank" rel="noopener noreferrer">LINK ↗</a>` : ''}
      ${okUrl(p.claudeUrl) ? `<a class="tm-btn primary" href="${esc(p.claudeUrl)}" target="_blank" rel="noopener noreferrer">JUMP IN ▸</a>` : '<span class="dim">no Claude link yet</span>'}`;
    return this.modalWin(`INSPECT — ${fileName(p.name)}.QST`, AREA_ICON[p.category], col, body, foot);
  }

  private editHTML(p: BoardProject | undefined, prefill = ''): string {
    const v = p ?? { name: prefill, category: (this.area !== 'all' ? this.area : 'life') as Area, attention: '' as const, lastStopped: '', nextAction: '', waitingOn: '', claudeUrl: '', repoUrl: '', notes: '', color: '' };
    const opt = (val: string, label: string, cur: string) => `<option value="${val}" ${val === cur ? 'selected' : ''}>${label}</option>`;
    const body = `<form class="tm-form" data-form="project" novalidate>
        <label>NAME<input name="name" required maxlength="80" value="${esc(v.name)}" ${p ? '' : 'autofocus'} /></label>
        <div class="tm-frow"><label>AREA<select name="category">${(Object.keys(AREAS) as Area[]).map((k) => opt(k, AREAS[k], v.category)).join('')}</select></label>
          <label>ATTENTION<select name="attention">${opt('', 'Auto (from fields)', v.attention)}${opt('you', 'Needs you', v.attention)}${opt('waiting', 'Waiting on someone', v.attention)}${opt('fine', 'Steady', v.attention)}</select></label></div>
        <fieldset class="tm-colours"><legend class="tm-flabel">COLOUR</legend><div class="tm-swatches" role="radiogroup" aria-label="Colour">
          <button type="button" class="tm-sw none ${this.pickedColor ? '' : 'on'}" data-color="" role="radio" aria-checked="${!this.pickedColor}" title="Area default" aria-label="Area default colour">✕</button>
          ${Object.entries(COLORS).map(([k, c]) => `<button type="button" class="tm-sw ${this.pickedColor === k ? 'on' : ''}" data-color="${k}" role="radio" aria-checked="${this.pickedColor === k}" title="${k}" aria-label="${k}" style="--c:${c}"></button>`).join('')}</div></fieldset>
        <label>WHERE I STOPPED<textarea name="lastStopped" placeholder="the exact spot, so returning takes 30 seconds">${esc(v.lastStopped)}</textarea></label>
        <label>WHAT IT NEEDS FROM YOU<textarea name="nextAction" placeholder="why this plate needs you (shown on the tile)" ${p ? 'autofocus' : ''}>${esc(v.nextAction)}</textarea></label>
        <label>WAITING ON<input name="waitingOn" placeholder="person, reply, event… (optional)" value="${esc(v.waitingOn)}" /></label>
        <div class="tm-frow"><label>CLAUDE LINK<input name="claudeUrl" type="url" inputmode="url" placeholder="https://claude.ai/…" value="${esc(v.claudeUrl)}" /></label>
          <label>REPO / OTHER LINK<input name="repoUrl" type="url" inputmode="url" placeholder="https://github.com/…" value="${esc(v.repoUrl)}" /></label></div>
        <label>NOTES<textarea name="notes" placeholder="context">${esc(v.notes)}</textarea></label>
        <p class="tm-ferr" role="alert"></p>
        ${p?.updatedAt ? `<p class="dim">last updated ${esc(fmtDate(p.updatedAt))} (${esc(agoTime(p.updatedAt))})${p.updatedBy ? ` by ${esc(p.updatedBy)}` : ''}</p>` : ''}
        <button type="submit" hidden></button>
      </form>`;
    const foot = `${p ? `<button type="button" class="tm-btn danger" data-act="archive" data-id="${esc(p.id)}">SEAL IN VAULT</button><button type="button" class="tm-btn ghost danger" data-act="delete" data-id="${esc(p.id)}">DELETE</button>` : ''}
      <span class="grow"></span><span class="dim tm-hint">ctrl+↵</span>
      <button type="button" class="tm-btn primary" data-act="save-project" data-id="${esc(p?.id ?? '')}">${p ? 'SAVE' : 'ACCEPT QUEST'} ▸</button>`;
    return this.modalWin(p ? `CONFIGURE — ${fileName(p.name)}.QST` : 'NEW_QUEST.QST', p ? AREA_ICON[p.category] : 'scroll', p ? (COLORS[p.color] ?? AREA_COLOR[p.category]) : 'var(--g)', body, foot);
  }

  private noteHTML(n: BoardNote | undefined, prefill = ''): string {
    const topics = [...new Set(this.state.notes.map((x) => x.topic).filter(Boolean))];
    const body = `<form class="tm-form" data-form="note" novalidate>
        <label>TOPIC<input name="topic" list="tm-topics" placeholder="e.g. Mindset, Work" value="${esc(n?.topic ?? (this.topic !== 'all' ? this.topic : ''))}" /></label>
        <datalist id="tm-topics">${topics.map((t) => `<option value="${esc(t)}">`).join('')}</datalist>
        <label>SCROLL<textarea name="text" required autofocus class="tall" placeholder="something to remember or reflect on">${esc(n?.text ?? prefill)}</textarea></label>
        <label class="check"><input type="checkbox" name="remind" ${n ? (n.remind ? 'checked' : '') : 'checked'} /> include in the daily omen</label>
        <label class="check"><input type="checkbox" name="pinned" ${n?.pinned ? 'checked' : ''} /> pin to top</label>
        <p class="tm-ferr" role="alert"></p>
        <button type="submit" hidden></button>
      </form>`;
    const foot = `${n ? `<button type="button" class="tm-btn ghost danger" data-act="delete-note" data-id="${esc(n.id)}">BURN SCROLL</button>` : ''}<span class="grow"></span><span class="dim tm-hint">ctrl+↵</span>
      <button type="button" class="tm-btn primary" data-act="save-note" data-id="${esc(n?.id ?? '')}">SAVE ▸</button>`;
    return this.modalWin(n ? `${fileName(n.topic || 'SCROLL')}.TXT` : 'NEW_SCROLL.TXT', 'scroll', 'var(--amber)', body, foot);
  }

  private systemHTML(): string {
    const demo = this.state.sample && this.store.reset ? `<div class="tm-sysrow"><div><div class="tm-flabel">DEMO BOARD</div><p class="dim">everything here is made up. what you change is kept in this browser only.</p></div>
        <button type="button" class="tm-btn danger" data-act="reset-demo">RESET DEMO</button></div>` : '';
    const body = `${demo}<div class="tm-sysrow"><div><div class="tm-flabel">SPEAKER</div><p class="dim">blips, boots and fanfares. haptics follow on phones.</p></div>
        <button type="button" class="tm-toggle" data-act="sound"><span class="knob"></span><span class="on">ON</span><span class="off">OFF</span></button></div>
      <div class="tm-flabel">COMMANDS</div>
      <dl class="tm-help">${COMMANDS.map(([c, d]) => `<dt>${esc(c)}</dt><dd>${esc(d)}</dd>`).join('')}</dl>
      <div class="tm-flabel">KEYS</div>
      <dl class="tm-help keys">${KEYS.map(([k, d]) => `<dt>${k.split(' · ').map((x) => `<kbd>${esc(x)}</kbd>`).join(' ')}</dt><dd>${esc(d)}</dd>`).join('')}</dl>
      <p class="dim">NIGHT//DESK v0.9.3 · ${this.state.sample ? 'demo board (this browser)' : 'live board'} · ${this.live().length} quests · ${this.state.notes.length} scrolls</p>`;
    const foot = `<button type="button" class="tm-btn" data-act="reboot">↻ REBOOT</button><span class="grow"></span><a class="tm-btn" data-os href="./board.html">OS ONLY ↗</a><a class="tm-btn" data-room href="./?enter">ENTER THE ROOM ↗</a><button type="button" class="tm-btn danger" data-act="exit">⏻ BACK TO THE DESK</button>`;
    return this.modalWin('SYSTEM.CFG // HELP', 'gear', 'var(--g)', body, foot);
  }

  // ---------------------------------------------------------------------------
  // Actions

  private formError(msg: string, field?: HTMLElement | null): void {
    this.shake(this.$('.tm-modal'));
    const el = this.$('.tm-ferr');
    if (el) el.textContent = msg;
    this.root.querySelectorAll('.tm-form [aria-invalid]').forEach((x) => x.removeAttribute('aria-invalid'));
    if (field) {
      field.setAttribute('aria-invalid', 'true');
      field.focus();
    }
  }

  private async saveProject(id: string): Promise<void> {
    const f = this.$<HTMLFormElement>('form[data-form="project"]');
    if (!f) return;
    const field = (k: string) => f.elements.namedItem(k) as HTMLInputElement;
    const val = (k: string) => field(k).value.trim();
    const name = val('name');
    if (!name) return this.formError('every quest needs a name.', field('name'));
    for (const k of ['claudeUrl', 'repoUrl']) {
      if (val(k) && !okUrl(val(k))) return this.formError('the rune is malformed: links must start with https://', field(k));
    }
    const m = this.modal;
    const before = id ? this.state.projects.find((p) => p.id === id) : undefined;
    const data: Partial<BoardProject> & { name: string } = {
      name, category: val('category') as Area, attention: val('attention') as BoardProject['attention'], lastStopped: val('lastStopped'),
      nextAction: val('nextAction'), waitingOn: val('waitingOn'), claudeUrl: val('claudeUrl'), repoUrl: val('repoUrl'), notes: val('notes'), color: this.pickedColor,
    };
    const nid = await this.store.saveProject(data, id || undefined);
    this.closeModal(true);
    if (!id) {
      // A promoted idea only leaves the pack once the quest really exists.
      const from = m?.kind === 'edit' ? m.fromInbox : undefined;
      if (from) {
        const i = this.state.inbox.findIndex((x) => x.text === from.text && x.added === from.added);
        if (i >= 0) await this.store.setInbox(this.state.inbox.filter((_, j) => j !== i));
      }
      this.toast('NEW QUEST ACCEPTED', name, AREA_ICON[data.category ?? 'life'], 'achieve');
      this.say(from ? `> “${from.text}” leaves your pack and takes shape as a quest.` : `> a new quest begins: ${name}.`);
      if (this.view !== 'quests') this.go('quests');
      this.openModal({ kind: 'inspect', id: nid });
    } else {
      const after = this.state.projects.find((p) => p.id === id);
      const resolved = before && after && attentionOf(before) === 'you' && attentionOf(after) !== 'you';
      if (resolved) this.toast('SUMMONS ANSWERED', `${name} is steady again`, 'd20', 'achieve');
      else this.toast('QUEST LOG UPDATED', name, AREA_ICON[data.category ?? 'life']);
      this.say(`> the quest log of ${name} is amended.`);
    }
  }

  private async saveNote(id: string): Promise<void> {
    const f = this.$<HTMLFormElement>('form[data-form="note"]');
    if (!f) return;
    const ta = f.elements.namedItem('text') as HTMLTextAreaElement;
    const text = ta.value.trim();
    if (!text) return this.formError('a scroll with no words is just paper.', ta);
    const topic = (f.elements.namedItem('topic') as HTMLInputElement).value.trim();
    await this.store.saveNote({
      text, topic,
      remind: (f.elements.namedItem('remind') as HTMLInputElement).checked, pinned: (f.elements.namedItem('pinned') as HTMLInputElement).checked,
    }, id || undefined);
    this.closeModal(true);
    this.toast(id ? 'SCROLL REWRITTEN' : 'SCROLL WRITTEN', text.slice(0, 40), 'scroll');
    if (this.view !== 'scrolls') this.say(`> a scroll is filed under ${(topic || 'general').toLowerCase()}. type go scrolls.`);
  }

  private async seal(p: BoardProject): Promise<void> {
    await this.store.archive(p.id);
    this.toast('SEALED IN THE VAULT', p.name, 'vault', 'success', { label: 'UNDO', run: () => this.store.unarchive(p.id) });
    this.say(`> ${p.name} is sealed in the vault.`);
  }

  private disarmAll(): void {
    this.armed.forEach((t) => window.clearTimeout(t));
    this.armed.clear();
  }

  /** Two-step confirm: the first click arms the button (per action + id), the second fires. */
  private arm(key: string, btn: HTMLElement, label: string): boolean {
    if (this.armed.has(key)) {
      window.clearTimeout(this.armed.get(key));
      this.armed.delete(key);
      return true;
    }
    const orig = btn.textContent ?? '';
    btn.textContent = label;
    btn.classList.add('armed');
    feedback('error');
    this.armed.set(key, window.setTimeout(() => {
      this.armed.delete(key);
      if (!btn.isConnected) return;
      btn.textContent = orig;
      btn.classList.remove('armed');
    }, 3000));
    return false;
  }

  private onPointerDown(e: PointerEvent): void {
    const w = (e.target as HTMLElement).closest<HTMLElement>('.tm-win[data-win]');
    if (w) this.setActive(w.dataset.win as WinId);
  }

  private onFocusIn(e: FocusEvent): void {
    const w = (e.target as HTMLElement).closest<HTMLElement>('.tm-win[data-win]');
    if (w) this.setActive(w.dataset.win as WinId);
  }

  private onDblClick(e: MouseEvent): void {
    const t = e.target as HTMLElement;
    if (t.closest('button') || isPhone()) return;
    const bar = t.closest('.tm-wbar');
    const w = bar?.closest<HTMLElement>('.tm-win[data-win]');
    if (w) this.windowControl('max', w.dataset.win as WinId);
  }

  private async onClick(e: MouseEvent): Promise<void> {
    const t = e.target as HTMLElement;
    if (this.booting) return;
    if (t.closest('a')) {
      feedback('tap');
      return;
    }
    if (t.classList.contains('tm-scrim')) return this.closeModal();
    const btn = t.closest<HTMLElement>('[data-act],[data-view],[data-att],[data-area],[data-topic],[data-edit],[data-note],[data-promote],[data-rm],[data-unarch],[data-color],[data-open],[data-wctl],[data-task],[data-launch],[data-fold],[data-world]');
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
    if (!d.act || !['save-project', 'save-note', 'archive', 'delete', 'delete-note', 'exit', 'enter', 'sound', 'close-modal', 'system'].includes(d.act)) feedback('tap');
    if (d.fold) return this.toggleFold(d.fold as SideWin);
    if (d.world !== undefined) return this.setPane('world');
    if (d.wctl) return this.windowControl(d.wctl, d.target as WinId);
    if (d.task) return this.taskClick(d.task as WinId);
    if (d.launch) return this.go(d.launch as View);
    if (d.view) return this.go(d.view as View);
    if (d.att !== undefined) {
      this.att = this.att === d.att ? '' : (d.att as AttentionKey);
      if (this.view !== 'quests') this.go('quests');
      else this.keepFocus(() => this.renderMain());
      if (this.wins.main !== 'open') this.setWin('main', 'open');
      return;
    }
    if (d.area) {
      this.area = d.area as Area | 'all';
      return this.keepFocus(() => this.renderMain());
    }
    if (d.topic) {
      this.topic = d.topic;
      return this.keepFocus(() => this.renderMain());
    }
    if (d.edit) return this.openModal({ kind: 'edit', id: d.edit });
    if (d.open) return this.openModal({ kind: 'inspect', id: d.open });
    if (d.note) return this.openModal({ kind: 'note', id: d.note });
    if (d.color !== undefined) {
      this.pickedColor = d.color;
      this.root.querySelectorAll<HTMLElement>('.tm-sw').forEach((s) => {
        const on = s.dataset.color === d.color;
        s.classList.toggle('on', on);
        s.setAttribute('aria-checked', String(on));
      });
      return;
    }
    if (d.promote !== undefined) {
      const it = this.state.inbox[Number(d.promote)];
      if (!it) return;
      return this.openModal({ kind: 'edit', prefill: it.text, fromInbox: it });
    }
    if (d.rm !== undefined) {
      const i = Number(d.rm);
      const it = this.state.inbox[i];
      if (!it) return;
      await this.store.setInbox(this.state.inbox.filter((_, j) => j !== i));
      this.say(`> you discard “${it.text}”.`);
      this.toast('ITEM DISCARDED', it.text.slice(0, 40), 'chest', 'tap', {
        label: 'UNDO',
        run: async () => {
          const items = [...this.state.inbox];
          items.splice(Math.min(i, items.length), 0, it);
          await this.store.setInbox(items);
          this.say(`> “${it.text}” is back in your pack.`);
        },
      });
      return;
    }
    if (d.unarch) {
      const p = this.state.projects.find((x) => x.id === d.unarch);
      await this.store.unarchive(d.unarch);
      this.toast('QUEST UNSEALED', p?.name ?? '', 'vault', 'achieve');
      return;
    }
    switch (d.act) {
      case 'enter': return;
      case 'exit': return this.onExit();
      case 'reset-demo':
        if (!this.arm('reset-demo', btn, 'REALLY RESET?')) return;
        await this.store.reset?.();
        this.closeModal(true);
        this.toast('DEMO RESET', 'the board is as it was', 'crystal', 'tap');
        return;
      case 'sound':
        setMuted(!isMuted());
        this.renderSound();
        feedback(isMuted() ? 'close' : 'success');
        this.say(isMuted() ? '> the speaker falls silent.' : '> the speaker crackles to life.');
        return;
      case 'system': return this.openModal({ kind: 'system' });
      case 'cmd': return this.toggleCmd(!this.cmdOpen, true);
      case 'reboot': return this.reboot();
      case 'new': return this.openModal({ kind: 'edit' });
      case 'new-note': return this.openModal({ kind: 'note' });
      case 'close-modal': return this.closeModal();
      case 'next-rem': this.reminderOffset++; return this.keepFocus(() => this.renderSide());
      case 'clear-search': {
        this.q = '';
        this.renderContent();
        btn.hidden = true;
        const s = this.$<HTMLInputElement>('.tm-search');
        if (s) {
          s.value = '';
          s.focus();
        }
        return;
      }
      case 'clear-filters':
        this.q = '';
        this.att = '';
        this.area = 'all';
        this.renderMain();
        this.$<HTMLElement>('.tm-content')?.focus({ preventScroll: true });
        return;
      case 'save-project': return this.saveProject(d.id ?? '');
      case 'save-note': return this.saveNote(d.id ?? '');
      case 'archive': {
        if (!this.arm(`archive:${d.id}`, btn, 'REALLY SEAL?')) return;
        const p = this.state.projects.find((x) => x.id === d.id);
        this.closeModal(true);
        if (p) await this.seal(p);
        return;
      }
      case 'delete': {
        if (!this.arm(`delete:${d.id}`, btn, 'REALLY DELETE?')) return;
        const p = this.state.projects.find((x) => x.id === d.id);
        await this.store.deleteProject(d.id!);
        this.closeModal(true);
        this.toast('QUEST ABANDONED', p?.name ?? '', 'scroll', 'tap');
        return;
      }
      case 'delete-note': {
        if (!this.arm(`delete-note:${d.id}`, btn, 'REALLY BURN?')) return;
        const n = this.state.notes.find((x) => x.id === d.id);
        await this.store.deleteNote(d.id!);
        this.closeModal(true);
        this.toast('SCROLL BURNED', n?.text.slice(0, 40) ?? '', 'scroll', 'tap', n ? {
          label: 'UNDO',
          run: () => this.store.saveNote({ text: n.text, topic: n.topic, remind: n.remind, pinned: n.pinned }),
        } : undefined);
        return;
      }
    }
  }

  private reboot(): void {
    this.closeModal(true, true);
    this.say('> rebooting…');
    this.boot(true);
  }

  private go(v: View): void {
    const fromWorld = this.pane !== 'main';
    this.setPane('main', true);
    if (this.wins.main !== 'open') this.setWin('main', 'open');
    else this.setActive('main');
    if (fromWorld && this.view === v) this.keepFocus(() => this.renderMain());
    if (this.maximized && this.maximized !== 'main') this.setMax(undefined, true);
    if (this.view === v) return;
    this.view = v;
    this.keepFocus(() => this.renderMain());
    const c = this.$<HTMLElement>('.tm-content');
    c?.scrollTo({ top: 0 });
    c?.classList.remove('swap');
    void c?.offsetWidth;
    c?.classList.add('swap');
    this.setIntro();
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
      const x = this.$<HTMLElement>('.tm-sclear');
      if (x) x.hidden = !t.value;
    } else if (t === this.cmdInput) {
      this.histIdx = -1;
      this.updateCaret(true);
    } else if (t.getAttribute('aria-invalid')) {
      t.removeAttribute('aria-invalid');
      const err = this.$('.tm-ferr');
      if (err) err.textContent = '';
    }
  }

  private async onSubmit(e: Event): Promise<void> {
    e.preventDefault();
    const f = e.target as HTMLFormElement;
    if (f.classList.contains('tm-cmd')) {
      const input = this.cmdInput;
      const line = input.value.trim();
      input.value = '';
      this.histIdx = -1;
      this.updateCaret();
      if (line) {
        if (this.history[this.history.length - 1] !== line) this.history.push(line);
        if (this.history.length > 50) this.history.shift();
        await this.run(line);
      }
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

  // ---------------------------------------------------------------------------
  // Command line

  /** Draw the block cursor where the caret is (the native caret is hidden). */
  private updateCaret(typing = false): void {
    const input = this.cmdInput;
    const field = input.parentElement!;
    const caret = field.querySelector<HTMLElement>('.tm-caret')!;
    field.classList.toggle('empty', !input.value);
    this.measure ??= document.createElement('canvas').getContext('2d') ?? undefined;
    if (this.measure) {
      this.measure.font = getComputedStyle(input).font;
      const pos = input.selectionDirection === 'backward' ? input.selectionStart ?? 0 : input.selectionEnd ?? input.value.length;
      const x = this.measure.measureText(input.value.slice(0, pos)).width - input.scrollLeft;
      caret.style.transform = `translateX(${Math.max(0, Math.min(x, input.clientWidth - 4))}px)`;
    }
    if (typing) {
      field.classList.add('typing');
      window.clearTimeout(this.caretIdle);
      this.caretIdle = window.setTimeout(() => field.classList.remove('typing'), 480);
    }
  }

  private find(name: string, pool = this.state.projects): BoardProject | undefined {
    const q = name.trim().toLowerCase();
    if (!q) return undefined;
    return pool.find((p) => p.name.toLowerCase() === q) ?? pool.find((p) => p.id === q) ?? pool.find((p) => p.name.toLowerCase().includes(q) || p.id.includes(q));
  }

  private complete(input: HTMLInputElement): void {
    const val = input.value;
    const m = /^(\S*)(\s+)?(.*)$/.exec(val)!;
    const [, verb, space, rest] = m;
    let options: string[];
    let prefix: string;
    let stem: string;
    if (!space) {
      options = VERBS;
      prefix = '';
      stem = verb;
    } else {
      const v = verb.toLowerCase();
      const pool = v === 'unseal' ? this.state.projects.filter((p) => p.status === 'archived') : ['look', 'inspect', 'open', 'edit', 'config', 'seal'].includes(v) ? this.live() : [];
      options = v === 'go' || v === 'cd' ? ['quests', 'scrolls', 'inventory', 'vault', 'mana'] : v === 'sound' ? ['on', 'off'] : pool.map((p) => p.name.toLowerCase());
      prefix = `${verb} `;
      stem = rest;
    }
    const hits = options.filter((o) => o.startsWith(stem.toLowerCase()));
    if (!hits.length) return feedback('error');
    if (hits.length === 1) {
      input.value = `${prefix}${hits[0]}${space ? '' : ' '}`;
    } else {
      let common = hits[0];
      for (const h of hits) while (!h.startsWith(common)) common = common.slice(0, -1);
      if (common.length > stem.length) input.value = `${prefix}${common}`;
      else this.say(`> ${hits.slice(0, 8).join(' · ')}${hits.length > 8 ? ' …' : ''}`);
    }
    feedback('type');
    input.setSelectionRange(input.value.length, input.value.length);
    this.updateCaret(true);
  }

  /** The command line: a tiny text-adventure parser over the board's actions. */
  private async run(line: string): Promise<void> {
    const [verb, ...rest] = line.split(/\s+/);
    const arg = rest.join(' ').trim();
    const v = verb.toLowerCase();
    this.say(`${this.$('.tm-prompt')!.textContent} ${line}`);
    const viewAlias: Record<string, View> = { quests: 'quests', quest: 'quests', projects: 'quests', board: 'quests', scrolls: 'scrolls', notes: 'scrolls', inbox: 'inbox', inventory: 'inbox', inv: 'inbox', pack: 'inbox', ideas: 'inbox', vault: 'vault', archive: 'vault', archived: 'vault', mana: 'usage', usage: 'usage' };
    const fail = (msg: string) => {
      this.shake(this.$('.tm-cmd'));
      this.say(msg);
    };
    const need = (what: string) => fail(`> ${v} what? try: ${v} <${what}>`);
    switch (v) {
      case 'help': case '?': case 'man':
        this.openModal({ kind: 'system' });
        return this.say('> the manual unrolls.');
      case 'go': case 'cd': case 'quests': case 'projects': case 'board': case 'scrolls': case 'notes': case 'inbox': case 'inventory': case 'inv': case 'pack': case 'ideas': case 'vault': case 'archive': case 'archived': case 'mana': case 'usage': {
        const word = (v === 'go' || v === 'cd' ? arg : v).toLowerCase().replace(/^\.\.$/, 'quests');
        if (!word) return need('view');
        const target = viewAlias[word];
        if (!target) return fail('> you cannot go that way.');
        this.go(target);
        return this.say(`> you enter the ${target === 'usage' ? 'mana well' : target === 'inbox' ? 'inventory' : target}.`);
      }
      case 'find': case 'search': case 'grep': case 'filter': {
        this.q = arg;
        this.att = '';
        this.area = 'all';
        if (this.view !== 'quests') this.go('quests');
        else this.renderMain();
        if (!arg) return this.say('> the quest log shows everything again.');
        const n = this.$<HTMLElement>('.tm-content')?.querySelectorAll('.tm-tile').length ?? 0;
        return this.say(`> ${n} quest${n === 1 ? '' : 's'} answer to “${arg}”.`);
      }
      case 'look': case 'inspect': case 'cat': case 'open': case 'show': {
        if (!arg) return need('quest');
        const p = this.find(arg);
        if (!p) return fail('> you see no such quest here.');
        this.openModal({ kind: 'inspect', id: p.id });
        return this.say(`> you unfurl the scroll of ${p.name}.`);
      }
      case 'edit': case 'config': case 'configure': {
        if (!arg) return need('quest');
        const p = this.find(arg);
        if (!p) return fail('> you see no such quest here.');
        return this.openModal({ kind: 'edit', id: p.id });
      }
      case 'new': case 'quest': case 'add':
        return this.openModal({ kind: 'edit', prefill: arg });
      case 'idea': case 'stow': case 'capture':
        if (!arg) return need('text');
        await this.store.setInbox([...this.state.inbox, { text: arg, added: new Date().toISOString().slice(0, 10) }]);
        this.toast('ITEM STOWED', arg.slice(0, 40), 'chest');
        return this.say(`> you tuck “${arg}” into your pack.`);
      case 'note': case 'scroll': case 'write':
        if (!arg) return this.openModal({ kind: 'note' });
        await this.store.saveNote({ text: arg, topic: 'General', remind: false, pinned: false });
        this.toast('SCROLL WRITTEN', arg.slice(0, 40), 'scroll');
        return this.say('> a scroll is filed under general.');
      case 'seal': {
        if (!arg) return need('quest');
        const p = this.find(arg, this.live());
        if (!p) return fail('> you see no such quest here.');
        return this.seal(p);
      }
      case 'unseal': case 'restore': {
        if (!arg) return need('quest');
        const p = this.find(arg, this.state.projects.filter((x) => x.status === 'archived'));
        if (!p) return fail('> no such quest sleeps in the vault.');
        await this.store.unarchive(p.id);
        this.toast('QUEST UNSEALED', p.name, 'vault', 'achieve');
        return this.say(`> ${p.name} stirs and returns to the quest log.`);
      }
      case 'roll': case 'd20': {
        const n = 1 + Math.floor(Math.random() * 20);
        if (n === 20) this.toast('NATURAL TWENTY!', 'the dice favour you', 'd20', 'achieve');
        else feedback(n === 1 ? 'error' : 'tap');
        return this.say(`> the d20 tumbles… ${n}${n === 1 ? '. the dice frown upon you.' : '.'}`);
      }
      case 'sound': case 'mute': case 'unmute': {
        const want = v === 'mute' ? false : v === 'unmute' ? true : arg === 'on' ? true : arg === 'off' ? false : isMuted();
        setMuted(!want);
        this.renderSound();
        if (want) feedback('success');
        return this.say(want ? '> the speaker crackles to life.' : '> the speaker falls silent.');
      }
      case 'time': case 'date': case 'clock':
        feedback('tap');
        return this.say(`> ${this.clockText().map((c) => `${c.code} ${c.t.slice(0, 5)}`).join(' · ')}`);
      case 'clear': case 'cls':
        this.log = [];
        return this.say();
      case 'reboot': case 'restart':
        return this.reboot();
      case 'desk': case 'room':
        if (this.root.classList.contains('tm-app')) return location.assign('./?enter');
        return this.onExit();
      case 'os':
        if (this.root.classList.contains('tm-app')) return this.say('> you are already in the machine.');
        return location.assign('./board.html');
      case 'exit': case 'quit': case 'logout': case 'bye':
        return this.onExit();
      default:
        return fail(`> “${verb}” is not a word the terminal knows. type help.`);
    }
  }

  // ---------------------------------------------------------------------------
  // Keyboard

  private onKey(e: KeyboardEvent): void {
    if (!this.openState || this.booting) {
      if (e.key === 'Escape' && this.openState) {
        e.stopPropagation();
        this.onExit();
      }
      return;
    }
    // The OS covers the whole page: a key aimed at anything outside it (body, the 3D canvas) is ours.
    const t = this.root.contains(e.target as Node) ? e.target as HTMLElement : this.root;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && !(t as HTMLInputElement).type?.match(/^(checkbox|radio|button|submit)$/);
    const mod = e.ctrlKey || e.metaKey;

    if (e.key === 'Escape') {
      // Always ours: the 3D scene must not see Escape while the OS is up.
      e.stopPropagation();
      e.preventDefault();
      if (this.modal) return this.closeModal();
      if (t === this.cmdInput && this.cmdInput.value) {
        this.cmdInput.value = '';
        return this.updateCaret();
      }
      if (this.cmdOpen) return this.toggleCmd(false, true);
      if (t.classList.contains('tm-search') && (t as HTMLInputElement).value) {
        (t as HTMLInputElement).value = '';
        this.q = '';
        this.renderContent();
        this.$<HTMLElement>('.tm-sclear')?.setAttribute('hidden', '');
        return;
      }
      if (typing) return t.blur();
      if (this.maximized) return this.setMax(undefined);
      return this.onExit();
    }

    if (this.modal) {
      if (mod && e.key === 'Enter') {
        e.preventDefault();
        if (this.modal.kind === 'edit') void this.saveProject(this.modal.id ?? '');
        else if (this.modal.kind === 'note') void this.saveNote(this.modal.id ?? '');
        return;
      }
      if (e.key === 'Tab') return this.trapTab(e);
      if (!typing && e.key === 'Enter' && t.classList.contains('tm-sw')) return;
      return;
    }

    if (mod && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      this.cmdInput.focus();
      return this.updateCaret();
    }

    if (t === this.cmdInput) {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        if (!this.history.length) return;
        e.preventDefault();
        if (this.histIdx === -1) this.histDraft = this.cmdInput.value;
        const n = this.history.length;
        this.histIdx = e.key === 'ArrowUp' ? (this.histIdx === -1 ? n - 1 : Math.max(0, this.histIdx - 1)) : this.histIdx === -1 ? -1 : this.histIdx + 1;
        if (this.histIdx >= n) this.histIdx = -1;
        this.cmdInput.value = this.histIdx === -1 ? this.histDraft : this.history[this.histIdx];
        this.cmdInput.setSelectionRange(this.cmdInput.value.length, this.cmdInput.value.length);
        feedback('type');
        return this.updateCaret(true);
      }
      if (e.key === 'Tab' && this.cmdInput.value && !e.shiftKey) {
        e.preventDefault();
        return this.complete(this.cmdInput);
      }
      requestAnimationFrame(() => this.updateCaret());
      return;
    }
    if (typing || mod || (e.altKey && !e.key.startsWith('Arrow'))) return;

    // Roving focus inside the tab strip and the rail.
    if (t.classList.contains('tm-tab') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End')) {
      e.preventDefault();
      const i = VIEWS.findIndex((v) => v.id === t.dataset.view);
      const n = e.key === 'Home' ? 0 : e.key === 'End' ? VIEWS.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + VIEWS.length) % VIEWS.length;
      feedback('tap');
      this.go(VIEWS[n].id);
      this.$<HTMLElement>(`#tm-tab-${VIEWS[n].id}`)?.focus();
      return;
    }
    if (t.classList.contains('tm-railbtn') && (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      const all = [...this.root.querySelectorAll<HTMLElement>('.tm-railbtn')];
      const i = all.indexOf(t);
      all[(i + (e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1) + all.length) % all.length].focus();
      return;
    }

    const v = VIEWS.find((x) => x.key === e.key);
    if (v && !e.altKey) {
      feedback('tap');
      return this.go(v.id);
    }
    if (e.key === '/') {
      e.preventDefault();
      if (this.view !== 'quests') this.go('quests');
      else if (this.wins.main !== 'open') this.setWin('main', 'open');
      this.$<HTMLInputElement>('.tm-search')?.focus();
      return;
    }
    if (e.key === '?') {
      e.preventDefault();
      return this.openModal({ kind: 'system' });
    }
    if (e.key === 'n') {
      e.preventDefault();
      return this.openModal(this.view === 'scrolls' ? { kind: 'note' } : { kind: 'edit' });
    }
    if (t.closest('.tm-taskbar, .tm-menubar, .tm-wbar, .tm-toolbar, .tm-side')) return;
    if (this.view !== 'quests' || this.wins.main !== 'open') return;

    const tiles = [...this.root.querySelectorAll<HTMLElement>('.tm-tile')];
    const cur = t.classList.contains('tm-tile') ? t : null;
    const i = cur ? tiles.indexOf(cur) : -1;
    const focusTile = (el?: HTMLElement) => {
      if (!el || el === cur) return;
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
      feedback('type');
    };
    if (e.altKey && cur) {
      e.preventDefault();
      return void this.moveTile(cur.dataset.id!, e.key);
    }
    const vertical = (dir: 1 | -1) => {
      if (!cur) return tiles[0];
      const r = cur.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cand = tiles.map((el) => ({ el, r: el.getBoundingClientRect() })).filter(({ r: o }) => (dir > 0 ? o.top > r.bottom - 4 : o.bottom < r.top + 4));
      if (!cand.length) return undefined;
      const rowTop = dir > 0 ? Math.min(...cand.map((c) => c.r.top)) : Math.max(...cand.map((c) => c.r.top));
      return cand.filter((c) => Math.abs(c.r.top - rowTop) < 6).sort((a, b) => Math.abs(a.r.left + a.r.width / 2 - cx) - Math.abs(b.r.left + b.r.width / 2 - cx))[0]?.el;
    };
    switch (e.key) {
      case 'j': case 'ArrowRight': e.preventDefault(); return focusTile(tiles[i < 0 ? 0 : Math.min(tiles.length - 1, i + 1)]);
      case 'k': case 'ArrowLeft': e.preventDefault(); return focusTile(tiles[i < 0 ? 0 : Math.max(0, i - 1)]);
      case 'ArrowDown': e.preventDefault(); return focusTile(vertical(1));
      case 'ArrowUp': e.preventDefault(); return focusTile(vertical(-1));
      case 'Home': if (cur) { e.preventDefault(); focusTile(tiles[0]); } return;
      case 'End': if (cur) { e.preventDefault(); focusTile(tiles[tiles.length - 1]); } return;
      case 'Enter': case ' ':
        if (!cur) return;
        e.preventDefault();
        return this.openModal({ kind: 'inspect', id: cur.dataset.id! });
      case 'e':
        if (!cur) return;
        e.preventDefault();
        return this.openModal({ kind: 'edit', id: cur.dataset.id! });
    }
  }

  private trapTab(e: KeyboardEvent): void {
    const modal = this.$<HTMLElement>('.tm-modal');
    if (!modal) return;
    const els = [...modal.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => !x.hidden && x.offsetParent !== null);
    if (!els.length) return;
    const first = els[0];
    const last = els[els.length - 1];
    const a = document.activeElement as HTMLElement;
    if (!modal.contains(a)) {
      e.preventDefault();
      first.focus();
    } else if (e.shiftKey && a === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && a === last) {
      e.preventDefault();
      first.focus();
    }
  }

  // ---------------------------------------------------------------------------
  // Phone layout: panes, folding side windows, the command line behind a button, swipes

  /** Phones: show the quest window or the world pane (banner + side windows). */
  private setPane(p: Pane, quiet = false): void {
    const desk = this.$<HTMLElement>('.tm-desktop');
    if (!desk) return;
    const changed = this.pane !== p;
    this.pane = p;
    desk.dataset.pane = p;
    const world = this.$<HTMLElement>('.tm-railbtn[data-world]');
    world?.classList.toggle('on', p === 'world');
    if (p === 'world') world?.setAttribute('aria-current', 'page');
    else world?.removeAttribute('aria-current');
    if (!changed || quiet) return;
    if (p === 'world') {
      this.root.querySelectorAll<HTMLElement>('.tm-railbtn[data-view]').forEach((b) => {
        b.classList.remove('on');
        b.removeAttribute('aria-current');
      });
      desk.scrollTo({ top: 0 });
      desk.classList.remove('swap');
      void desk.offsetWidth;
      desk.classList.add('swap');
      this.narrate();
    }
  }

  private toggleFold(id: SideWin): void {
    const w = this.winEl(id);
    if (!w) return;
    const folded = !this.folds.has(id);
    if (folded) this.folds.add(id);
    else this.folds.delete(id);
    w.classList.toggle('folded', folded);
    w.querySelector('[data-fold]')?.setAttribute('aria-expanded', String(!folded));
    try {
      localStorage.setItem(FOLD_KEY, JSON.stringify([...this.folds]));
    } catch { /* ignore */ }
  }

  /** Phones keep the command line folded away behind the >_ button. */
  private toggleCmd(open: boolean, focus = false): void {
    if (this.cmdOpen === open) return;
    this.cmdOpen = open;
    this.$('.tm-screen')?.classList.toggle('cmd-open', open);
    const b = this.$<HTMLElement>('[data-act="cmd"]');
    b?.classList.toggle('on', open);
    b?.setAttribute('aria-expanded', String(open));
    if (!focus) return;
    if (open) {
      this.cmdInput.focus({ preventScroll: true });
      this.updateCaret();
    } else if (document.activeElement === this.cmdInput) {
      b?.focus({ preventScroll: true });
    }
  }

  private onTouchStart(e: TouchEvent): void {
    const t = e.target as HTMLElement;
    // Horizontal scrollers, fields and the bars keep their own gestures.
    if (e.touches.length !== 1 || this.modal || this.booting || !isPhone() || t.closest('.tm-toolbar, input, textarea, select, .tm-taskbar, .tm-rail, .tm-menubar, .tm-modalwrap')) {
      this.swipe = undefined;
      return;
    }
    const p = e.touches[0];
    this.swipe = { x: p.clientX, y: p.clientY, t: performance.now() };
  }

  /** Swipe left / right on the board: next / previous view (the world pane sits after MANA). */
  private onTouchEnd(e: TouchEvent): void {
    const s = this.swipe;
    this.swipe = undefined;
    if (!s || this.modal || e.changedTouches.length !== 1) return;
    const p = e.changedTouches[0];
    const dx = p.clientX - s.x;
    const dy = p.clientY - s.y;
    if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 2 || performance.now() - s.t > 700) return;
    const order: (View | 'world')[] = [...VIEWS.map((v) => v.id), 'world'];
    const i = order.indexOf(this.pane === 'world' ? 'world' : this.view);
    const next = order[i + (dx < 0 ? 1 : -1)];
    if (!next) return feedback('error');
    feedback('tap');
    if (next === 'world') this.setPane('world');
    else this.go(next);
  }

  // ---------------------------------------------------------------------------
  // Reordering (keyboard + drag and drop)

  private orderSnapshot(): string {
    return [...this.root.querySelectorAll<HTMLElement>('.tm-tiles')].map((b) => `${b.dataset.group}:${[...b.querySelectorAll<HTMLElement>('.tm-tile')].map((t) => t.dataset.id).join(',')}`).join('|');
  }

  private orderItems(): { id: string; category: Area; order: number }[] {
    const items: { id: string; category: Area; order: number }[] = [];
    let idx = 0;
    this.root.querySelectorAll<HTMLElement>('.tm-tiles').forEach((box) => {
      box.querySelectorAll<HTMLElement>('.tm-tile').forEach((c) => {
        idx++;
        items.push({ id: c.dataset.id!, category: box.dataset.group as Area, order: idx * 10 });
      });
    });
    return items;
  }

  /** Alt+arrows: move the focused quest within its area (←/→) or to the next area (↑/↓). */
  private async moveTile(id: string, key: string): Promise<void> {
    if (this.filtered()) {
      this.say('> clear the filters to rearrange quests.');
      return feedback('error');
    }
    const tile = this.$<HTMLElement>(`.tm-tile[data-id="${CSS.escape(id)}"]`);
    const wrap = tile?.closest<HTMLElement>('.tm-tilewrap');
    const box = wrap?.parentElement;
    if (!tile || !wrap || !box) return;
    const before = this.orderSnapshot();
    if (key === 'ArrowLeft' && wrap.previousElementSibling) box.insertBefore(wrap, wrap.previousElementSibling);
    else if (key === 'ArrowRight' && wrap.nextElementSibling) box.insertBefore(wrap.nextElementSibling, wrap);
    else if (key === 'ArrowUp' || key === 'ArrowDown') {
      const boxes = [...this.root.querySelectorAll<HTMLElement>('.tm-tiles')];
      const to = boxes[boxes.indexOf(box) + (key === 'ArrowDown' ? 1 : -1)];
      if (!to) return feedback('error');
      to.querySelector('.tm-drop')?.remove();
      if (key === 'ArrowDown') to.prepend(wrap);
      else to.append(wrap);
    }
    if (this.orderSnapshot() === before) return feedback('error');
    tile.focus({ preventScroll: true });
    feedback('tap');
    await this.store.reorder(this.orderItems());
    const p = this.state.projects.find((x) => x.id === id);
    this.say(`> ${p?.name ?? 'the quest'} moves${key === 'ArrowUp' || key === 'ArrowDown' ? ` to ${AREAS[p?.category ?? 'life'].toLowerCase()}` : ''}.`);
  }

  private onDragStart(e: DragEvent): void {
    const t = e.target as HTMLElement;
    const tile = t.closest<HTMLElement>('.tm-tile');
    const g = t.closest<HTMLElement>('[data-gdrag]');
    this.dropped = false;
    this.dragBefore = this.orderSnapshot();
    if (tile) {
      this.dragId = tile.dataset.id;
      tile.closest('.tm-tilewrap')?.classList.add('dragging');
    } else if (g) {
      this.dragGroup = g.dataset.gdrag as Area;
      this.dragBefore = this.state.groups.join(',');
      g.closest('.tm-group')?.classList.add('dragging');
    } else return;
    this.$('.tm-content')?.classList.add('dragmode');
    feedback('tap');
    e.dataTransfer?.setData('text/plain', this.dragId ?? this.dragGroup ?? '');
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
  }

  private onDragOver(e: DragEvent): void {
    if (this.dragId) {
      const box = (e.target as HTMLElement).closest<HTMLElement>('.tm-tiles');
      if (!box) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      this.root.querySelectorAll('.tm-tiles.over').forEach((b) => b !== box && b.classList.remove('over'));
      box.classList.add('over');
      const dragging = this.root.querySelector<HTMLElement>('.tm-tilewrap.dragging');
      if (!dragging) return;
      const after = [...box.querySelectorAll<HTMLElement>('.tm-tilewrap:not(.dragging)')].find((c) => {
        const r = c.getBoundingClientRect();
        return e.clientY < r.top + r.height / 2 || (e.clientY < r.bottom && e.clientX < r.left + r.width / 2);
      });
      box.querySelector('.tm-drop')?.remove();
      if (after) {
        if (dragging.nextElementSibling !== after) box.insertBefore(dragging, after);
      } else if (box.lastElementChild !== dragging) box.appendChild(dragging);
    } else if (this.dragGroup) {
      const sec = (e.target as HTMLElement).closest<HTMLElement>('.tm-group');
      const content = this.$<HTMLElement>('.tm-content');
      const dragging = this.root.querySelector<HTMLElement>('.tm-group.dragging');
      if (!sec || !content || !dragging) return;
      e.preventDefault();
      if (sec === dragging) return;
      const r = sec.getBoundingClientRect();
      const ref = e.clientY < r.top + r.height / 2 ? sec : sec.nextSibling;
      if (ref !== dragging && dragging.nextSibling !== ref) content.insertBefore(dragging, ref);
    }
  }

  private onDragLeave(e: DragEvent): void {
    const box = (e.target as HTMLElement).closest?.('.tm-tiles');
    if (box && !box.contains(e.relatedTarget as Node)) box.classList.remove('over');
  }

  private async onDragEnd(): Promise<void> {
    this.$('.tm-content')?.classList.remove('dragmode');
    this.root.querySelectorAll('.tm-tiles.over').forEach((b) => b.classList.remove('over'));
    this.root.querySelectorAll('.dragging').forEach((b) => b.classList.remove('dragging'));
    if (this.dragId) {
      const id = this.dragId;
      this.dragId = undefined;
      if (!this.dropped || this.orderSnapshot() === this.dragBefore) {
        this.renderContent(); // cancelled or unchanged: put everything back
        return;
      }
      await this.store.reorder(this.orderItems());
      this.$<HTMLElement>(`.tm-tile[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
      this.toast('QUEST LOG REORDERED', '', 'scroll', 'tap');
    } else if (this.dragGroup) {
      this.dragGroup = undefined;
      const groups = [...this.root.querySelectorAll<HTMLElement>('.tm-group[data-group]')].map((g) => g.dataset.group as Area);
      if (!this.dropped || groups.join(',') === this.dragBefore) {
        this.renderContent();
        return;
      }
      await this.store.setGroups(groups);
      this.toast('REALMS REARRANGED', '', 'scroll', 'tap');
    }
  }
}
