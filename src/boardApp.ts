import '@fontsource/vt323/400.css';
import { createBoard } from './data';
import { WeatherService } from './data/weather';
import { Terminal } from './ui/terminal/terminal';

/**
 * board.html: the Project Board on its own, no 3D scene. Mounts the NIGHT//DESK terminal UI
 * full-screen as a phone-friendly task board. Same data as the desk: the live board through the
 * dev server's /api/board bridge when it's there, the local mock otherwise.
 */
const POLL_MS = 20_000;
const VIEWS = ['quests', 'scrolls', 'inbox', 'vault', 'usage'] as const;

async function start(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const { store, live } = await createBoard(params);
  document.getElementById('boot')?.remove();
  document.documentElement.classList.add('nd-board');

  // The board page has no desk to go back to: exit is a no-op (its buttons are hidden in app mode).
  const term = new Terminal(store, () => {}, { app: true });
  const weather = new WeatherService(params);
  weather.onChange((w) => term.setWeather(w));
  // ?view=scrolls|inbox|vault|usage opens a view directly (a home-screen shortcut, say).
  const view = params.get('view');
  term.open(VIEWS.find((v) => v === view));

  if (live) keepFresh(store as unknown as { refresh?: () => Promise<void> });
}

/**
 * The bridge store already refreshes on the `board:update` HMR event. A phone on the LAN can lose
 * that websocket (sleep, Wi-Fi hops), so also poll the mirror while the page is visible, and check
 * right away when it comes back to the foreground. Only refresh when the mirror actually changed,
 * so an idle board never re-renders under your thumb.
 */
function keepFresh(store: { refresh?: () => Promise<void> }): void {
  let last = '';
  let busy = false;
  const check = async () => {
    if (busy || document.hidden) return;
    busy = true;
    try {
      const r = await fetch('./api/board', { cache: 'no-store' });
      if (!r.ok) return;
      const text = await r.text();
      if (last && text !== last) await store.refresh?.();
      last = text;
    } catch { /* offline: keep what we have */ } finally {
      busy = false;
    }
  };
  void check();
  window.setInterval(() => void check(), POLL_MS);
  document.addEventListener('visibilitychange', () => void check());
  import.meta.hot?.on('board:update', () => {
    // The store refreshes itself; just remember the new mirror so the poll doesn't refresh twice.
    void fetch('./api/board', { cache: 'no-store' }).then((r) => r.text()).then((t) => (last = t)).catch(() => {});
  });
}

void start();
