import type { Project, ProjectAdapter } from './types';

const ago = (mins: number) => new Date(Date.now() - mins * 60_000).toISOString();

/**
 * Placeholder data using the project names from the reference render. Board order maps to
 * slots: top row centre, left, right; then bottom row left to right. Covers every screen state.
 */
export function mockProjects(): Project[] {
  const p = (id: string, name: string, rest: Partial<Project> & Pick<Project, 'color'>): Project => ({
    id, name, status: 'active', attention: 'fine', nextAction: '', waitingOn: '', lastStopped: ago(30),
    claudeUrl: 'https://claude.ai/code', repoUrl: `https://github.com/example/${id}`, ...rest,
  });
  return [
    p('starfall-tactics', 'Starfall Tactics', {
      color: '#3ff0d8', nextAction: 'Hook up the fjord level streaming', lastStopped: ago(18),
      github: { repo: 'example/starfall-tactics', branch: 'fjord-level', openPrs: 2, lastCommit: { sha: '8c1e7a0', message: 'longship buoyancy tweaks', at: ago(20) } },
    }),
    p('tidepool', 'Tidepool', {
      color: '#43ff6e', nextAction: 'Deploy v0.8.4 to staging', lastStopped: ago(9),
      github: { repo: 'example/tidepool', branch: 'main', openPrs: 1, lastCommit: { sha: '3f9c2a1', message: 'build v0.8.4, tests passed', at: ago(11) } },
    }),
    p('guild-hall', 'Guild Hall', {
      attention: 'you', color: '#ff5a4a', nextAction: 'Awaiting orders: confirm the raid roster for Friday', lastStopped: ago(95),
      github: { repo: 'example/guild-hall', branch: 'roster', openPrs: 3, lastCommit: { sha: 'a71e0bd', message: 'draft roster import', at: ago(100) } },
    }),
    p('lantern-press', 'Lantern Press', {
      attention: 'waiting', color: '#ffb000', waitingOn: 'Juno', nextAction: 'Merge pricing changes after review', lastStopped: ago(60 * 26),
      github: { repo: 'example/lantern-press', branch: 'pricing', openPrs: 1, lastCommit: { sha: 'c0ffee1', message: 'price table refactor', at: ago(60 * 27) } },
    }),
    p('atlas-of-ember', 'Atlas of Ember', {
      status: 'idle', color: '#f2d9a0', nextAction: 'Write the chapter 3 encounter tables', lastStopped: ago(60 * 24 * 9),
      github: { repo: 'example/atlas-of-ember', branch: 'main', openPrs: 0, lastCommit: { sha: '9b1d4e7', message: 'chapter 2 maps', at: ago(60 * 24 * 9) } },
    }),
    p('greenhouse-os', 'Greenhouse OS', {
      status: 'idle', color: '#4fb6ff', nextAction: 'Add the hallway motion automation', lastStopped: ago(60 * 24 * 3),
      github: { repo: 'example/greenhouse-os', branch: 'main', openPrs: 0, lastCommit: { sha: '1d8f0aa', message: 'zigbee device names', at: ago(60 * 24 * 3) } },
    }),
    p('midnight-radio', 'Midnight Radio', {
      color: '#b77bff', nextAction: 'Set up the new overlay scenes', lastStopped: ago(40),
      github: { repo: 'example/midnight-radio', branch: 'overlays', openPrs: 0, lastCommit: { sha: '77ab3e2', message: 'night sky overlay', at: ago(42) } },
    }),
  ];
}

/** Extra projects for testing the overflow shelf and archived shelf (?mock=many). */
function overflowProjects(): Project[] {
  const base = (id: string, name: string, color: string, status: Project['status']): Project => ({
    id, name, status, attention: 'fine', nextAction: '', waitingOn: '', lastStopped: ago(60 * 24 * 30),
    claudeUrl: 'https://claude.ai/code', repoUrl: `https://github.com/example/${id}`, color,
  });
  return [
    base('pixel-garden', 'Pixel Garden', '#7dffb0', 'active'),
    base('stargazer', 'Stargazer', '#ffe07a', 'idle'),
    base('morse', 'Morse', '#9ad0ff', 'active'),
    base('old-site', 'Old Site', '#888888', 'archived'),
    base('chess-bot', 'Chess Bot', '#888888', 'archived'),
  ];
}

const COMMIT_MESSAGES = [
  'refactor render loop', 'add tests for edge cases', 'fix off-by-one in pager',
  'update deps', 'tweak copy', 'handle empty state', 'cache layout measurements',
];

export class MockAdapter implements ProjectAdapter {
  private projects: Project[];
  private listeners = new Set<(p: Project[]) => void>();
  private timer: number | undefined;

  constructor(opts: { many?: boolean; live?: boolean } = {}) {
    this.projects = opts.many ? [...mockProjects(), ...overflowProjects()] : mockProjects();
    // Simulate an occasional commit landing on an active project.
    if (opts.live !== false) {
      this.timer = window.setInterval(() => this.simulateCommit(), 30_000);
    }
  }

  async getProjects(): Promise<Project[]> {
    return structuredClone(this.projects);
  }

  subscribe(cb: (projects: Project[]) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** Dev helper: window.__mock.set('quill', { attention: 'you', nextAction: '...' }) */
  set(id: string, patch: Partial<Project>): void {
    this.projects = this.projects.map((p) => (p.id === id ? { ...p, ...patch } : p));
    this.emit();
  }

  dispose(): void {
    window.clearInterval(this.timer);
    this.listeners.clear();
  }

  private simulateCommit(): void {
    const active = this.projects.filter((p) => p.status === 'active' && p.attention === 'fine' && p.github);
    const p = active[Math.floor(Math.random() * active.length)];
    if (!p?.github) return;
    const message = COMMIT_MESSAGES[Math.floor(Math.random() * COMMIT_MESSAGES.length)];
    const sha = Math.random().toString(16).slice(2, 9);
    this.set(p.id, { github: { ...p.github, lastCommit: { sha, message, at: new Date().toISOString() } } });
  }

  private emit(): void {
    const snapshot = structuredClone(this.projects);
    this.listeners.forEach((cb) => cb(snapshot));
  }
}
