// The contract between an app, the review board, and an agent (architecture review of 2026-12-13, phases 1 and 2).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { expect, test } from 'vitest';
import { Schema } from 'effect';
import { apps, clubWebApp, emailApp, twitterApp, variantFolder } from '../../src/workspace/apps.ts';
import { experiences } from '../../src/workspace/experiences.dev.ts';
import type { ExperienceManifest } from '../../src/workspace/manifest.ts';
import type { LocalDraft } from '../../src/workspace/review/change-set.ts';
import { catalogOf } from '../../src/workspace/review/contract/catalog.ts';
import { checkContract, type Files } from '../../src/workspace/review/contract/check.ts';
import { snapshot, stateBudget, stateShare } from '../../src/workspace/review/queue/board-command.ts';
import { SubmittedChange, appDirectory } from '../../src/workspace/review/queue/protocol.ts';
import { baseCommit, styleSubmission } from '../support/queue-fixtures.ts';

const disk: Files = {
  exists: existsSync,
  list: path => existsSync(path) && statSync(path).isDirectory() ? readdirSync(path) : [],
  read: path => readFileSync(path, 'utf8'),
};

test('Save and the queue find each review app\'s source folder from the app registry', () => {
  expect(appDirectory(clubWebApp.id)).toBe('club-web');
  expect(appDirectory(twitterApp.id)).toBe('twitter');
  expect(existsSync(variantFolder(twitterApp, 'live-desk'))).toBe(true);
  expect(() => appDirectory(emailApp.id)).toThrow('does not support the app email');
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
    'null: The page club-web/index.html does not exist.',
    'a: No module in src/club-web/variants/a imports a stylesheet, so Save cannot add edits.css after it.',
    'b: The source src/club-web/b must be src/club-web/variants/b, the folder that Save and the queue use.',
    'null: C needs an ID and an entry, because Club Web has review support.',
  ]);
});

test('the check reports a review app page that the build or Save would miss', () => {
  const [club] = apps;
  const variant = (id: string) => ({ name: id, id, entry: `./club-web/?variant=${id}`, source: variantFolder(club, id), routeAt: () => 'home', links: [] });
  const manifest: ExperienceManifest = { id: club.id, name: club.name, href: '.' + club.path, previews: [variant('a'), variant('b')] };
  const text: Record<string, string> = {
    'club-web/index.html': '<div id="root"></div>\n<script type="module" src="../src/club-web/entry.ts"></script>',
    'src/club-web/entry.ts': 'void start();',
    'vite.config.js': "input: { main: resolve(projectRoot, 'index.html') }",
    'src/club-web/variants/a/variant.ts': "import './a.css';",
    'src/club-web/variants/a/a.css': '.a .card { color: red; }',
    'src/club-web/variants/b/variant.ts': "import './b.css';",
    'src/club-web/variants/b/b.css': '[data-variant="b"] .card { color: red; }',
  };
  const tree: Record<string, string[]> = { 'src/club-web': ['variants'], 'src/club-web/variants': ['a', 'b'], 'src/club-web/variants/a': ['variant.ts', 'a.css'], 'src/club-web/variants/b': ['variant.ts', 'b.css'] };
  const files: Files = { exists: path => path in tree || path in text, list: path => tree[path] ?? [], read: path => text[path] ?? '' };
  const check = () => checkContract([club], [manifest], catalogOf([club], [manifest]), files).filter(issue => issue.level === 'error').map(issue => `${issue.variant}: ${issue.message}`);
  // Variant a has its class, so Save's rules match without data-variant; variant b needs the attribute.
  expect(check()).toEqual([
    'null: The build does not include club-web/index.html: add it to build.rolldownOptions.input in vite.config.js.',
    'b: No stylesheet in src/club-web/variants/b uses the class .b, so Save writes [data-variant="b"] rules, but the entry src/club-web/entry.ts does not set data-variant.',
  ]);
  text['vite.config.js'] = "input: { clubWeb: resolve(projectRoot, 'club-web/index.html') }";
  text['src/club-web/entry.ts'] = 'applicationRoot().dataset.variant = variant.id;';
  expect(check()).toEqual([]);
  delete text['src/club-web/entry.ts'];
  expect(check()).toEqual(['null: The entry src/club-web/entry.ts of club-web/index.html does not exist.']);
});

test('a submitted change keeps the element, its source, and its state record within the budget', () => {
  const draft = styleSubmission.changes[0];
  const entries = [{ _tag: 'Mounted', instance: 1 }, { _tag: 'Update', instance: 1 }];
  const state = { session: 's', seq: 3, instance: 1, path: '/A[]', component: 'A', model: { open: true }, props: {}, entries };
  const change = { ...draft, url: 'http://localhost:5173' + draft.url, sourceCommit: baseCommit, element: { ...draft.element, state } } as unknown as LocalDraft;
  const submitted = snapshot(change, stateShare(1));
  expect(submitted?.element.state).toEqual(state);
  expect(submitted?.element.source).toEqual(draft.element.source);
  expect(submitted?.element.selector).toBe(draft.element.selector);
  expect(Schema.decodeUnknownSync(SubmittedChange)(submitted).element.state).toEqual(state);

  // Too large with its entries: the record goes without them. Too large without them: no record.
  const size = (value: unknown) => JSON.stringify(value).length;
  expect(snapshot(change, size(state) - 1)?.element.state).toEqual({ ...state, entries: null });
  expect(snapshot(change, size({ ...state, entries: null }) - 1)?.element.state).toBeNull();
  // One submission holds at most `stateBudget` bytes of records, so many changes share it.
  expect(stateShare(1)).toBe(32 * 1024);
  expect(stateShare(16) * 16).toBeLessThanOrEqual(stateBudget);
});
