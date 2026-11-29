import '@fontsource/vt323/400.css';

/**
 * The front door. Shows the title screen and loads the 3D room only once it is asked for, so the choice
 * between the room and the OS on its own (board.html) costs nothing. Goes straight in on the dev server,
 * for any deep link or scene parameter (`?time=…`, `#codex`, `?enter`), or if that was remembered.
 */
const START_KEY = 'nd.start';
const params = new URLSearchParams(location.search);
const splash = document.getElementById('splash')!;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function remembered(): string | null {
  try {
    return localStorage.getItem(START_KEY);
  } catch {
    return null;
  }
}

function remember(v: 'room' | 'os'): void {
  if (!$<HTMLInputElement>('remember').checked) return;
  try {
    localStorage.setItem(START_KEY, v);
  } catch { /* storage unavailable */ }
}

let top = 0;
/** Moves the bar (never backwards) and names the stage. */
function progress(stage: string, done: number): void {
  top = Math.max(top, done);
  $('stage').textContent = stage;
  $('bar').style.transform = `scaleX(${Math.max(0.02, top)})`;
}

function fail(message: string): void {
  splash.hidden = false;
  splash.classList.remove('out');
  splash.classList.add('loading');
  $('stage').textContent = 'THE ROOM WOULD NOT LOAD';
  $('note').textContent = `${message} The OS works without it.`;
}

async function enter(): Promise<void> {
  splash.classList.add('loading');
  progress('FETCHING THE ROOM', 0.04);
  try {
    const room = await import('./main');
    await room.start(progress);
    progress('LIGHTS ON', 1);
    splash.classList.add('out');
    window.setTimeout(() => (splash.hidden = true), 750);
  } catch (err) {
    console.error(err);
    fail(/webgl/i.test(String(err)) ? 'This browser has no WebGL to draw it with.' : 'Something went wrong building it.');
  }
}

// `?title` always shows the title screen, whatever was remembered.
const direct = import.meta.env.DEV || location.hash.length > 1 || [...params.keys()].length > 0;
if (params.has('title')) {
  splash.hidden = false;
} else if (direct) {
  // Screenshots and tests want the bare canvas; visitors want to see that something is happening.
  splash.hidden = import.meta.env.DEV;
  void enter();
} else if (remembered() === 'os') {
  location.replace('./board.html');
} else {
  splash.hidden = false;
  if (remembered() === 'room') void enter();
}

$('enter').addEventListener('click', () => {
  remember('room');
  void enter();
});
$('os').addEventListener('click', () => remember('os'));
