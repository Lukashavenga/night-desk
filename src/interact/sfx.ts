/** Tiny synthesized sound effects (no audio files). Created lazily on the first click. */
let ctx: AudioContext | undefined;

function audio(): AudioContext | undefined {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return undefined;
  }
}

function noiseBuffer(a: AudioContext, seconds: number): AudioBuffer {
  const b = a.createBuffer(1, Math.ceil(a.sampleRate * seconds), a.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

/** A die hitting wood: short filtered noise tick. */
export function diceTick(strength = 1, delay = 0): void {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + delay;
  const src = a.createBufferSource();
  src.buffer = noiseBuffer(a, 0.05);
  const bp = a.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 2400 + Math.random() * 1600;
  bp.Q.value = 4;
  const g = a.createGain();
  g.gain.setValueAtTime(0.35 * strength, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
  src.connect(bp).connect(g).connect(a.destination);
  src.start(t);
}

/** A helmet bonk: metallic ping with a springy wobble. */
export function bonk(): void {
  const a = audio();
  if (!a) return;
  const t = a.currentTime;
  for (const [f, v] of [[880, 0.18], [1320, 0.08], [2093, 0.05]] as const) {
    const o = a.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(f * 0.97, t + 0.6);
    const g = a.createGain();
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    o.connect(g).connect(a.destination);
    o.start(t);
    o.stop(t + 0.75);
  }
  const boing = a.createOscillator();
  boing.type = 'triangle';
  boing.frequency.setValueAtTime(220, t);
  boing.frequency.exponentialRampToValueAtTime(90, t + 0.35);
  const lfo = a.createOscillator();
  lfo.frequency.value = 18;
  const lfoG = a.createGain();
  lfoG.gain.value = 25;
  lfo.connect(lfoG).connect(boing.frequency);
  const g = a.createGain();
  g.gain.setValueAtTime(0.12, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
  boing.connect(g).connect(a.destination);
  boing.start(t);
  lfo.start(t);
  boing.stop(t + 0.45);
  lfo.stop(t + 0.45);
}
