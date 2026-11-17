import type { InfoKind } from './infoScreens';

/** Terminal views a monitor can open directly. */
export type TerminalView = 'quests' | 'scrolls' | 'inbox' | 'vault' | 'usage';

/**
 * What each CRT on the wall shows: one big, glanceable piece of the day per tube.
 * Order = wall position (0 = big centre tube, then top-left, top-right, bottom row L→R).
 */
export interface Channel {
  id: string;
  /** Name on the chin plate. */
  name: string;
  screen: InfoKind;
  /** Phosphor colour. */
  tint: string;
  /** Clicking opens the terminal (optionally at a view); otherwise the camera zooms in. */
  opens?: TerminalView | 'terminal';
  /** Decorative sticky note on this CRT. */
  sticky?: boolean;
}

export const CHANNELS: Channel[] = [
  { id: 'chronos', name: 'NIGHT//DESK', screen: 'chronos', tint: '#76d6ff', opens: 'terminal' },
  { id: 'sky', name: 'SKY', screen: 'sky', tint: '#ffc247' },
  { id: 'realms', name: 'REALMS', screen: 'realms', tint: '#ff6ad5' },
  { id: 'quests', name: 'QUESTS', screen: 'quests', tint: '#46f5a0', opens: 'quests', sticky: true },
  { id: 'ledger', name: 'LEDGER', screen: 'ledger', tint: '#b9ff6a' },
  { id: 'mana', name: 'MANA', screen: 'mana', tint: '#7aa8ff', opens: 'usage' },
  { id: 'omen', name: 'OMEN', screen: 'omen', tint: '#c48cff', opens: 'scrolls' },
];

export const TERMINAL_ID = 'chronos';
