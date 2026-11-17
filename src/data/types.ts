/** Who the ball is with. */
export type Attention = 'you' | 'waiting' | 'fine';

/** Known statuses; unknown strings from the real board are treated as 'active'. */
export type ProjectStatus = 'active' | 'idle' | 'archived' | (string & {});

export interface GithubInfo {
  /** owner/name */
  repo: string;
  branch?: string;
  openPrs?: number;
  lastCommit?: { sha: string; message: string; at: string };
}

export interface Project {
  id: string;
  name: string;
  status: ProjectStatus;
  attention: Attention;
  nextAction: string;
  waitingOn: string;
  /** ISO timestamp of the last time work stopped. */
  lastStopped: string;
  claudeUrl: string;
  repoUrl: string;
  /** Phosphor colour for the active screen, CSS hex. */
  color: string;
  github?: GithubInfo;
}

/** Swappable data source: mock for local dev, Project Board db in production. */
export interface ProjectAdapter {
  getProjects(): Promise<Project[]>;
  /** Called with the full list on every change. Returns an unsubscribe function. */
  subscribe(cb: (projects: Project[]) => void): () => void;
}

export type ScreenState = 'active' | 'you' | 'waiting' | 'idle' | 'archived';

export function screenStateOf(p: Project): ScreenState {
  if (p.status === 'archived') return 'archived';
  if (p.attention === 'you') return 'you';
  if (p.attention === 'waiting') return 'waiting';
  if (p.status === 'idle') return 'idle';
  return 'active';
}
