import {
  AREA_COLOR, AREAS, COLORS, STALE_DAYS, attentionOf, okUrl,
  type Area, type AttentionKey, type BoardNote, type BoardProject, type BoardState, type BoardStore,
} from '../../data/board';
import type { Weather, WeatherKind } from '../../data/weather';
import { DigitalRain } from './rain';
import './terminal.css';

type View = 'quests' | 'scrolls' | 'inbox' | 'vault' | 'usage';
type Drawer = { kind: 'inspect'; id: string } | { kind: 'edit'; id?: string; prefill?: string } | { kind: 'note'; id?: string; prefill?: string };

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const ATT: Record<AttentionKey, { label: string; glyph: string; cls: string }> = {
  you: { label: 'NEEDS YOU', glyph: '!', cls: 'you' },
  waiting: { label: 'WAITING', glyph: '◷', cls: 'wait' },
  fine: { label: 'TICKING ALONG', glyph: '✓', cls: 'fine' },
};

const VIEWS: { id: View; label: string; key: string; hint: string }[] = [
  { id: 'quests', label: 'QUESTS', key: '1', hint: 'projects' },
  { id: 'scrolls', label: 'SCROLLS', key: '2', hint: 'notes & reminders' },
  { id: 'inbox', label: 'INBOX', key: '3', hint: 'loose ideas' },
  { id: 'vault', label: 'VAULT', key: '4', hint: 'archived' },
  { id: 'usage', label: 'MANA', key: '5', hint: 'Claude usage' },
];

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
const bar = (pct: number, w = 18) => {
  const n = Math.round((Math.max(0, Math.min(100, pct)) / 100) * w);
  return `<span class="tm-bar ${pct >= 80 ? 'hi' : pct >= 60 ? 'mid' : ''}">${'█'.repeat(n)}<i>${'░'.repeat(w - n)}</i></span>`;
};

/**
 * NIGHT//DESK terminal: the Project Board's full functionality as a 90s hacker terminal
 * (phosphor on black, digital rain, CRT scanlines, a command line) with light text-adventure
 * flavour. All reads/writes go through a BoardStore.
 */
export class Terminal {
  private readonly root: HTMLDivElement;
  private rain?: DigitalRain;
  private state: BoardState;
  private weather?: Weather;
  private view: View = 'quests';
  private area: Area | 'all' = 'all';
  private att: AttentionKey | '' = '';
  private q = '';
  private topic = 'all';
  private reminderOffset = 0;
  private drawer?: Drawer;
  private pickedColor = '';
  private log: string[] = [];
  private openState = false;
  private clockTimer?: number;
  private dragId?: string;
  private dragGroup?: Area;
  private armed = new Map<string, number>();

  constructor(private readonly store: BoardStore, private readonly onExit: () => void) {
    this.state = store.get();
    this.root = document.createElement('div');
    this.root.className = 'tm';
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Night Desk terminal');
    document.body.appendChild(this.root);
    this.buildShell();
    store.subscribe((s) => {
      this.state = s;
      if (this.openState) this.renderDynamic();
    });
    this.root.addEventListener('click', (e) => this.onClick(e));
    this.root.addEventListener('input', (e) => this.onInput(e));
    this.root.addEventListener('submit', (e) => this.onSubmit(e));
    this.root.addEventListener('keydown', (e) => this.onKey(e));
    this.root.addEventListener('dragstart', (e) => this.onDragStart(e));
    this.root.addEventListener('dragover', (e) => this.onDragOver(e));
    this.root.addEventListener('drop', (e) => this.onDrop(e));
    this.root.addEventListener('dragend', () => this.onDragEnd());
  }

  get isOpen(): boolean {
    return this.openState;
  }

  setWeather(w: Weather): void {
    this.weather = w;
    if (this.openState) {
      this.renderTop();
      this.renderRail();
    }
  }

  open(): void {
    this.openState = true;
    this.root.hidden = false;
    this.root.classList.remove('off');
    void this.root.offsetWidth;
    this.root.classList.add('on');
    this.boot();
    this.renderDynamic();
    this.tickClocks();
    this.clockTimer = window.setInterval(() => this.tickClocks(), 1000);
    this.rain ??= new DigitalRain(this.root.querySelector('.tm-rain') as HTMLCanvasElement);
    this.rain.start();
    window.setTimeout(() => this.$<HTMLInputElement>('.tm-cmd input')?.focus({ preventScroll: true }), 700);
  }

