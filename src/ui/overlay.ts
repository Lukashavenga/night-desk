import type { Project } from '../data';
import { screenStateOf } from '../data';
import { phosphorColor } from '../screens/ScreenCanvas';
import { timeAgo } from '../screens/text';
import { AMSTERDAM } from '../time/sceneTime';

const STATE_LABEL = { active: 'Active', you: 'Needs you', waiting: 'Waiting', idle: 'Idle', archived: 'Archived' } as const;

/** Only http(s) links from project data are allowed to become clickable. */
function safeUrl(url: string): string | undefined {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : undefined;
  } catch {
    return undefined;
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Details panel shown while zoomed into a monitor. */
export class ProjectOverlay {
  private readonly root: HTMLDivElement;
  private projectId?: string;

  constructor(private readonly onClose: () => void) {
    this.root = el('div', 'overlay');
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'false');
    this.root.hidden = true;
    document.body.appendChild(this.root);
  }

  get openFor(): string | undefined {
    return this.projectId;
  }

  show(p: Project): void {
    this.projectId = p.id;
    this.render(p);
    this.root.hidden = false;
    requestAnimationFrame(() => this.root.classList.add('open'));
    (this.root.querySelector('.ov-primary') as HTMLElement | null)?.focus({ preventScroll: true });
  }

  /** Refresh in place when live data changes. */
  update(p: Project): void {
    if (p.id === this.projectId) this.render(p);
  }

  hide(): void {
    this.projectId = undefined;
    this.root.classList.remove('open');
    window.setTimeout(() => {
      if (!this.projectId) this.root.hidden = true;
    }, 250);
  }

  private render(p: Project): void {
    const state = screenStateOf(p);
    const accent = phosphorColor(p);
    this.root.style.setProperty('--accent', accent);
    this.root.setAttribute('aria-label', `${p.name} details`);
    this.root.replaceChildren();

    const head = el('div', 'ov-head');
    const title = el('h2', 'ov-title', p.name);
    const chip = el('span', `ov-chip ov-${state}`, STATE_LABEL[state]);
    const close = el('button', 'ov-close', '×');
    close.setAttribute('aria-label', 'Back to the desk');
    close.addEventListener('click', () => this.onClose());
    head.append(title, chip, close);

    const lead = el('p', 'ov-lead');
    if (state === 'you') lead.textContent = p.nextAction || 'Needs your attention';
    else if (state === 'waiting') lead.textContent = `Waiting on ${p.waitingOn || 'someone'}`;
    else lead.textContent = p.nextAction ? `Next: ${p.nextAction}` : '';

    const rows = el('dl', 'ov-rows');
    const row = (k: string, v: string) => {
      if (!v) return;
      rows.append(el('dt', undefined, k), el('dd', undefined, v));
    };
    if (state === 'waiting') row('Next action', p.nextAction);
    const stopped = new Date(p.lastStopped);
    const when = Number.isNaN(stopped.getTime())
      ? ''
      : `${timeAgo(p.lastStopped)} · ${stopped.toLocaleString('en-GB', { timeZone: AMSTERDAM.tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`;
    row('Last stopped', when);
    const gh = p.github;
    if (gh) {
      row('Repository', [gh.repo, gh.branch && `on ${gh.branch}`, gh.openPrs !== undefined && `${gh.openPrs} open PR${gh.openPrs === 1 ? '' : 's'}`].filter(Boolean).join(' · '));
      if (gh.lastCommit) row('Last commit', `${gh.lastCommit.sha.slice(0, 7)} ${gh.lastCommit.message} (${timeAgo(gh.lastCommit.at)})`);
    }

    const actions = el('div', 'ov-actions');
    const link = (label: string, url: string, primary: boolean) => {
      const href = safeUrl(url);
      if (!href) return;
      const a = el('a', primary ? 'ov-btn ov-primary' : 'ov-btn', label);
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      actions.append(a);
    };
    link('Jump in', p.claudeUrl, true);
    link('Repo', p.repoUrl, false);
    actions.append(el('span', 'ov-hint', 'Esc or click outside to return'));

    this.root.append(head);
    if (lead.textContent) this.root.append(lead);
    this.root.append(rows, actions);
  }
}
