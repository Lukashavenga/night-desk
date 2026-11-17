import { MockBoardStore, boardProjectAdapter, type BoardStore } from './board';
import type { ProjectAdapter } from './types';

export type { Project, ProjectAdapter, ScreenState } from './types';
export { screenStateOf } from './types';

/**
 * The board is the single source of truth: the terminal UI edits it, and the 3D monitors
 * read from it. Local dev uses the mock store; the real store will wrap the Project Board's
 * `claude db` (same schema) and slot in here.
 */
export function createBoard(params: URLSearchParams): { store: BoardStore; adapter: ProjectAdapter } {
  const store = new MockBoardStore({ many: params.get('mock') === 'many', fresh: params.has('still') || params.has('fresh') });
  (window as unknown as { __board: BoardStore }).__board = store;
  return { store, adapter: boardProjectAdapter(store) };
}
