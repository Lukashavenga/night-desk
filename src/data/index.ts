import { MockAdapter } from './mock';
import type { ProjectAdapter } from './types';

export type { Project, ProjectAdapter, ScreenState } from './types';
export { screenStateOf } from './types';

/**
 * Picks the data source. Only the mock exists in milestone 1; the Project Board
 * adapter (claude db capability) gets added here and chosen when it's available.
 */
export function createAdapter(params: URLSearchParams): ProjectAdapter {
  const mock = new MockAdapter({ many: params.get('mock') === 'many', live: !params.has('still') });
  (window as unknown as { __mock: MockAdapter }).__mock = mock;
  return mock;
}
