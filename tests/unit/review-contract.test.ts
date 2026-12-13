// The contract between an app, the review board, and an agent (architecture review of 2026-12-13, phases 1 and 2).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { expect, test } from 'vitest';
import { apps, twitterApp, variantFolder } from '../../src/workspace/apps.ts';
import { experiences } from '../../src/workspace/experiences.dev.ts';
import type { ExperienceManifest } from '../../src/workspace/manifest.ts';
import type { Change } from '../../src/workspace/review/change-set.ts';
import { catalogOf } from '../../src/workspace/review/contract/catalog.ts';
import { checkContract, type Files } from '../../src/workspace/review/contract/check.ts';
import { snapshot } from '../../src/workspace/review/queue/board-command.ts';
import { appDirectory } from '../../src/workspace/review/queue/protocol.ts';
import { baseCommit, styleSubmission } from '../support/queue-fixtures.ts';

const disk: Files = {
  exists: existsSync,
  list: path => existsSync(path) && statSync(path).isDirectory() ? readdirSync(path) : [],
  read: path => readFileSync(path, 'utf8'),
};

test('Save and the queue find each review app\'s source folder from the app registry', () => {
  expect(appDirectory('Club Web')).toBe('club-web');
  expect(appDirectory('Twitter profile')).toBe('twitter');
  expect(existsSync(variantFolder(twitterApp, 'live-desk'))).toBe(true);
  expect(() => appDirectory('Email')).toThrow('does not support the app Email');
});

test('the registered apps meet the review contract; the default Twitter design cannot be saved', () => {
  const catalog = catalogOf(apps, experiences);
  const issues = checkContract(apps, experiences, catalog, disk);
  expect(issues.filter(issue => issue.level === 'error')).toEqual([]);
  const twitter = catalog.find(app => app.id === 'twitter')!;
  expect(twitter.variants.map(variant => [variant.id, variant.capabilities])).toEqual([
    ['profile', { view: true, inspect: true, save: false, agent: 'shared' }],
    ['live-desk', { view: true, inspect: true, save: true, agent: 'variant' }],
  ]);
  expect(catalog.find(app => app.id === 'email')!.variants[0].capabilities).toEqual({ view: true, inspect: false, save: false, agent: 'none' });
  expect(issues).toContainEqual(expect.objectContaining({ level: 'note', variant: 'profile', message: expect.stringContaining('no folder of its own') }));
});

test('the check reports declarations that a board operation would fail on', () => {
  const [club] = apps;
  const manifest: ExperienceManifest = {
    id: club.id, name: club.name, href: '.' + club.path, previews: [
      { name: 'A', id: 'a', entry: './club-web/?variant=a', source: variantFolder(club, 'a'), routeAt: path => path === '/' ? 'home' : undefined, links: [
        { label: 'Home', href: './club-web/?variant=a' }, { label: 'Home', href: './club-web/?variant=a#/missing' },
      ] },
      { name: 'B', id: 'b', entry: './club-web/?variant=b', source: 'src/club-web/b', routeAt: () => 'home', links: [] },
      { name: 'C', links: [] },
    ],
  };
  const tree: Record<string, string[]> = { 'src/club-web': ['variants'], 'src/club-web/variants': ['a', 'stray'], 'src/club-web/variants/a': ['variant.ts', 'a.css'] };
  const files: Files = { exists: path => path in tree, list: path => tree[path] ?? [], read: () => "import { x } from './x';" };
  const messages = checkContract([club], [manifest], catalogOf([club], [manifest]), files).map(issue => `${issue.variant}: ${issue.message}`);
  expect(messages).toEqual([
    'null: Two named previews have the name club-web-a-home.',
    'a: The preview Home opens /missing, which has no route in A.',
    'stray: The folder src/club-web/variants/stray is not the source of a variant in the manifest.',
    'a: No module in src/club-web/variants/a imports a stylesheet, so Save cannot add edits.css after it.',
    'b: The source src/club-web/b must be src/club-web/variants/b, the folder that Save and the queue use.',
    'null: C needs an ID and an entry, because Club Web has review support.',
  ]);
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
