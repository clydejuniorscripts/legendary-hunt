import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// The game lives in game/, its sprites in public/. `npm run build` writes a ready-to-upload site to dist/.
const here = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  root: here + 'game',
  base: './',
  publicDir: here + 'public',
  build: { outDir: here + 'dist', emptyOutDir: true },
});
