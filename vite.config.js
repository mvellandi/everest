import { resolve } from 'node:path';
import { DevToolsVite } from '@effect/ui-devtools/node';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

import { emailExports } from './src/email/export-plugin.tsx';

const projectRoot = import.meta.dirname;
// A candidate preview server (src/workspace/review/queue/dev-server.ts) runs without the queue and the DevTools server.
const candidate = process.env.EVEREST_CANDIDATE === '1';
// The Playwright servers set EVEREST_DEVTOOLS=off, so they leave port 4774 to the `npm run dev` server.
const devtools = !candidate && process.env.EVEREST_DEVTOOLS !== 'off';

export default defineConfig(async ({ command, isPreview }) => ({
  base: './',
  // The review queue CLI and the agents use port 5173. A second server must fail, not move to another port.
  server: { port: 5173, strictPort: true },
  // Starts the Effect UI DevTools MCP server during `vite dev` only. The bridge mounts the overlay.
  plugins: [
    tailwindcss(), emailExports(projectRoot), devtools && DevToolsVite.plugin({ overlay: false, hot: false }),
    command === 'serve' && !isPreview && !candidate && (await import('./src/workspace/review/queue/plugin.ts')).reviewQueuePlugin(projectRoot),
  ],
  publicDir: 'public',
  resolve: {
    alias: {
      '@': resolve(projectRoot, 'src')
    }
  },
  build: {
    outDir: 'docs',
    rolldownOptions: {
      input: {
        main: resolve(projectRoot, 'index.html'),
        clubWeb: resolve(projectRoot, 'club-web/index.html'),
        twitter: resolve(projectRoot, 'twitter/index.html')
      }
    }
  }
}));
