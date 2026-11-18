/**
 * Data model mirroring the Project Board artifact's `claude db` schema:
 *   projects/{id}, notes/{id}, meta/inbox, meta/layout, meta/usage, meta/weather, meta/schedule
 * The Night Desk reads and writes through a BoardStore; the mock below keeps everything in
 * memory (persisted to localStorage for local dev). A real store will wrap
 * `window.claude.use('db')` with the same shape.
 */
import type { Project, ProjectAdapter } from './types';

export type Area = 'life' | 'code' | 'community' | 'work';
export type BoardStatus = 'now' | 'active' | 'parked' | 'ongoing' | 'archived';
export type AttentionKey = 'you' | 'waiting' | 'fine';

export const AREAS: Record<Area, string> = { life: 'Life', code: 'Code', community: 'Community', work: 'Work' };
export const AREA_COLOR: Record<Area, string> = { life: '#7cee82', code: '#709bf9', community: '#73e5d8', work: '#ffd575' };
export const COLORS: Record<string, string> = {
  orange: '#ee8150', red: '#ff5a5a', pink: '#ff6ab0', purple: '#b07bff', blue: '#6aa8ff', teal: '#3ff0d8', green: '#46f58a', yellow: '#ffd23f', slate: '#9aa8b8',
};
export const STALE_DAYS = 14;

export interface GithubIssue { number: number; title: string; url: string; labels?: string[] }
export interface GithubCommit { sha: string; message: string; date: string; url: string }

export interface BoardProject {
  id: string;
  name: string;
  status: BoardStatus;
  category: Area;
  /** '' = automatic (derived from waitingOn / nextAction) */
  attention: AttentionKey | '';
  lastStopped: string; // "Where I stopped" (free text)
  nextAction: string; // "What it needs from you"
  waitingOn: string;
  notes: string;
  claudeUrl: string;
  repoUrl: string;
  color: string; // key of COLORS or ''
  order?: number;
  updatedAt?: string;
  updatedBy?: string;
  archivedAt?: string;
  archiveReason?: string;
  github?: { openIssues?: GithubIssue[]; commits?: GithubCommit[]; openPRs?: number; fetchedAt?: string };
}

export interface BoardNote { id: string; text: string; topic: string; remind: boolean; pinned: boolean; createdAt?: string; updatedAt?: string }
export interface InboxItem { text: string; added: string }
export interface Usage { plan?: string; session: { pct: number; resets: string }; week: { pct: number; resets: string }; byProduct: { name: string; pct: number }[]; forecast?: string; capturedAt: string }
export interface ScheduleEvent { title: string; start: string; end?: string; location?: string }
export interface Schedule { events: ScheduleEvent[]; capturedAt: string; source?: string }

export interface BoardState {
  projects: BoardProject[];
  notes: BoardNote[];
  inbox: InboxItem[];
  groups: Area[];
  usage?: Usage;
  schedule?: Schedule;
  /** True when this is local sample data rather than the live board. */
  sample: boolean;
}

export interface BoardStore {
  get(): BoardState;
  subscribe(cb: (s: BoardState) => void): () => void;
  saveProject(p: Partial<BoardProject> & { name: string }, id?: string): Promise<string>;
  deleteProject(id: string): Promise<void>;
  archive(id: string, reason?: string): Promise<void>;
  unarchive(id: string): Promise<void>;
  /** Persist a new card order (and areas) after a drag. */
  reorder(items: { id: string; category: Area; order: number }[]): Promise<void>;
  setGroups(groups: Area[]): Promise<void>;
  saveNote(n: Omit<BoardNote, 'id'>, id?: string): Promise<void>;
  deleteNote(id: string): Promise<void>;
  setInbox(items: InboxItem[]): Promise<void>;
}

export function attentionOf(p: BoardProject): AttentionKey {
  if (p.attention === 'you' || p.attention === 'waiting' || p.attention === 'fine') return p.attention;
  if (p.waitingOn) return 'waiting';
  return p.nextAction ? 'you' : 'fine';
}

export function slugify(s: string): string {
  return (s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'p') + '-' + Math.random().toString(36).slice(2, 6);
}

export const okUrl = (u: string | undefined) => /^https:\/\/\S+$/i.test(u ?? '');

// ---------------------------------------------------------------------------
// Mock store

const iso = (minsAgo: number) => new Date(Date.now() - minsAgo * 60_000).toISOString();

