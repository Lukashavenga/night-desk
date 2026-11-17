import type { Project } from '../data';

export function timeAgo(iso: string, now = Date.now()): string {
  const mins = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const h = Math.floor(mins / 60);
  if (h < 24) return mins % 60 && h < 6 ? `${h}h ${mins % 60}m ago` : `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

function clock(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Terminal-style lines derived from the project's own fields (no invented activity). */
export function activityLines(p: Project): string[] {
  const lines: string[] = [];
  const gh = p.github;
  if (gh?.lastCommit) {
    lines.push(`[${clock(gh.lastCommit.at)}] commit ${gh.lastCommit.sha.slice(0, 7)}`);
    lines.push(`        ${gh.lastCommit.message}`);
  }
  if (gh?.branch) lines.push(`[--:--] on branch ${gh.branch}`);
  if (gh?.openPrs !== undefined) lines.push(`[--:--] ${gh.openPrs} open PR${gh.openPrs === 1 ? '' : 's'}`);
  lines.push(`[${clock(p.lastStopped)}] session stopped`);
  if (p.nextAction) lines.push(`[next ] ${p.nextAction}`);
  if (gh?.repo) lines.push(`[repo ] ${gh.repo}`);
  return lines;
}

/** Greedy word wrap for canvas text. */
export function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines = 6): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width <= maxWidth || !line) {
      line = test;
    } else {
      out.push(line);
      line = w;
    }
  }
  if (line) out.push(line);
  if (out.length > maxLines) {
    out.length = maxLines;
    out[maxLines - 1] = out[maxLines - 1].replace(/\s*\S*$/, '') + '…';
  }
  return out;
}
