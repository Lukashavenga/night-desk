import { MockBoardStore, boardProjectAdapter, type BoardStore } from './board';
import { BridgeBoardStore } from './bridgeStore';
import type { ProjectAdapter } from './types';

export type { Project, ProjectAdapter, ScreenState } from './types';
export { screenStateOf } from './types';

/**
 * The board is the single source of truth: the terminal UI edits it, and the 3D monitors
 * read from it. With the dev server running and a pulled mirror of the real Project Board
 * (data/board.json, see docs/BOARD_SYNC.md) it's the real board; otherwise the local mock.
 * `?still`, `?fresh` and `?mock` always use the mock so screenshots stay deterministic.
 */
export async function createBoard(params: URLSearchParams): Promise<{ store: BoardStore; adapter: ProjectAdapter; live: boolean }> {
  const forceMock = params.has('still') || params.has('fresh') || params.has('mock');
  const bridge = forceMock ? undefined : await BridgeBoardStore.connect();
  const store: BoardStore = bridge ?? new MockBoardStore({ many: params.get('mock') === 'many', fresh: params.has('still') || params.has('fresh') });
  (window as unknown as { __board: BoardStore }).__board = store;
  return { store, adapter: boardProjectAdapter(store), live: !!bridge };
}
