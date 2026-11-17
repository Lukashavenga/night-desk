import type { InfoKind } from './infoScreens';
import knightUrl from '../../assets/channels/knight.jpg';
import vampiresUrl from '../../assets/channels/vampires.jpg';
import lichUrl from '../../assets/channels/lich.jpg';
import catUrl from '../../assets/channels/cat-knight.jpg';
import redEyeUrl from '../../assets/channels/red-eye.jpg';
import glitchUrl from '../../assets/channels/glitch-eyes.jpg';

/** Terminal views a monitor can open directly. */
export type TerminalView = 'quests' | 'scrolls' | 'inbox' | 'vault' | 'usage';

/**
 * What each CRT on the wall shows. Order = wall position (0 = big centre tube, 1 top-left,
 * 2 top-right, 3–6 bottom row L→R).
 */
export interface Channel {
  id: string;
  /** Name on the chin plate. */
  name: string;
  screen: InfoKind | 'vibe';
  /** Phosphor colour. */
  tint: string;
  /** Artwork for 'vibe' tubes (cycles on channel flips). */
  arts?: string[];
  /** Clicking opens the terminal (optionally at a view); otherwise the camera zooms in. */
  opens?: TerminalView | 'terminal';
  sticky?: boolean;
}

export const CHANNELS: Channel[] = [
  { id: 'game', name: 'NIGHT//DESK', screen: 'game', tint: '#5ff0e0', opens: 'terminal' },
  { id: 'chronos', name: 'CHRONOS', screen: 'chronos', tint: '#6ff27a' },
  { id: 'quests', name: 'QUESTS', screen: 'quests', tint: '#ff5a4a', opens: 'quests', sticky: true },
  { id: 'sky', name: 'SKY', screen: 'sky', tint: '#ffb547' },
  { id: 'ledger', name: 'LEDGER', screen: 'ledger', tint: '#f2dcae', opens: 'scrolls' },
  { id: 'mana', name: 'MANA', screen: 'mana', tint: '#6fa8ff', opens: 'usage' },
  { id: 'vibe', name: 'LATE SHOW', screen: 'vibe', tint: '#c070ff', arts: [vampiresUrl, knightUrl, lichUrl, redEyeUrl, catUrl, glitchUrl] },
];

export const TERMINAL_ID = 'game';