export function sampleState(many: boolean): BoardState {
  const P = (p: Partial<BoardProject> & { id: string; name: string; category: Area }): BoardProject => ({
    status: 'now', attention: '', lastStopped: '', nextAction: '', waitingOn: '', notes: '', claudeUrl: 'https://claude.ai/code',
    repoUrl: `https://github.com/example/${p.id}`, color: '', updatedBy: 'you', ...p,
  });
  const commits = (msgs: [string, number][]): GithubCommit[] => msgs.map(([m, ago], i) => ({ sha: Math.random().toString(16).slice(2, 9) + i, message: m, date: iso(ago), url: 'https://github.com/' }));
  const issues = (titles: string[]): GithubIssue[] => titles.map((t, i) => ({ number: 40 + i * 3, title: t, url: 'https://github.com/', labels: i % 2 ? ['bug'] : ['feature'] }));
  const projects: BoardProject[] = [
    P({ id: 'starfall-tactics', name: 'Starfall Tactics', category: 'code', color: 'teal', order: 10, updatedAt: iso(18), attention: 'fine',
      lastStopped: 'Fjord level loads; streaming chunks pop in at the far shore.', nextAction: 'Hook up the fjord level streaming',
      github: { openIssues: issues(['Chunk pop-in at far shore', 'Longship buoyancy jitters', 'Add save slots']), commits: commits([['longship buoyancy tweaks', 20], ['fjord terrain LODs', 300]]), openPRs: 2, fetchedAt: iso(30) } }),
    P({ id: 'tidepool', name: 'Tidepool', category: 'code', color: 'green', order: 20, updatedAt: iso(9), attention: 'fine',
      lastStopped: 'v0.8.4 built, tests green, staging deploy queued.', nextAction: 'Deploy v0.8.4 to staging',
      github: { openIssues: issues(['CSV import drops currency']), commits: commits([['build v0.8.4, tests passed', 11]]), openPRs: 1, fetchedAt: iso(30) } }),
    P({ id: 'guild-hall', name: 'Guild Hall', category: 'community', color: 'red', order: 30, updatedAt: iso(95), attention: 'you',
      lastStopped: 'Roster draft in the sheet; two tanks unconfirmed.', nextAction: 'Awaiting orders: confirm the raid roster for Friday',
      github: { openIssues: issues(['Roster import from sheet', 'Discord ping times wrong']), commits: commits([['draft roster import', 100]]), openPRs: 3, fetchedAt: iso(30) } }),
    P({ id: 'lantern-press', name: 'Lantern Press', category: 'work', color: 'yellow', order: 40, updatedAt: iso(60 * 26),
      lastStopped: 'Pricing table refactor pushed for review.', nextAction: 'Merge pricing changes after review', waitingOn: 'Juno',
      github: { openIssues: [], commits: commits([['price table refactor', 60 * 27]]), openPRs: 1, fetchedAt: iso(30) } }),
    P({ id: 'atlas-of-ember', name: 'Atlas of Ember', category: 'life', color: 'orange', order: 50, updatedAt: iso(60 * 24 * 16), attention: 'fine',
      lastStopped: 'Chapter 2 maps done; chapter 3 outline half written.', nextAction: 'Write the chapter 3 encounter tables', status: 'parked', repoUrl: '' }),
    P({ id: 'greenhouse-os', name: 'Greenhouse OS', category: 'life', color: 'blue', order: 60, updatedAt: iso(60 * 24 * 3), attention: 'fine',
      lastStopped: 'Zigbee devices renamed; hallway sensor paired.', nextAction: 'Add the hallway motion automation', status: 'parked' }),
    P({ id: 'midnight-radio', name: 'Midnight Radio', category: 'community', color: 'purple', order: 70, updatedAt: iso(40), attention: 'fine',
      lastStopped: 'Night-sky overlay scene built in OBS.', nextAction: 'Set up the new overlay scenes',
      github: { openIssues: issues(['Alert sound too loud']), commits: commits([['night sky overlay', 42]]), openPRs: 0, fetchedAt: iso(30) } }),
    P({ id: 'old-site', name: 'Old Portfolio Site', category: 'code', status: 'archived', archivedAt: '2026-09-02', archiveReason: 'Replaced by the new site', lastStopped: 'Frozen at v3.', updatedAt: iso(60 * 24 * 80) }),
    P({ id: 'chess-bot', name: 'Chess Bot', category: 'code', status: 'archived', archivedAt: '2026-06-14', archiveReason: 'Learned what I wanted', lastStopped: 'Plays a decent 1400.', updatedAt: iso(60 * 24 * 150) }),
  ];
  if (many) {
    projects.push(
      P({ id: 'pixel-garden', name: 'Pixel Garden', category: 'code', color: 'green', order: 80, updatedAt: iso(300), nextAction: 'Seed the tileset' }),
      P({ id: 'stargazer', name: 'Stargazer', category: 'life', order: 90, updatedAt: iso(60 * 24 * 20), status: 'parked', attention: 'fine' }),
      P({ id: 'morse', name: 'Morse', category: 'code', color: 'blue', order: 100, updatedAt: iso(60 * 5), attention: 'fine' }),
    );
  }
  const notes: BoardNote[] = [
    { id: 'n1', text: 'Ship small. A finished thing beats a perfect plan.', topic: 'Mindset', remind: true, pinned: true },
    { id: 'n2', text: 'Walk before the first coffee.', topic: 'Health', remind: true, pinned: false },
    { id: 'n3', text: 'Ask Juno about the pricing review on Thursday.', topic: 'Work', remind: true, pinned: false },
    { id: 'n4', text: 'Raid comp: two tanks, four healers minimum.', topic: 'Guild Hall', remind: false, pinned: false },
    { id: 'n5', text: 'When stuck for 20 minutes, write down the question.', topic: 'Mindset', remind: true, pinned: false },
  ];
  const day = (d: number, h: number, m = 0) => {
    const t = new Date();
    t.setDate(t.getDate() + d);
    t.setHours(h, m, 0, 0);
    return t.toISOString();
  };
  return {
    projects,
    notes,
    inbox: [
      { text: 'A tiny CLI that tells me which project I touched last', added: '2026-11-12' },
      { text: 'Overlay: chat-driven weather in the stream scene', added: '2026-11-15' },
      { text: 'Print the Lofoten poster for real', added: '2026-11-16' },
    ],
    groups: ['code', 'community', 'work', 'life'],
    usage: {
      plan: 'Max', capturedAt: iso(25), forecast: '',
      session: { pct: 42, resets: 'in 2h 10m' }, week: { pct: 61, resets: 'Mon 09:00' },
      byProduct: [{ name: 'Claude Code', pct: 48 }, { name: 'Chat', pct: 9 }, { name: 'Cowork', pct: 4 }],
    },
    schedule: {
      capturedAt: iso(15), source: 'sample',
      events: [
        { title: 'Stand-up with Juno', start: day(0, 9, 30), location: 'Video call' },
        { title: 'Coffee & sketching', start: day(0, 15, 0), location: 'The Copper Kettle' },
        { title: 'Climbing', start: day(1, 19, 0), location: 'Dock 9' },
        { title: 'Stream: night sky overlays', start: day(2, 20, 30), location: 'Studio' },
        { title: 'Raid night', start: day(3, 20, 0), location: 'Discord' },
        { title: 'Board games', start: day(5, 18, 30), location: 'The Rookery' },
      ],
    },
    sample: true,
  };
}

