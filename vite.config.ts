import { defineConfig, type Plugin } from 'vite';

/** The private board bridge is git-ignored: used where it exists; without it the desk runs on the demo board. */
async function localBridge(): Promise<Plugin[]> {
  const file = './scripts/boardBridge.mjs';
  try {
    const mod = (await import(/* @vite-ignore */ new URL(file, import.meta.url).href)) as { boardBridge(): Plugin };
    return [mod.boardBridge()];
  } catch (e) {
    if ((e as { code?: string }).code === 'ERR_MODULE_NOT_FOUND') return [];
    throw e;
  }
}

/** With `--host` (npm run dev:lan), also print the phone URL of the board page. */
function boardLanUrl(): Plugin {
  return {
    name: 'board-lan-url',
    apply: 'serve',
    configureServer(server) {
      const print = server.printUrls.bind(server);
      server.printUrls = () => {
        print();
        const lan = server.resolvedUrls?.network ?? [];
        if (!lan.length) return;
        for (const u of lan) server.config.logger.info(`  \x1b[32m➜\x1b[0m  \x1b[1mBoard (phone)\x1b[0m: \x1b[36m${u}board.html\x1b[0m`);
      };
    },
  };
}

export default defineConfig(async () => ({
  // Relative base so ./dist can be embedded under any path (milestone 6).
  base: './',
  plugins: [...(await localBridge()), boardLanUrl()],
  // Only the private mirror in ./data (the bridge watches it itself), not src/data.
  server: { watch: { ignored: [decodeURI(new URL('./data/', import.meta.url).pathname).replace(/^\/(?=\w:)/, '') + '**'] } },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      // Two pages: the 3D desk, and the Project Board on its own (phone-friendly, no Three.js).
      input: {
        main: 'index.html',
        board: 'board.html',
      },
    },
  },
}));
