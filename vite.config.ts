import { defineConfig, type Plugin } from 'vite';
import { boardBridge } from './scripts/boardBridge.mjs';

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

export default defineConfig({
  // Relative base so ./dist can be embedded under any path (milestone 6).
  base: './',
  plugins: [boardBridge(), boardLanUrl()],
  server: { watch: { ignored: ['**/data/**'] } },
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
});
