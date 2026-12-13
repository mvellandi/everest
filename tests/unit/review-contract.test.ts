// The contract between an app, the review board, and an agent (architecture review of 2026-12-13, phase 1).
// A `test.fails` case reproduces a known defect. When phase 2 fixes it, the case fails: make it a plain test.
import { existsSync } from 'node:fs';
import { expect, test } from 'vitest';
import type { Change } from '../../src/workspace/review/change-set.ts';
import { snapshot } from '../../src/workspace/review/queue/board-command.ts';
import { appDirectory } from '../../src/workspace/review/queue/protocol.ts';
import { baseCommit, styleSubmission } from '../support/queue-fixtures.ts';

test('Save finds the source folder of Club Web from its name', () => {
  expect(appDirectory('Club Web')).toBe('club-web');
  expect(existsSync(`src/${appDirectory('Club Web')}/variants/field-quest`)).toBe(true);
});

test.fails('known defect: Save finds the source folder of the Twitter profile app (src/twitter)', () => {
  expect(existsSync(`src/${appDirectory('Twitter profile')}`)).toBe(true);
});

test.fails('known defect: the default Twitter variant has a variant folder that Save can write', () => {
  expect(existsSync('src/twitter/variants/profile')).toBe(true);
});

test('a submitted change keeps the element and its source, but not the component state', () => {
  const draft = styleSubmission.changes[0];
  const state = { session: 's', seq: 3, model: { open: true }, props: {}, entries: [] };
  const change = { ...draft, url: 'http://localhost:5173' + draft.url, sourceCommit: baseCommit, element: { ...draft.element, state } } as unknown as Change;
  const submitted = snapshot(change);
  expect(submitted?.element.state).toBeNull();
  expect(submitted?.element.source).toEqual(draft.element.source);
  expect(submitted?.element.selector).toBe(draft.element.selector);
});
