import { MockBoardStore, boardProjectAdapter, type BoardStore } from './board';
import type { ProjectAdapter } from './types';

export type { Project, ProjectAdapter, ScreenState } from './types';
export { screenStateOf } from './types';

/**
 * A private store, if this machine has one: `bridgeStore.ts` is git-ignored, so a clone and the public
 * build simply don't contain it, and production builds never look for it even when it is there.
 */
type Bridge = { BridgeBoardStore: { connect(): Promise<BoardStore | undefined> } };
const bridges: Record<string, () => Promise<Bridge>> = import.meta.env.DEV ? import.meta.glob<Bridge>('./bridgeStore.ts') : {};

/**
 * The board is the single source of truth: the terminal UI edits it, and the 3D monitors read from it.
 * On a dev server with a private store it's the real board; everywhere else it's the fictional demo
 * board (demo.ts), kept in this browser. `?still`, `?fresh` and `?mock` always use the demo.
 */
export async function createBoard(params: URLSearchParams): Promise<{ store: BoardStore; adapter: ProjectAdapter; live: boolean }> {
  const forceMock = params.has('still') || params.has('fresh') || params.has('mock');
  const load = forceMock ? undefined : Object.values(bridges)[0];
  const bridge = load ? await (await load()).BridgeBoardStore.connect() : undefined;
  const store: BoardStore = bridge ?? new MockBoardStore({ many: params.get('mock') === 'many', fresh: params.has('still') || params.has('fresh') });
  (window as unknown as { __board: BoardStore }).__board = store;
  return { store, adapter: boardProjectAdapter(store), live: !!bridge };
}
