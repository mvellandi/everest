import { defineConfig } from '@playwright/test';

// PREVIEW_PORT lets parallel checkouts, such as agent worktrees, run the suite at the same time.
const port = process.env.PREVIEW_PORT ?? '4174';
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './tests/previews',
  use: { baseURL },
  webServer: {
    command: `npm run dev -- --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
    // The suite does not use the DevTools server. Without it, the suite and `npm run dev` can run at the same time.
    env: { EVEREST_TEST_QUEUE: 'memory', EVEREST_DEVTOOLS: 'off' },
  },
});
