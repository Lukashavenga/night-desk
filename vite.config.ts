import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base so ./dist can be embedded under any path (milestone 6).
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
  },
});
