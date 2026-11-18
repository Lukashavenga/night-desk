/**
 * Tactile feedback for the terminal: vibration on devices that support it, and tiny
 * synthesized UI sounds (no audio files). Sound can be muted; the choice is remembered.
 */
type Kind = 'tap' | 'open' | 'close' | 'success' | 'error' | 'type' | 'boot' | 'achieve';

const VIBES: Record<Kind, number | number[]> = {
  tap: 8, open: 12, close: 8, success: [12, 40, 18], error: [40, 30, 40], type: 4, boot: [20, 60, 20], achieve: [10, 30, 10, 30, 24],
};

let ctx: AudioContext | undefined;
let muted = (() => {
  try {
    return localStorage.getItem('nd-sound') === 'off';
  } catch {
    return false;
  }
})();

export function isMuted(): boolean {
  return muted;
}

export function setMuted(m: boolean): void {
  muted = m;
  try {
    localStorage.setItem('nd-sound', m ? 'off' : 'on');
  } catch { /* ignore */ }
}

function audio(): AudioContext | undefined {
  if (muted) return undefined;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return undefined;
  }
}

function tone(a: AudioContext, freq: number, start: number, dur: number, type: OscillatorType, gain: number, slideTo?: number): void {
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, start);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, start + dur);
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(gain, start + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  // Soften square waves so they sound like an old speaker, not a smoke alarm.
  const lp = a.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 2800;
  o.connect(lp).connect(g).connect(a.destination);
  o.start(start);
  o.stop(start + dur + 0.02);
}

export function feedback(kind: Kind): void {
  // Browsers only allow vibration and audio after the user has interacted with the page;
  // trying earlier just logs autoplay warnings.
  const activated = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive ?? true;
  if (!activated) return;
  if ('vibrate' in navigator) {
    try {
      navigator.vibrate(VIBES[kind]);
    } catch { /* ignore */ }
  }
  const a = audio();
  if (!a) return;
  const t = a.currentTime;
  switch (kind) {
    case 'tap': tone(a, 1400, t, 0.025, 'square', 0.025); break;
    case 'type': tone(a, 2200 + Math.random() * 500, t, 0.012, 'square', 0.012); break;
    case 'open': tone(a, 520, t, 0.06, 'square', 0.03, 880); break;
    case 'close': tone(a, 880, t, 0.06, 'square', 0.025, 440); break;
    case 'success':
      tone(a, 660, t, 0.07, 'square', 0.03);
      tone(a, 990, t + 0.07, 0.1, 'square', 0.03);
      break;
    case 'error':
      tone(a, 180, t, 0.12, 'sawtooth', 0.035);
      tone(a, 140, t + 0.13, 0.16, 'sawtooth', 0.035);
      break;
    case 'achieve':
      [523, 659, 784, 1047].forEach((f, i) => tone(a, f, t + i * 0.07, 0.09, 'square', 0.03));
      break;
    case 'boot':
      tone(a, 55, t, 0.5, 'sine', 0.08, 70);
      tone(a, 1800, t + 0.05, 0.04, 'square', 0.015);
      tone(a, 2400, t + 0.5, 0.05, 'square', 0.02);
      break;
  }
}
