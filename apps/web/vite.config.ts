import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/** Copies the single-threaded Stockfish build into public/ (works without COOP/COEP headers). */
function stockfish(): Plugin {
  return {
    name: 'copy-stockfish',
    buildStart() {
      const root = dirname(createRequire(import.meta.url).resolve('stockfish/package.json'));
      mkdirSync('public/stockfish', { recursive: true });
      copyFileSync(join(root, 'bin/stockfish-19-lite-single.js'), 'public/stockfish/stockfish.js');
      copyFileSync(join(root, 'bin/stockfish-19-lite-single.wasm'), 'public/stockfish/stockfish.wasm');
      copyFileSync(join(root, 'Copying.txt'), 'public/stockfish/COPYING.txt');
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), stockfish()],
  server: { proxy: { '/api': 'http://localhost:3000', '/ws': { target: 'ws://localhost:3000', ws: true } } },
});
