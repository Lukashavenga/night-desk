/**
 * Data model mirroring the Project Board artifact's `claude db` schema:
 *   projects/{id}, notes/{id}, meta/inbox, meta/layout, meta/usage, meta/weather, meta/schedule
 * The Night Desk reads and writes through a BoardStore; the mock below keeps everything in
 * memory (persisted to localStorage for local dev). A real store will wrap
 * `window.claude.use('db')` with the same shape.
 */
import { sampleState } from './demo';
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
  /** Only the demo store can be reset. */
  reset?(): Promise<void>;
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

export { sampleState };

/** v2: the demo board became fictional; boards saved from the old sample are left behind. */
const LS_KEY = 'night-desk-board-v2';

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

  /** Throw away this browser's edits and start again from the demo board. */
  async reset(): Promise<void> {
    this.commit(sampleState(false));
    try {
      localStorage.removeItem(LS_KEY);
    } catch { /* storage unavailable */ }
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
