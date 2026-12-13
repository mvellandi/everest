// npm run review:source against the suite's server: the declaration as written, its file and line, a forced state,
// a theme variable, and inheritance (src/workspace/review/attribution/cascade.ts).
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { expect, test } from '@playwright/test';

const run = promisify(execFile);

test('review:source names the rule, file, and line that set a value', async ({ baseURL }) => {
  const { stdout } = await run('node', [
    '--disable-warning=ExperimentalWarning', '--experimental-strip-types', 'scripts/review-source.ts', '--url', baseURL!,
    '--variant', 'pocket-atlas', '--path', '/', '--selector', 'a.button.button-outline', '--state', 'hover',
    '--property', 'background-color', '--property', 'font-family',
  ]);
  const report = JSON.parse(stdout);
  expect(report).toMatchObject({ app: 'club-web', variant: 'pocket-atlas', state: 'hover', viewport: { width: 390, height: 844 } });
  const [background, font] = report.properties;
  expect(background).toMatchObject({ kind: 'declared', winner: { selector: '.button-outline:hover', declaration: 'background: var(--secondary)', file: 'main.css' } });
  expect(readFileSync('main.css', 'utf8').split('\n')[background.winner.line - 1]).toContain('.button-outline:hover');
  expect(background.overridden[0]).toMatchObject({ selector: '.button-outline', declaration: 'background: transparent' });
  expect(background.references[0]).toMatchObject({ property: '--secondary', kind: 'inherited', winner: { file: 'themes/pocket-atlas.css' } });
  expect(background.computed).toBe('rgb(229, 236, 223)');
  expect(font).toMatchObject({ kind: 'inherited', winner: { file: 'main.css' } });
});
