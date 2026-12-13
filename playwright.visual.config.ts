import { defineConfig } from '@playwright/test';

// Compares named previews with a local baseline in .visual-baseline/, which is not committed.
// `npm run test:visual:baseline -- <ref>` serves <ref> from a temporary worktree through
// VISUAL_SERVER_DIR and VISUAL_PORT, and writes its screenshots as the baseline.
const port = Number(process.env.VISUAL_PORT ?? 4178);
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './tests/visual',
  snapshotPathTemplate: '{testDir}/../../.visual-baseline/{projectName}/{arg}{ext}',
  reporter: [['list'], ['./tests/visual/summary-reporter.ts']],
  expect: {
    toHaveScreenshot: { animations: 'disabled', stylePath: './tests/visual/screenshot.css' },
  },
  use: { baseURL, colorScheme: 'light', contextOptions: { reducedMotion: 'reduce' } },
  projects: [
    { name: 'phone', use: { viewport: { width: 390, height: 844 } } },
    { name: 'desktop', use: { viewport: { width: 1440, height: 1000 } } },
  ],
  webServer: {
    command: `npm run dev -- --host 127.0.0.1 --port ${port} --strictPort`,
    cwd: process.env.VISUAL_SERVER_DIR ?? '.',
    env: { EVEREST_DEVTOOLS: 'off' },
    url: baseURL,
  },
});
