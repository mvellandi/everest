import { defineConfig } from '@playwright/test';

// PREVIEW_PORT lets parallel checkouts, such as agent worktrees, run the suite at the same time.
const port = process.env.PREVIEW_PORT ?? '4174';
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './tests/previews',
  use: { baseURL },
  webServer: {
    // Vite 8 refuses a second dev process of the project; --bypass-lock lets the suite run beside `npm run dev`.
    command: `npm run dev -- --host 127.0.0.1 --port ${port} --strictPort --bypass-lock`,
    url: baseURL,
    // The suite does not use the DevTools server. Without it, the suite and `npm run dev` can run at the same time.
    // The test queue reads its agents (the line on each agent row) from a fixture, not from the queue directory.
    env: { EVEREST_TEST_QUEUE: 'memory', EVEREST_DEVTOOLS: 'off', EVEREST_REVIEW_AGENTS: 'tests/support/agents.json' },
  },
});