  close(): Promise<void> {
    this.openState = false;
    window.clearInterval(this.clockTimer);
    this.rain?.stop();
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

  private buildShell(): void {
    this.root.innerHTML = `
      <div class="tm-screen">
        <canvas class="tm-rain" aria-hidden="true"></canvas>
        <div class="tm-boot" aria-hidden="true"></div>
        <header class="tm-top">
          <div class="tm-brand"><b>NIGHT//DESK</b><span>v2.0 · uplink AMS-01</span></div>
          <div class="tm-clocks" aria-label="World clocks"></div>
          <div class="tm-wx"></div>
          <div class="tm-mana"></div>
          <button class="tm-exit" data-act="exit" title="Back to the desk (Esc)">⏻ EXIT</button>
        </header>
        <div class="tm-body">
          <nav class="tm-nav" aria-label="Sections"></nav>
          <main class="tm-main">
            <div class="tm-toolbar"></div>
            <div class="tm-content" tabindex="-1"></div>
          </main>
          <aside class="tm-rail"></aside>
        </div>
        <form class="tm-cmd" autocomplete="off">
          <div class="tm-log" aria-live="polite"></div>
          <label><span>&gt;</span><input name="cmd" placeholder="type a command — try “help”, “find raid”, “idea …”, “go scrolls”" spellcheck="false" /></label>
        </form>
        <div class="tm-scrim"></div>
        <aside class="tm-drawer" aria-hidden="true"></aside>
        <div class="tm-toast" role="status"></div>
      </div>`;
  }

  private boot(): void {
    const live = this.state.projects.filter((p) => p.status !== 'archived');
    const you = live.filter((p) => attentionOf(p) === 'you').length;
    const lines = [
      '> establishing uplink AMS-01 ............ OK',
      `> decrypting quest log ................ ${live.length} ENTRIES`,
      `> you stand in a dim room lit by ${live.length} CRTs.${you ? ` ${you} ${you === 1 ? 'demands' : 'demand'} your attention.` : ''}`,
    ];
    const el = this.$<HTMLDivElement>('.tm-boot')!;
    el.innerHTML = lines.map((l, i) => `<p style="animation-delay:${i * 0.12}s">${esc(l)}</p>`).join('');
    el.classList.remove('done');
    void el.offsetWidth;
    el.classList.add('play');
    window.setTimeout(() => el.classList.add('done'), 1300);
  }

  private say(...lines: string[]): void {
    this.log = [...this.log, ...lines].slice(-3);
    const el = this.$('.tm-log');
    if (el) el.innerHTML = this.log.map((l) => `<p>${esc(l)}</p>`).join('');
  }

  private toast(msg: string): void {
    const t = this.$<HTMLDivElement>('.tm-toast')!;
    t.textContent = msg;
    t.classList.add('show');
    window.clearTimeout((t as unknown as { _h: number })._h);
    (t as unknown as { _h: number })._h = window.setTimeout(() => t.classList.remove('show'), 1800);
  }

  // ---------------------------------------------------------------------------
  // Render

  private renderDynamic(): void {
    this.renderTop();
    this.renderNav();
    this.renderToolbar();
    this.renderContent();
    this.renderRail();
    if (this.drawer) this.renderDrawer();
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

  private renderTop(): void {
    const w = this.weather;
    const wx = this.$('.tm-wx');
    if (wx) wx.innerHTML = w
      ? `<span class="g">${WX[w.kind].glyph}</span><b>${Math.round(w.temp)}°</b><span>${WX[w.kind].text}</span><span class="dim">H${Math.round(w.today.max)}° L${Math.round(w.today.min)}°</span>`
      : '<span class="dim">no signal</span>';
    const u = this.state.usage;
    const mana = this.$('.tm-mana');
    if (mana) mana.innerHTML = u
      ? `<span title="Claude usage this session">SES ${bar(u.session.pct, 8)} ${u.session.pct}%</span><span title="Claude usage this week">WK ${bar(u.week.pct, 8)} ${u.week.pct}%</span>`
      : '';
  }

  private live(): BoardProject[] {
    return this.state.projects.filter((p) => p.status !== 'archived');
  }

  private renderNav(): void {
    const s = this.state;
    const counts: Record<View, number | string> = {
      quests: this.live().length, scrolls: s.notes.length, inbox: s.inbox.length,
      vault: s.projects.filter((p) => p.status === 'archived').length, usage: s.usage ? `${s.usage.week.pct}%` : '—',
    };
    const ac = { you: 0, waiting: 0, fine: 0 };
    this.live().forEach((p) => ac[attentionOf(p)]++);
    const el = this.$('.tm-nav');
    if (!el) return;
    el.innerHTML = `
      <div class="tm-navlist">${VIEWS.map((v) => `
        <button class="tm-navbtn ${this.view === v.id ? 'on' : ''}" data-view="${v.id}" title="${v.hint} (${v.key})">
          <span class="k">${v.key}</span><span class="l">${v.label}</span><span class="c">${counts[v.id]}</span>
        </button>`).join('')}
      </div>
      <div class="tm-status">
        <div class="tm-h">STATUS</div>
        ${(['you', 'waiting', 'fine'] as AttentionKey[]).map((a) => `
          <button class="tm-attbtn ${ATT[a].cls} ${this.att === a ? 'on' : ''}" data-att="${a}" title="Filter quests">
            <span class="g">${ATT[a].glyph}</span><b>${ac[a]}</b> ${ATT[a].label.toLowerCase()}
          </button>`).join('')}
      </div>
      <pre class="tm-ascii" aria-hidden="true">   _______
  |.-----.|
  || &gt;_  ||
  ||_____||
  |  ___  |
  '-------'</pre>
      <div class="tm-keys">
        <p><kbd>/</kbd> search</p><p><kbd>n</kbd> new quest</p><p><kbd>j</kbd><kbd>k</kbd> move · <kbd>↵</kbd> open</p><p><kbd>e</kbd> edit · <kbd>Esc</kbd> back</p>
      </div>`;
  }

  private renderToolbar(): void {
    const el = this.$('.tm-toolbar');
    if (!el) return;
    if (this.view === 'quests') {
      const counts: Record<string, number> = { all: this.live().length };
      this.live().forEach((p) => (counts[p.category] = (counts[p.category] ?? 0) + 1));
      const existing = this.$<HTMLInputElement>('.tm-search');
      const keepFocus = document.activeElement === existing;
      el.innerHTML = `
        <div class="tm-title"><h1>QUEST LOG</h1><span class="dim">${this.live().length} active · drag to reorder</span></div>
        <div class="tm-chips">${[['all', 'ALL'], ...Object.entries(AREAS).map(([k, v]) => [k, v.toUpperCase()])].filter(([k]) => k === 'all' || counts[k]).map(([k, l]) =>
          `<button class="tm-chip ${this.area === k ? 'on' : ''}" data-area="${k}" style="--c:${k === 'all' ? 'var(--g)' : AREA_COLOR[k as Area]}">${l} <i>${counts[k] ?? 0}</i></button>`).join('')}</div>
        <label class="tm-searchwrap"><span>⌕</span><input class="tm-search" placeholder="search quests" value="${esc(this.q)}" /></label>
        <button class="tm-btn primary" data-act="new">+ NEW QUEST</button>`;
      if (keepFocus) {
        const s = this.$<HTMLInputElement>('.tm-search');
        s?.focus();
        s?.setSelectionRange(s.value.length, s.value.length);
      }
    } else if (this.view === 'scrolls') {
      const topics = [...new Set(this.state.notes.map((n) => n.topic || 'General'))].sort();
      el.innerHTML = `
        <div class="tm-title"><h1>SCROLLS</h1><span class="dim">reminders & notes</span></div>
        <div class="tm-chips">${topics.length > 1 ? [['all', 'ALL'], ...topics.map((t) => [t, t.toUpperCase()])].map(([k, l]) => `<button class="tm-chip ${this.topic === k ? 'on' : ''}" data-topic="${esc(k)}">${esc(l)}</button>`).join('') : ''}</div>
        <button class="tm-btn primary" data-act="new-note">+ NEW SCROLL</button>`;
    } else {
      const titles: Record<View, [string, string]> = {
        quests: ['', ''], scrolls: ['', ''],
        inbox: ['INBOX', 'unsorted ideas — promote one to a quest when it is real'],
        vault: ['THE VAULT', 'archived quests'],
        usage: ['MANA', 'Claude usage'],
      };
      el.innerHTML = `<div class="tm-title"><h1>${titles[this.view][0]}</h1><span class="dim">${titles[this.view][1]}</span></div>`;
    }
  }

  private filtered(): boolean {
    return this.area !== 'all' || !!this.q || !!this.att;
  }

  private renderContent(): void {
    const el = this.$('.tm-content');
    if (!el) return;
    switch (this.view) {
      case 'quests': el.innerHTML = this.questsHTML(); break;
      case 'scrolls': el.innerHTML = this.scrollsHTML(); break;
      case 'inbox': el.innerHTML = this.inboxHTML(); break;
      case 'vault': el.innerHTML = this.vaultHTML(); break;
      case 'usage': el.innerHTML = this.usageHTML(); break;
    }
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
    for (const g of groups) {
      const list = rest.filter((p) => p.category === g).sort((a, b) => (a.order ?? 1e6) - (b.order ?? 1e6) || a.name.localeCompare(b.name));
      if (!list.length && this.filtered()) continue;
      html += `<section class="tm-group" data-group="${g}" style="--c:${AREA_COLOR[g]}">
        <div class="tm-glabel" ${drag ? 'draggable="true"' : ''} data-gdrag="${g}"><span class="h">⋮⋮</span>${AREAS[g].toUpperCase()} <i>${list.length}</i><span class="rule"></span></div>
        <div class="tm-cards" data-group="${g}">${list.map((p) => this.cardHTML(p, drag)).join('') || '<div class="tm-drop">drop a quest here</div>'}</div>
      </section>`;
    }
    return html || `<p class="tm-empty">&gt; nothing here${this.q ? ' for that search' : ''}. the room is quiet.</p>`;
  }

  private cardHTML(p: BoardProject, drag: boolean): string {
    const a = attentionOf(p);
    const A = ATT[a];
    const col = COLORS[p.color] ?? AREA_COLOR[p.category];
    const n = daysAgo(p.updatedAt);
    const stale = n !== null && n >= STALE_DAYS;
    const why = a === 'waiting' ? `waiting on ${p.waitingOn || 'someone'}` : p.nextAction;
    const gh = p.github;
    const ghLine = gh?.openIssues ? `⌥ ${gh.openIssues.length} open issue${gh.openIssues.length === 1 ? '' : 's'}${gh.openPRs ? ` · ${gh.openPRs} PR${gh.openPRs === 1 ? '' : 's'}` : ''}${gh.commits?.[0] ? ` · commit ${agoTime(gh.commits[0].date)}` : ''}` : '';
    const jump = okUrl(p.claudeUrl) ? p.claudeUrl : okUrl(p.repoUrl) ? p.repoUrl : '';
    return `<article class="tm-card att-${A.cls}" style="--c:${col}" data-id="${esc(p.id)}" tabindex="0" ${drag ? 'draggable="true"' : ''} aria-label="${esc(p.name)}, ${A.label.toLowerCase()}">
      <div class="tm-chead"><h3>${esc(p.name)}</h3><button class="tm-ico" data-edit="${esc(p.id)}" title="Configure" aria-label="Configure ${esc(p.name)}">⚙</button></div>
      <div class="tm-att ${A.cls}"><span>${A.glyph}</span>${A.label}${stale ? ` <em>· quiet ${n}d</em>` : ''}${p.status === 'parked' ? ' <em>· parked</em>' : ''}</div>
      ${why ? `<p class="tm-why">${esc(why)}</p>` : ''}
      ${ghLine ? `<p class="tm-gh">${esc(ghLine)}</p>` : ''}
      <div class="tm-cfoot"><span title="${esc(fmtDate(p.updatedAt))}">${p.updatedAt ? `upd ${agoTime(p.updatedAt)}` : 'never updated'}</span>
        ${jump ? `<a class="tm-jump" href="${esc(jump)}" target="_blank" rel="noopener noreferrer">JUMP IN ▸</a>` : '<span class="dim">no link yet</span>'}</div>
    </article>`;
  }

  private scrollsHTML(): string {
    const notes = this.state.notes;
    const topics = [...new Set(notes.map((n) => n.topic || 'General'))].sort();
    let html = '';
    for (const t of topics) {
      if (this.topic !== 'all' && this.topic !== t) continue;
      const g = notes.filter((n) => (n.topic || 'General') === t).sort((a, b) => Number(b.pinned) - Number(a.pinned) || (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
      html += `<section class="tm-group"><div class="tm-glabel static">${esc(t.toUpperCase())} <i>${g.length}</i><span class="rule"></span></div>
        <div class="tm-notes">${g.map((n) => `<button class="tm-note ${n.pinned ? 'pinned' : ''}" data-note="${esc(n.id)}"><span class="t">${esc(n.text)}</span><span class="f">${n.remind ? '↻' : ''}${n.pinned ? ' ▲' : ''}</span></button>`).join('')}</div></section>`;
    }
    return html || '<p class="tm-empty">&gt; no scrolls yet. write one with “+ NEW SCROLL” or type: note &lt;text&gt;</p>';
  }

  private inboxHTML(): string {
    const items = this.state.inbox;
    return `<div class="tm-panel">
      <ul class="tm-inbox">${items.map((it, i) => `<li><span class="b">◇</span><span class="t">${esc(it.text)}</span><span class="d">${esc(it.added)}</span>
        <button class="tm-btn sm" data-promote="${i}">→ QUEST</button><button class="tm-ico" data-rm="${i}" aria-label="Remove">✕</button></li>`).join('') || '<li class="dim">&gt; empty. a rare and peaceful thing.</li>'}</ul>
      <form class="tm-inline" data-form="inbox"><span>&gt;</span><input name="idea" placeholder="capture an idea…" /><button class="tm-btn">ADD</button></form>
    </div>`;
  }

  private vaultHTML(): string {
    const arch = this.state.projects.filter((p) => p.status === 'archived').sort((a, b) => (b.archivedAt ?? '').localeCompare(a.archivedAt ?? ''));
    if (!arch.length) return '<p class="tm-empty">&gt; the vault is empty.</p>';
    return `<div class="tm-panel"><table class="tm-table"><thead><tr><th>QUEST</th><th>SEALED</th><th>WHY</th><th>LAST STATE</th><th></th></tr></thead><tbody>
      ${arch.map((p) => `<tr><td>${esc(p.name)}</td><td>${esc(p.archivedAt ?? '')}</td><td>${esc(p.archiveReason || '—')}</td><td>${esc(p.lastStopped || '—')}</td><td><button class="tm-btn sm" data-unarch="${esc(p.id)}">UNSEAL</button></td></tr>`).join('')}
    </tbody></table></div>`;
  }

  private usageHTML(): string {
    const u = this.state.usage;
    if (!u) return '<p class="tm-empty">&gt; no usage readings yet.</p>';
    return `<div class="tm-usage">
      ${u.forecast ? `<p class="tm-warn">⚠ ${esc(u.forecast)}</p>` : ''}
      <div class="tm-panel"><div class="tm-h">CLAUDE USAGE <span class="dim">${esc(u.plan ?? '')}</span></div>
        <div class="tm-upair">
          <div><div class="dim">CURRENT SESSION</div><div class="big">${u.session.pct}%</div>${bar(u.session.pct, 28)}<div class="dim">resets ${esc(u.session.resets)}</div></div>
          <div><div class="dim">THIS WEEK</div><div class="big">${u.week.pct}%</div>${bar(u.week.pct, 28)}<div class="dim">resets ${esc(u.week.resets)}</div></div>
        </div></div>
      <div class="tm-panel"><div class="tm-h">THIS WEEK BY PRODUCT</div>
        ${u.byProduct.map((r) => `<div class="tm-urow"><span>${esc(r.name)}</span>${bar(r.pct, 30)}<span>${r.pct}%</span></div>`).join('')}</div>
      <p class="dim">captured ${esc(agoTime(u.capturedAt))} · ${esc(fmtDate(u.capturedAt))}</p>
    </div>`;
  }

  private renderRail(): void {
    const el = this.$('.tm-rail');
    if (!el) return;
    const pool = this.state.notes.filter((n) => n.remind).sort((a, b) => a.id.localeCompare(b.id));
    const dayIdx = Math.floor(Date.now() / 864e5);
    const rem = pool.length ? pool[(((dayIdx + this.reminderOffset) % pool.length) + pool.length) % pool.length] : undefined;
    const w = this.weather;
    const sch = this.state.schedule;
    const now = Date.now();
    const dayKey = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(d);
    const today = dayKey(new Date());
    const tomorrow = dayKey(new Date(now + 864e5));
    let last = '';
    const events = (sch?.events ?? []).filter((e) => Date.parse(e.start) > now - 3600_000).sort((a, b) => Date.parse(a.start) - Date.parse(b.start)).slice(0, 6).map((e) => {
      const d = new Date(e.start);
      const k = dayKey(d);
      const label = k === today ? 'TODAY' : k === tomorrow ? 'TOMORROW' : new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', weekday: 'short', day: 'numeric', month: 'short' }).format(d).toUpperCase();
      const head = label !== last ? `<div class="tm-day">${label}</div>` : '';
      last = label;
      const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
      return `${head}<div class="tm-ev"><span>${time}</span><span>${esc(e.title)}${e.location ? `<em>${esc(e.location)}</em>` : ''}</span></div>`;
    }).join('');
    const feed = [...this.state.projects].filter((p) => p.updatedAt).sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')).slice(0, 4);
    el.innerHTML = `
      <section class="tm-panel tm-omen">
        <div class="tm-h">TODAY'S OMEN <button class="tm-ico" data-act="next-rem" title="Another reminder">↻</button></div>
        ${rem ? `<p class="tm-omentext">${esc(rem.text)}</p>${rem.topic ? `<p class="dim">— ${esc(rem.topic)}</p>` : ''}` : '<p class="dim">no reminders flagged. mark a scroll “daily”.</p>'}
      </section>
      <section class="tm-panel">
        <div class="tm-h">SKY · AMSTERDAM</div>
        ${w ? `<div class="tm-wxbig"><span class="g">${WX[w.kind].glyph}</span><b>${Math.round(w.temp)}°</b><span>${WX[w.kind].text}<em>wind ${Math.round(w.wind)} km/h${w.live ? '' : ' · offline'}</em></span></div>
          <div class="tm-wxrow"><span>TODAY</span><span>${WX[w.today.kind].glyph}</span><span>${Math.round(w.today.max)}° / ${Math.round(w.today.min)}°</span><span>${Math.round(w.today.rainChance)}% rain</span></div>
          <div class="tm-wxrow"><span>TMRW</span><span>${WX[w.tomorrow.kind].glyph}</span><span>${Math.round(w.tomorrow.max)}° / ${Math.round(w.tomorrow.min)}°</span><span>${Math.round(w.tomorrow.rainChance)}% rain</span></div>` : '<p class="dim">no signal</p>'}
      </section>
      <section class="tm-panel">
        <div class="tm-h">LEDGER · AMSTERDAM</div>
        ${events || '<p class="dim">no entries.</p>'}
        ${sch ? `<p class="dim tm-src">${sch.source === 'sample' ? 'sample entries · fills from the Claude schedule' : `synced ${esc(agoTime(sch.capturedAt))}`}</p>` : ''}
      </section>
      <section class="tm-panel">
        <div class="tm-h">RECENT ACTIVITY</div>
        ${feed.map((p) => `<button class="tm-feed" data-open="${esc(p.id)}"><span class="dot" style="--c:${COLORS[p.color] ?? AREA_COLOR[p.category]}"></span><span>${esc(p.name)}</span><em>${esc(agoTime(p.updatedAt))}</em></button>`).join('')}
      </section>`;
  }

  // ---------------------------------------------------------------------------
  // Drawer (inspect / configure / scroll)

  private openDrawer(d: Drawer): void {
    this.drawer = d;
    if (d.kind === 'edit') {
      const p = d.id ? this.state.projects.find((x) => x.id === d.id) : undefined;
      this.pickedColor = p?.color ?? '';
    }
    this.renderDrawer();
    const el = this.$<HTMLElement>('.tm-drawer')!;
    el.classList.add('open');
    el.setAttribute('aria-hidden', 'false');
    this.$('.tm-scrim')!.classList.add('open');
    window.setTimeout(() => (el.querySelector('[autofocus]') as HTMLElement | null ?? el.querySelector('button, input, textarea') as HTMLElement | null)?.focus(), 120);
  }

  private closeDrawer(): void {
    this.drawer = undefined;
    const el = this.$<HTMLElement>('.tm-drawer')!;
    el.classList.remove('open');
    el.setAttribute('aria-hidden', 'true');
    this.$('.tm-scrim')!.classList.remove('open');
  }

  private renderDrawer(): void {
    const el = this.$<HTMLElement>('.tm-drawer');
    const d = this.drawer;
    if (!el || !d) return;
    if (d.kind === 'inspect') {
      const p = this.state.projects.find((x) => x.id === d.id);
      if (!p) return this.closeDrawer();
      el.innerHTML = this.inspectHTML(p);
    } else if (d.kind === 'edit') {
      const p = d.id ? this.state.projects.find((x) => x.id === d.id) : undefined;
      el.innerHTML = this.editHTML(p, d.prefill);
    } else {
      const n = d.id ? this.state.notes.find((x) => x.id === d.id) : undefined;
      el.innerHTML = this.noteHTML(n, d.prefill);
    }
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
      ghHTML = `<div class="tm-ghbox"><div class="tm-flabel">GITHUB · ${esc(slug)}${issues ? ` <span>${issues.length} open</span>` : ''}</div>
        ${issues ? (issues.length ? `<ul>${issues.slice(0, 12).map((i) => `<li><a href="${okUrl(i.url) ? esc(i.url) : '#'}" target="_blank" rel="noopener noreferrer"><b>#${esc(i.number)}</b> ${esc(i.title)}</a>${i.labels?.length ? `<em>${esc(i.labels.slice(0, 2).join(', '))}</em>` : ''}</li>`).join('')}</ul>` : '<p class="dim">no open issues. well met.</p>') : '<p class="dim">issues appear once GitHub is connected.</p>'}
        ${gh?.commits?.length ? `<div class="tm-flabel" style="margin-top:10px">LATEST ON MAIN</div><ul>${gh.commits.slice(0, 3).map((c) => `<li><a href="${okUrl(c.url) ? esc(c.url) : '#'}" target="_blank" rel="noopener noreferrer"><b>${esc(c.sha.slice(0, 7))}</b> ${esc(c.message.split('\n')[0])}</a><em>${esc(agoTime(c.date))}</em></li>`).join('')}</ul>` : ''}
        ${typeof gh?.openPRs === 'number' ? `<p class="dim">${gh.openPRs} open PR${gh.openPRs === 1 ? '' : 's'}</p>` : ''}
        <div class="tm-links"><a href="https://github.com/${esc(slug)}/issues" target="_blank" rel="noopener noreferrer">ISSUES ↗</a><a href="https://github.com/${esc(slug)}/pulls" target="_blank" rel="noopener noreferrer">PRS ↗</a><a href="https://github.com/${esc(slug)}" target="_blank" rel="noopener noreferrer">REPO ↗</a></div></div>`;
    } else if (p.category === 'code') {
      ghHTML = '<div class="tm-ghbox"><div class="tm-flabel">GITHUB</div><p class="dim">add the repo URL in ⚙ configure to see open issues here.</p></div>';
    }
    return `<div class="tm-dhead" style="--c:${col}"><div><div class="tm-dkicker">INSPECT</div><h2>${esc(p.name)}</h2></div>
        <div class="tm-dbtns"><button class="tm-btn" data-edit="${esc(p.id)}">⚙ CONFIGURE</button><button class="tm-ico" data-act="close-drawer" aria-label="Close">✕</button></div></div>
      <div class="tm-dbody">
        <div class="tm-att ${A.cls} big"><span>${A.glyph}</span>${A.label}</div>
        ${a === 'waiting' ? sec('WAITING ON', p.waitingOn, '—') : ''}
        ${sec('WHAT IT NEEDS FROM YOU', p.nextAction, 'nothing set')}
        ${sec('WHERE I STOPPED', p.lastStopped, '—')}
        ${ghHTML}
        ${p.notes ? sec('NOTES', p.notes, '') : ''}
        <p class="dim">${esc(AREAS[p.category])} · updated ${esc(agoTime(p.updatedAt)) || 'never'}${p.updatedBy ? ` by ${esc(p.updatedBy)}` : ''}${p.updatedAt ? ` · ${esc(fmtDate(p.updatedAt))}` : ''}</p>
      </div>
      <div class="tm-dfoot">${okUrl(p.claudeUrl) ? `<a class="tm-btn primary" href="${esc(p.claudeUrl)}" target="_blank" rel="noopener noreferrer">JUMP IN ▸</a>` : '<span class="dim">no Claude link yet — add one in ⚙ configure.</span>'}
        ${okUrl(p.repoUrl) && !slug ? `<a class="tm-btn" href="${esc(p.repoUrl)}" target="_blank" rel="noopener noreferrer">LINK ↗</a>` : ''}</div>`;
  }

  private editHTML(p: BoardProject | undefined, prefill = ''): string {
    const v = p ?? { name: prefill, category: 'life' as Area, attention: '' as const, lastStopped: '', nextAction: '', waitingOn: '', claudeUrl: '', repoUrl: '', notes: '', color: '' };
    const opt = (val: string, label: string, cur: string) => `<option value="${val}" ${val === cur ? 'selected' : ''}>${label}</option>`;
    return `<div class="tm-dhead"><div><div class="tm-dkicker">${p ? 'CONFIGURE' : 'NEW QUEST'}</div><h2>${esc(p?.name ?? 'Untitled quest')}</h2></div>
        <div class="tm-dbtns"><button class="tm-ico" data-act="close-drawer" aria-label="Close">✕</button></div></div>
      <form class="tm-dbody tm-form" data-form="project">
        <label>NAME<input name="name" required value="${esc(v.name)}" ${p ? '' : 'autofocus'} /></label>
        <label>AREA<select name="category">${(Object.keys(AREAS) as Area[]).map((k) => opt(k, AREAS[k], v.category)).join('')}</select></label>
        <div><div class="tm-flabel">COLOUR</div><div class="tm-swatches">
          <button type="button" class="tm-sw none ${this.pickedColor ? '' : 'on'}" data-color="" title="Area default">✕</button>
          ${Object.entries(COLORS).map(([k, c]) => `<button type="button" class="tm-sw ${this.pickedColor === k ? 'on' : ''}" data-color="${k}" title="${k}" style="--c:${c}"></button>`).join('')}</div></div>
        <label>WHERE I STOPPED<textarea name="lastStopped" placeholder="the exact spot, so returning takes 30 seconds">${esc(v.lastStopped)}</textarea></label>
        <label>WHAT IT NEEDS FROM YOU<textarea name="nextAction" placeholder="why this plate needs you (shown on the card)" ${p ? 'autofocus' : ''}>${esc(v.nextAction)}</textarea></label>
        <label>ATTENTION<select name="attention">${opt('', 'Auto (from fields)', v.attention)}${opt('you', 'Needs you', v.attention)}${opt('waiting', 'Waiting on someone', v.attention)}${opt('fine', 'Ticking along', v.attention)}</select></label>
        <label>WAITING ON<input name="waitingOn" placeholder="person, reply, event… (optional)" value="${esc(v.waitingOn)}" /></label>
        <label>CLAUDE LINK<input name="claudeUrl" placeholder="https://claude.ai/…" value="${esc(v.claudeUrl)}" /></label>
        <label>REPO / OTHER LINK<input name="repoUrl" placeholder="https://github.com/…" value="${esc(v.repoUrl)}" /></label>
        <label>NOTES<textarea name="notes" placeholder="context">${esc(v.notes)}</textarea></label>
        ${p?.updatedAt ? `<p class="dim">last updated ${esc(fmtDate(p.updatedAt))} (${esc(agoTime(p.updatedAt))})${p.updatedBy ? ` by ${esc(p.updatedBy)}` : ''}</p>` : ''}
        <button type="submit" hidden></button>
      </form>
      <div class="tm-dfoot">
        <div>${p ? `<button class="tm-btn danger" data-act="archive" data-id="${esc(p.id)}">ARCHIVE</button><button class="tm-btn ghost danger" data-act="delete" data-id="${esc(p.id)}">DELETE</button>` : ''}</div>
        <button class="tm-btn primary" data-act="save-project" data-id="${esc(p?.id ?? '')}">SAVE ▸</button>
      </div>`;
  }

  private noteHTML(n: BoardNote | undefined, prefill = ''): string {
    const topics = [...new Set(this.state.notes.map((x) => x.topic).filter(Boolean))];
    return `<div class="tm-dhead"><div><div class="tm-dkicker">${n ? 'EDIT SCROLL' : 'NEW SCROLL'}</div><h2>${esc(n?.topic || 'Scroll')}</h2></div>
        <div class="tm-dbtns"><button class="tm-ico" data-act="close-drawer" aria-label="Close">✕</button></div></div>
      <form class="tm-dbody tm-form" data-form="note">
        <label>TOPIC<input name="topic" list="tm-topics" placeholder="e.g. Mindset, Work" value="${esc(n?.topic ?? (this.topic !== 'all' ? this.topic : ''))}" /></label>
        <datalist id="tm-topics">${topics.map((t) => `<option value="${esc(t)}">`).join('')}</datalist>
        <label>NOTE<textarea name="text" required autofocus style="min-height:140px" placeholder="something to remember or reflect on">${esc(n?.text ?? prefill)}</textarea></label>
        <label class="check"><input type="checkbox" name="remind" ${n ? (n.remind ? 'checked' : '') : 'checked'} /> include in the daily omen</label>
        <label class="check"><input type="checkbox" name="pinned" ${n?.pinned ? 'checked' : ''} /> pin to top</label>
        <button type="submit" hidden></button>
      </form>
      <div class="tm-dfoot"><div>${n ? `<button class="tm-btn ghost danger" data-act="delete-note" data-id="${esc(n.id)}">DELETE</button>` : ''}</div>
        <button class="tm-btn primary" data-act="save-note" data-id="${esc(n?.id ?? '')}">SAVE ▸</button></div>`;
  }

  // ---------------------------------------------------------------------------
  // Actions

  private async saveProject(id: string): Promise<void> {
    const f = this.$<HTMLFormElement>('form[data-form="project"]');
    if (!f) return;
    const val = (k: string) => (f.elements.namedItem(k) as HTMLInputElement).value.trim();
    const name = val('name');
    if (!name) {
      (f.elements.namedItem('name') as HTMLInputElement).focus();
      return;
    }
    for (const k of ['claudeUrl', 'repoUrl']) {
      if (val(k) && !okUrl(val(k))) {
        this.toast('links must start with https://');
        (f.elements.namedItem(k) as HTMLInputElement).focus();
        return;
      }
    }
    const data: Partial<BoardProject> & { name: string } = {
      name, category: val('category') as Area, attention: val('attention') as BoardProject['attention'], lastStopped: val('lastStopped'),
      nextAction: val('nextAction'), waitingOn: val('waitingOn'), claudeUrl: val('claudeUrl'), repoUrl: val('repoUrl'), notes: val('notes'), color: this.pickedColor,
    };
    const nid = await this.store.saveProject(data, id || undefined);
    this.closeDrawer();
    this.toast('saved');
    this.say(id ? `> the quest log of ${name} is amended.` : `> a new quest begins: ${name}.`);
    if (!id) this.openDrawer({ kind: 'inspect', id: nid });
  }

  private arm(key: string, btn: HTMLElement, label: string): boolean {
    if (this.armed.has(key)) return true;
    const orig = btn.textContent ?? '';
    btn.textContent = label;
    this.armed.set(key, window.setTimeout(() => {
      this.armed.delete(key);
      btn.textContent = orig;
    }, 3000));
    return false;
  }

  private async onClick(e: MouseEvent): Promise<void> {
    const t = e.target as HTMLElement;
    const btn = t.closest<HTMLElement>('[data-act],[data-view],[data-att],[data-area],[data-topic],[data-edit],[data-note],[data-promote],[data-rm],[data-unarch],[data-color],[data-open]');
    if (t.closest('a')) return;
    if (t.classList.contains('tm-scrim')) return this.closeDrawer();
    if (!btn) {
      const card = t.closest<HTMLElement>('.tm-card');
      if (card) this.openDrawer({ kind: 'inspect', id: card.dataset.id! });
      return;
    }
    const d = btn.dataset;
    if (d.view) return this.go(d.view as View);
    if (d.att !== undefined) {
      this.att = this.att === d.att ? '' : (d.att as AttentionKey);
      this.view = 'quests';
      return this.renderDynamic();
    }
    if (d.area) {
      this.area = d.area as Area | 'all';
      return this.renderDynamic();
    }
    if (d.topic) {
      this.topic = d.topic;
      return this.renderDynamic();
    }
    if (d.edit) return this.openDrawer({ kind: 'edit', id: d.edit });
    if (d.open) return this.openDrawer({ kind: 'inspect', id: d.open });
    if (d.note) return this.openDrawer({ kind: 'note', id: d.note });
    if (d.color !== undefined) {
      this.pickedColor = d.color;
      this.root.querySelectorAll('.tm-sw').forEach((s) => s.classList.toggle('on', (s as HTMLElement).dataset.color === d.color));
      return;
    }
    if (d.promote !== undefined) {
      const items = [...this.state.inbox];
      const [it] = items.splice(Number(d.promote), 1);
      await this.store.setInbox(items);
      this.say(`> the idea “${it.text}” takes shape as a quest.`);
      return this.openDrawer({ kind: 'edit', prefill: it.text });
    }
    if (d.rm !== undefined) {
      const items = [...this.state.inbox];
      items.splice(Number(d.rm), 1);
      await this.store.setInbox(items);
      return this.toast('removed');
    }
    if (d.unarch) {
      await this.store.unarchive(d.unarch);
      this.say('> a sealed quest returns to the board.');
      return this.toast('back on the board');
    }
    switch (d.act) {
      case 'exit': return this.onExit();
      case 'new': return this.openDrawer({ kind: 'edit' });
      case 'new-note': return this.openDrawer({ kind: 'note' });
      case 'close-drawer': return this.closeDrawer();
      case 'next-rem': this.reminderOffset++; return this.renderRail();
      case 'save-project': return this.saveProject(d.id ?? '');
      case 'save-note': return this.saveNote(d.id ?? '');
      case 'archive':
        if (!this.arm('archive', btn, 'REALLY ARCHIVE?')) return;
        await this.store.archive(d.id!);
        this.closeDrawer();
        this.say('> the quest is sealed in the vault.');
        return this.toast('archived');
      case 'delete':
        if (!this.arm('delete', btn, 'REALLY DELETE?')) return;
        await this.store.deleteProject(d.id!);
        this.closeDrawer();
        return this.toast('deleted');
      case 'delete-note':
        if (!this.arm('delete-note', btn, 'REALLY DELETE?')) return;
        await this.store.deleteNote(d.id!);
        this.closeDrawer();
        return this.toast('deleted');
    }
  }

  private async saveNote(id: string): Promise<void> {
    const f = this.$<HTMLFormElement>('form[data-form="note"]');
    if (!f) return;
    const text = (f.elements.namedItem('text') as HTMLTextAreaElement).value.trim();
    if (!text) return;
    await this.store.saveNote({
      text, topic: (f.elements.namedItem('topic') as HTMLInputElement).value.trim(),
      remind: (f.elements.namedItem('remind') as HTMLInputElement).checked, pinned: (f.elements.namedItem('pinned') as HTMLInputElement).checked,
    }, id || undefined);
    this.closeDrawer();
    this.toast('saved');
  }

  private go(v: View): void {
    this.view = v;
    this.renderDynamic();
    this.$<HTMLElement>('.tm-content')?.scrollTo({ top: 0 });
  }

  private onInput(e: Event): void {
    const t = e.target as HTMLInputElement;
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
        if (!v) return;
        await this.store.setInbox([...this.state.inbox, { text: v, added: new Date().toISOString().slice(0, 10) }]);
        this.say(`> noted: “${v}”.`);
        this.$<HTMLInputElement>('form[data-form="inbox"] input')?.focus();
        return;
      }
      case 'project': return this.saveProject((this.drawer as { id?: string })?.id ?? '');
      case 'note': return this.saveNote((this.drawer as { id?: string })?.id ?? '');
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
    this.say(`> ${line}`);
    const viewAlias: Record<string, View> = { quests: 'quests', quest: 'quests', projects: 'quests', board: 'quests', scrolls: 'scrolls', notes: 'scrolls', inbox: 'inbox', ideas: 'inbox', vault: 'vault', archive: 'vault', archived: 'vault', mana: 'usage', usage: 'usage' };
    if (v === 'help' || v === '?') return this.say('verbs: go <quests|scrolls|inbox|vault|mana> · find <text> · look <quest> · edit <quest> · new [name] · idea <text> · note <text> · seal <quest> · roll · clear · exit');
    if (v === 'go' || v === 'cd' || viewAlias[v]) {
      const target = viewAlias[(v === 'go' || v === 'cd' ? arg : v).toLowerCase()];
      if (!target) return this.say('> you cannot go that way.');
      this.go(target);
      return this.say(`> you enter the ${target === 'usage' ? 'mana well' : target}.`);
    }
    if (v === 'find' || v === 'search' || v === 'grep') {
      this.q = arg;
      this.view = 'quests';
      this.renderDynamic();
      const n = this.$<HTMLElement>('.tm-content')?.querySelectorAll('.tm-card').length ?? 0;
      return this.say(`> ${n} quest${n === 1 ? '' : 's'} answer to “${arg}”.`);
    }
    if (v === 'look' || v === 'inspect' || v === 'cat' || v === 'open') {
      const p = this.find(arg);
      if (!p) return this.say('> you see no such quest here.');
      this.openDrawer({ kind: 'inspect', id: p.id });
      return this.say(`> you unfurl the scroll of ${p.name}.`);
    }
    if (v === 'edit' || v === 'config' || v === 'configure') {
      const p = this.find(arg);
      if (!p) return this.say('> you see no such quest here.');
      return this.openDrawer({ kind: 'edit', id: p.id });
    }
    if (v === 'new' || v === 'quest') return this.openDrawer({ kind: 'edit', prefill: arg });
    if (v === 'idea' || v === 'capture') {
      if (!arg) return this.say('> an idea needs words.');
      await this.store.setInbox([...this.state.inbox, { text: arg, added: new Date().toISOString().slice(0, 10) }]);
      return this.say(`> you tuck “${arg}” into the inbox.`);
    }
    if (v === 'note' || v === 'scroll') {
      if (!arg) return this.openDrawer({ kind: 'note' });
      await this.store.saveNote({ text: arg, topic: 'General', remind: false, pinned: false });
      return this.say('> a new scroll is written.');
    }
    if (v === 'seal' || v === 'archive') {
      const p = this.find(arg);
      if (!p) return this.say('> you see no such quest here.');
      await this.store.archive(p.id);
      return this.say(`> ${p.name} is sealed in the vault.`);
    }
    if (v === 'roll') {
      const n = 1 + Math.floor(Math.random() * 20);
      return this.say(`> the d20 tumbles… ${n}${n === 20 ? '. a natural twenty!' : n === 1 ? '. the dice frown upon you.' : '.'}`);
    }
    if (v === 'clear' || v === 'cls') {
      this.log = [];
      return this.say('');
    }
    if (v === 'exit' || v === 'quit' || v === 'logout') return this.onExit();
    return this.say(`> “${verb}” is not a word the terminal knows. type help.`);
  }

  private onKey(e: KeyboardEvent): void {
    const t = e.target as HTMLElement;
    const typing = /INPUT|TEXTAREA|SELECT/.test(t.tagName);
    if (e.key === 'Escape') {
      e.stopPropagation();
      if (this.drawer) this.closeDrawer();
      else if (typing) (t as HTMLInputElement).blur();
      else this.onExit();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      this.$<HTMLInputElement>('.tm-cmd input')?.focus();
      return;
    }
    if (typing || this.drawer) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && this.drawer) {
        e.preventDefault();
        if (this.drawer.kind === 'edit') void this.saveProject(this.drawer.id ?? '');
        if (this.drawer.kind === 'note') void this.saveNote(this.drawer.id ?? '');
      }
      return;
    }
    const v = VIEWS.find((x) => x.key === e.key);
    if (v) return this.go(v.id);
    if (e.key === '/') {
      e.preventDefault();
      if (this.view !== 'quests') this.go('quests');
      this.$<HTMLInputElement>('.tm-search')?.focus();
      return;
    }
    if (e.key === 'n') return this.openDrawer(this.view === 'scrolls' ? { kind: 'note' } : { kind: 'edit' });
    const cards = [...this.root.querySelectorAll<HTMLElement>('.tm-card')];
    const i = cards.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'j' || e.key === 'ArrowDown') {
      e.preventDefault();
      cards[Math.min(cards.length - 1, i + 1)]?.focus();
    } else if (e.key === 'k' || e.key === 'ArrowUp') {
      e.preventDefault();
      cards[Math.max(0, i - 1)]?.focus();
    } else if (e.key === 'Enter' && i >= 0) {
      this.openDrawer({ kind: 'inspect', id: cards[i].dataset.id! });
    } else if (e.key === 'e' && i >= 0) {
      this.openDrawer({ kind: 'edit', id: cards[i].dataset.id! });
    }
  }

  // ---------------------------------------------------------------------------
  // Drag and drop (cards between areas, and area groups)

  private onDragStart(e: DragEvent): void {
    const t = e.target as HTMLElement;
    const card = t.closest<HTMLElement>('.tm-card');
    const g = t.closest<HTMLElement>('[data-gdrag]');
    if (card) {
      this.dragId = card.dataset.id;
      card.classList.add('dragging');
    } else if (g) {
      this.dragGroup = g.dataset.gdrag as Area;
      g.closest('.tm-group')?.classList.add('dragging');
    }
    e.dataTransfer?.setData('text/plain', this.dragId ?? this.dragGroup ?? '');
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
  }

  private onDragOver(e: DragEvent): void {
    if (this.dragId) {
      const box = (e.target as HTMLElement).closest<HTMLElement>('.tm-cards');
      if (!box) return;
      e.preventDefault();
      const dragging = this.root.querySelector<HTMLElement>('.tm-card.dragging');
      if (!dragging) return;
      const after = [...box.querySelectorAll<HTMLElement>('.tm-card:not(.dragging)')].find((c) => {
        const r = c.getBoundingClientRect();
        return e.clientY < r.top + r.height / 2 && (e.clientX < r.right || e.clientY < r.top);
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

  private async onDrop(e: DragEvent): Promise<void> {
    e.preventDefault();
  }

  private async onDragEnd(): Promise<void> {
    if (this.dragId) {
      this.dragId = undefined;
      const items: { id: string; category: Area; order: number }[] = [];
      let idx = 0;
      this.root.querySelectorAll<HTMLElement>('.tm-cards').forEach((box) => {
        box.querySelectorAll<HTMLElement>('.tm-card').forEach((c) => {
          idx++;
          items.push({ id: c.dataset.id!, category: box.dataset.group as Area, order: idx * 10 });
        });
      });
      await this.store.reorder(items);
      this.toast('order saved');
    } else if (this.dragGroup) {
      this.dragGroup = undefined;
      const groups = [...this.root.querySelectorAll<HTMLElement>('.tm-group[data-group]')].map((g) => g.dataset.group as Area);
      await this.store.setGroups(groups);
      this.toast('group order saved');
    }
  }
}
