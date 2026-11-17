import catUrl from '../../assets/channels/cat-knight.jpg';
import glitchUrl from '../../assets/channels/glitch-eyes.jpg';
import knightUrl from '../../assets/channels/knight.jpg';
import lichUrl from '../../assets/channels/lich.jpg';
import redEyeUrl from '../../assets/channels/red-eye.jpg';
import vampiresUrl from '../../assets/channels/vampires.jpg';

/**
 * What each CRT on the wall shows. The first is the way into the NIGHT//DESK terminal;
 * the rest are "vibe" channels: old-school artwork played through the tube.
 */
export interface Channel {
  id: string;
  /** Name on the chin plate and on-screen display. */
  name: string;
  kind: 'terminal' | 'vibe';
  art?: string;
  /** Phosphor black-level tint for the tube. */
  tint: string;
  /** Slow pan direction / zoom for the "camera" over the artwork. */
  pan?: [number, number];
  /** Decorative sticky note on this CRT. */
  sticky?: boolean;
}

export const CHANNELS: Channel[] = [
  { id: 'terminal', name: 'NIGHT//DESK', kind: 'terminal', tint: '#76d6ff' },
  { id: 'knight', name: 'KNIGHT CAFE', kind: 'vibe', art: knightUrl, tint: '#ff7b6b', pan: [0.6, -0.4] },
  { id: 'vampires', name: 'AFTER HOURS', kind: 'vibe', art: vampiresUrl, tint: '#9a6bff', pan: [-0.7, 0.2] },
  { id: 'cat-knight', name: 'SIR WHISKERS', kind: 'vibe', art: catUrl, tint: '#ff9a3c', pan: [0.4, 0.5], sticky: true },
  { id: 'lich', name: 'THE LICH', kind: 'vibe', art: lichUrl, tint: '#4f7dff', pan: [-0.3, -0.6] },
  { id: 'red-eye', name: 'RED EYE', kind: 'vibe', art: redEyeUrl, tint: '#ff3b3b', pan: [0.8, 0.1] },
  { id: 'glitch', name: 'STATIC DREAMS', kind: 'vibe', art: glitchUrl, tint: '#c070ff', pan: [0.0, 0.8] },
];

export const TERMINAL_ID = 'terminal';