const LS_KEY = 'night-desk-board-v1';

/** In-memory board with localStorage persistence (local dev only). */
export class MockBoardStore implements BoardStore {
  private state: BoardState;
  private listeners = new Set<(s: BoardState) => void>();

  constructor(opts: { many?: boolean; fresh?: boolean } = {}) {
    let saved: BoardState | undefined;
    if (!opts.fresh && !opts.many) {
      try {
        const raw = localStorage.getItem(LS_KEY);
        if (raw) saved = JSON.parse(raw) as BoardState;
      } catch { /* storage unavailable */ }
    }
    const base = sampleState(!!opts.many);
    // Keep live-ish meta (usage/schedule) fresh even when projects were persisted.
    this.state = saved ? { ...base, ...saved, usage: base.usage, schedule: base.schedule, sample: true } : base;
  }

  get(): BoardState {
    return this.state;
  }

  subscribe(cb: (s: BoardState) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private commit(next: Partial<BoardState>): void {
    this.state = { ...this.state, ...next };
    try {
      const { usage: _u, schedule: _s, ...persist } = this.state;
      void _u; void _s;
      localStorage.setItem(LS_KEY, JSON.stringify(persist));
    } catch { /* ignore */ }
    this.listeners.forEach((cb) => cb(this.state));
  }

  async saveProject(p: Partial<BoardProject> & { name: string }, id?: string): Promise<string> {
    const now = new Date().toISOString();
    if (id) {
      this.commit({ projects: this.state.projects.map((x) => (x.id === id ? { ...x, ...p, updatedAt: now, updatedBy: 'you' } : x)) });
      return id;
    }
    const nid = slugify(p.name);
    const maxOrder = Math.max(0, ...this.state.projects.map((x) => x.order ?? 0));
    const np: BoardProject = {
      id: nid, status: 'now', category: 'life', attention: '', lastStopped: '', nextAction: '', waitingOn: '', notes: '', claudeUrl: '', repoUrl: '', color: '',
      ...p, order: maxOrder + 10, updatedAt: now, updatedBy: 'you',
    };
    this.commit({ projects: [...this.state.projects, np] });
    return nid;
  }

  async deleteProject(id: string): Promise<void> {
    this.commit({ projects: this.state.projects.filter((p) => p.id !== id) });
  }

  async archive(id: string, reason = ''): Promise<void> {
    const today = new Date().toISOString().slice(0, 10);
    this.commit({ projects: this.state.projects.map((p) => (p.id === id ? { ...p, status: 'archived', archivedAt: today, archiveReason: reason, updatedAt: new Date().toISOString() } : p)) });
  }

  async unarchive(id: string): Promise<void> {
    this.commit({ projects: this.state.projects.map((p) => (p.id === id ? { ...p, status: 'now', archivedAt: undefined, archiveReason: undefined, updatedAt: new Date().toISOString() } : p)) });
  }

  async reorder(items: { id: string; category: Area; order: number }[]): Promise<void> {
    const m = new Map(items.map((i) => [i.id, i]));
    this.commit({ projects: this.state.projects.map((p) => (m.has(p.id) ? { ...p, category: m.get(p.id)!.category, order: m.get(p.id)!.order } : p)) });
  }

  async setGroups(groups: Area[]): Promise<void> {
    this.commit({ groups });
  }

  async saveNote(n: Omit<BoardNote, 'id'>, id?: string): Promise<void> {
    const now = new Date().toISOString();
    if (id) this.commit({ notes: this.state.notes.map((x) => (x.id === id ? { ...x, ...n, updatedAt: now } : x)) });
    else this.commit({ notes: [...this.state.notes, { ...n, id: slugify(n.text.slice(0, 24)), createdAt: now, updatedAt: now }] });
  }

  async deleteNote(id: string): Promise<void> {
    this.commit({ notes: this.state.notes.filter((n) => n.id !== id) });
  }

  async setInbox(items: InboxItem[]): Promise<void> {
    this.commit({ inbox: items });
  }
}

// ---------------------------------------------------------------------------
// Board → 3D monitors

/** Maps board projects onto the Night Desk's Project shape (one CRT per live project). */
export function toDeskProject(p: BoardProject): Project {
  const att = attentionOf(p);
  const status = p.status === 'archived' ? 'archived' : p.status === 'parked' && att === 'fine' ? 'idle' : 'active';
  const commit = p.github?.commits?.[0];
  return {
    id: p.id,
    name: p.name,
    status,
    attention: att,
    nextAction: p.nextAction,
    waitingOn: p.waitingOn,
    lastStopped: p.updatedAt ?? new Date().toISOString(),
    claudeUrl: p.claudeUrl,
    repoUrl: p.repoUrl,
    color: COLORS[p.color] ?? AREA_COLOR[p.category],
    github: p.repoUrl ? {
      repo: /github\.com\/([^/]+\/[^/#?]+)/.exec(p.repoUrl)?.[1] ?? p.repoUrl,
      openPrs: p.github?.openPRs,
      lastCommit: commit ? { sha: commit.sha, message: commit.message.split('\n')[0], at: commit.date } : undefined,
    } : undefined,
  };
}

/** ProjectAdapter view of a BoardStore. */
export function boardProjectAdapter(store: BoardStore): ProjectAdapter {
  // The wall follows the board's card order (first card = big centre tube).
  const list = (s: BoardState) => [...s.projects].sort((a, b) => (a.order ?? 1e6) - (b.order ?? 1e6)).map(toDeskProject);
  return {
    getProjects: async () => list(store.get()),
    subscribe: (cb) => store.subscribe((s) => cb(list(s))),
  };
}
