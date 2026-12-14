// npm run review:source against the suite's server: the declaration as written, its file and line, a forced state,
// a theme variable, and inheritance (src/workspace/review/attribution/cascade.ts).
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { expect, test } from '@playwright/test';
import { programActions } from '../../src/club-web/state-actions';
import { defaultCopy } from '../../src/pages/copy';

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

test('review:source opens the component state of a change before it reads the element', async ({ baseURL }) => {
  const recording = programActions(defaultCopy).find(action => action.id.startsWith('program.recording.'))!;
  const change = {
    app: 'club-web', variant: 'pocket-atlas', path: '/live', viewport: { width: 390, height: 844 }, theme: 'light',
    element: { selector: '#archive-player h2' }, scope: { interaction: 'base' }, style: { property: 'color' }, action: recording,
  };
  // The change goes on stdin, as an agent gives it.
  const child = (input: object) => new Promise<{ code: number; stdout: string; stderr: string }>(resolve => {
    const process = execFile('node', [
      '--disable-warning=ExperimentalWarning', '--experimental-strip-types', 'scripts/review-source.ts', '--url', baseURL!, '--change', '-',
    ], (error, stdout, stderr) => resolve({ code: error ? (error as { code?: number }).code ?? 1 : 0, stdout, stderr }));
    process.stdin!.end(JSON.stringify(input));
  });

  // The player shows only after two steps: the Archive tab, then the recording's play button.
  const opened = await child(change);
  expect(opened.code).toBe(0);
  const report = JSON.parse(opened.stdout);
  expect(report.componentState).toEqual({ id: recording.id, label: recording.label, steps: recording.steps });
  expect(report.element.matches).toBe(1);
  expect(report.properties[0]).toMatchObject({ property: 'color' });
  expect(report.properties[0].computed).toMatch(/^rgb/);

  // A state that the page does not have stops the run with its name.
  const gone = { ...recording, label: 'Gone recording', steps: [recording.steps[0], { _tag: 'Expand', button: 'Play recording: Gone' }] };
  const missing = await child({ ...change, action: gone });
  expect(missing.code).toBe(1);
  expect(JSON.parse(missing.stderr).error).toContain('Could not open Gone recording');
});
