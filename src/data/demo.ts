import type { Area, BoardNote, BoardProject, BoardState, GithubCommit, GithubIssue } from './board';

/**
 * The demo board. Every project, person, place, note and event in here is made up: it is what the
 * public site, the screenshots and the tests show. A real board never ships (README, "Your own data").
 */
const iso = (minsAgo: number) => new Date(Date.now() - minsAgo * 60_000).toISOString();

export function sampleState(many: boolean): BoardState {
  const P = (p: Partial<BoardProject> & { id: string; name: string; category: Area }): BoardProject => ({
    status: 'now', attention: '', lastStopped: '', nextAction: '', waitingOn: '', notes: '', claudeUrl: '',
    repoUrl: `https://github.com/example/${p.id}`, color: '', updatedBy: 'you', ...p,
  });
  const commits = (msgs: [string, number][]): GithubCommit[] => msgs.map(([m, ago], i) => ({
    sha: (0xa1c0de + i * 0x1337 + m.length * 0x2f1).toString(16) + i, message: m, date: iso(ago), url: 'https://github.com/example',
  }));
  const issues = (titles: string[]): GithubIssue[] => titles.map((t, i) => ({ number: 40 + i * 3, title: t, url: 'https://github.com/example', labels: i % 2 ? ['bug'] : ['feature'] }));
  const projects: BoardProject[] = [
    P({ id: 'starfall-tactics', name: 'Starfall Tactics', category: 'code', color: 'teal', order: 10, updatedAt: iso(18), attention: 'fine',
      lastStopped: 'Fjord map loads; far tiles pop in when the camera swings.', nextAction: 'Hook up the fjord level streaming',
      notes: 'Turn-based, hex grid, one longship per player. Keep every battle under ten minutes.',
      github: { openIssues: issues(['Far tiles pop in', 'Longship buoyancy jitters', 'Add save slots']), commits: commits([['longship buoyancy tweaks', 20], ['fjord terrain LODs', 300]]), openPRs: 2, fetchedAt: iso(30) } }),
    P({ id: 'tidepool', name: 'Tidepool', category: 'code', color: 'green', order: 20, updatedAt: iso(9), attention: 'fine',
      lastStopped: 'v0.8.4 built, tests green, staging deploy queued.', nextAction: 'Deploy v0.8.4 to staging',
      notes: 'A calm little budgeting app. No red numbers.',
      github: { openIssues: issues(['CSV import drops currency']), commits: commits([['build v0.8.4, tests passed', 11]]), openPRs: 1, fetchedAt: iso(30) } }),
    P({ id: 'guild-hall', name: 'Guild Hall', category: 'community', color: 'red', order: 30, updatedAt: iso(95), attention: 'you',
      lastStopped: 'Roster draft in the sheet; two tanks unconfirmed.', nextAction: 'Confirm the roster for Friday night',
      github: { openIssues: issues(['Roster import from sheet', 'Ping times wrong across zones']), commits: commits([['draft roster import', 100]]), openPRs: 3, fetchedAt: iso(30) } }),
    P({ id: 'lantern-press', name: 'Lantern Press', category: 'work', color: 'yellow', order: 40, updatedAt: iso(60 * 26),
      lastStopped: 'Price table refactor pushed for review.', nextAction: 'Merge the pricing changes after review', waitingOn: 'Juno',
      github: { openIssues: [], commits: commits([['price table refactor', 60 * 27]]), openPRs: 1, fetchedAt: iso(30) } }),
    P({ id: 'atlas-of-ember', name: 'Atlas of Ember', category: 'life', color: 'orange', order: 50, updatedAt: iso(60 * 24 * 16), attention: 'fine',
      lastStopped: 'Chapter 2 maps done; chapter 3 outline half written.', nextAction: 'Write the chapter 3 encounter tables', status: 'parked', repoUrl: '' }),
    P({ id: 'greenhouse-os', name: 'Greenhouse OS', category: 'life', color: 'blue', order: 60, updatedAt: iso(60 * 24 * 3), attention: 'fine',
      lastStopped: 'Sensors renamed; the seedling shelf reports in.', nextAction: 'Add the misting automation', status: 'parked' }),
    P({ id: 'midnight-radio', name: 'Midnight Radio', category: 'community', color: 'purple', order: 70, updatedAt: iso(40), attention: 'fine',
      lastStopped: 'Night-sky overlay scene built.', nextAction: 'Set up the new overlay scenes',
      github: { openIssues: issues(['Alert sound too loud']), commits: commits([['night sky overlay', 42]]), openPRs: 0, fetchedAt: iso(30) } }),
    P({ id: 'paper-comet', name: 'Paper Comet', category: 'code', status: 'archived', archivedAt: '2026-09-02', archiveReason: 'Replaced by the new site', lastStopped: 'Frozen at v3.', updatedAt: iso(60 * 24 * 80) }),
    P({ id: 'clockwork-chess', name: 'Clockwork Chess', category: 'code', status: 'archived', archivedAt: '2026-06-14', archiveReason: 'Learned what I wanted', lastStopped: 'Plays a decent 1400.', updatedAt: iso(60 * 24 * 150) }),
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
    { id: 'n4', text: 'Party comp: two tanks, four healers minimum.', topic: 'Guild Hall', remind: false, pinned: false },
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
      { text: 'Overlay: chat-driven weather in the radio scene', added: '2026-11-15' },
      { text: 'Print the lighthouse poster for real', added: '2026-11-16' },
    ],
    groups: ['code', 'community', 'work', 'life'],
    usage: {
      plan: 'Demo', capturedAt: iso(25), forecast: '',
      session: { pct: 42, resets: 'in 2h 10m' }, week: { pct: 61, resets: 'Mon 09:00' },
      byProduct: [{ name: 'Spells', pct: 48 }, { name: 'Rituals', pct: 9 }, { name: 'Cantrips', pct: 4 }],
    },
    schedule: {
      capturedAt: iso(15), source: 'sample',
      events: [
        { title: 'Stand-up with Juno', start: day(0, 9, 30), location: 'Video call' },
        { title: 'Coffee & sketching', start: day(0, 15, 0), location: 'The Copper Kettle' },
        { title: 'Climbing', start: day(1, 19, 0), location: 'Dock 9' },
        { title: 'Broadcast: night skies', start: day(2, 20, 30), location: 'Studio' },
        { title: 'Guild night', start: day(3, 20, 0), location: 'The Hall' },
        { title: 'Board games', start: day(5, 18, 30), location: 'The Rookery' },
      ],
    },
    sample: true,
  };
}
