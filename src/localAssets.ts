/**
 * Private artwork overrides. Anything dropped into `assets/local/` (git-ignored) replaces the public
 * asset with the same base name: `cats` (the desk photo), `sourcebook` (the ledger's backdrop) and the
 * game covers (`neon-vice`, `imp-lord`, `crowns-legions`, `grim-marigold`). Nothing here ships.
 */
const FILES = import.meta.glob<string>('../assets/local/*.{webp,png,jpeg,jpg}', { eager: true, query: '?url', import: 'default' });

export function localOr<T extends string | undefined>(name: string, fallback: T): string | T {
  for (const [path, url] of Object.entries(FILES)) if (/\/([^/]+)\.\w+$/.exec(path)?.[1].toLowerCase() === name) return url;
  return fallback;
}
