import { defineConfig } from 'vite';
import { boardBridge } from './scripts/boardBridge.mjs';

export default defineConfig({
  // Relative base so ./dist can be embedded under any path (milestone 6).
  base: './',
  plugins: [boardBridge()],
  server: { watch: { ignored: ['**/data/**'] } },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
  },
});
