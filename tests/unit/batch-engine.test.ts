// Batches end to end against a temporary git repository: Save text makes a candidate in the queue's own
// worktree, an agent batch gets a worktree at claim, and Verify commits the candidate to main. No agent or model
// runs: a test function plays the worker (model: specs/README.md).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { batchEngine } from '../../src/workspace/review/queue/batch-engine.ts';
import * as git from '../../src/workspace/review/queue/git-candidates.ts';
import { scopeOf } from '../../src/workspace/review/queue/scopes.ts';
import { openQueue } from '../../src/workspace/review/queue/store.ts';
import { styleSubmission, variantOf } from '../support/queue-fixtures.ts';
import { clubWebApp } from '../../src/workspace/apps.ts';

const quest = 'src/club-web/variants/field-quest/home.ts';
const atlas = 'src/club-web/variants/pocket-atlas/home.ts';
const shared = 'src/pages/program.ts';
const edit = { app: clubWebApp.id, variants: ['field-quest'], before: 'Field notes', after: 'Trail notes', handling: 'own' } as const;

let dir: string;
let root: string;
let now: number;
let store: ReturnType<typeof openQueue>;
let engine: ReturnType<typeof batchEngine>;

const run = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const read = (path: string) => readFileSync(join(root, path), 'utf8');
function put(path: string, content: string) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}
function commit(path: string, content: string, message = 'Other work') {
  put(path, content);
  run('add', path);
  run('commit', '-qm', message);
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'batch-engine-'));
  root = join(dir, 'repo');
  mkdirSync(root);
  run('init', '-qb', 'main');
  run('config', 'user.name', 'Test');
  run('config', 'user.email', 'test@example.invalid');
  put(quest, "export const title = 'Field notes';\n");
  put(atlas, "export const title = 'Atlas';\n");
  put(shared, "export const heading = 'Session archive';\n");
  run('add', '-A');
  run('commit', '-qm', 'Initial');
  now = 1_000;
  store = openQueue(':memory:', () => now, 100);
  engine = batchEngine({ root, store: () => store, worktrees: join(dir, 'worktrees'), agentLeaseMs: 100 });
});

afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

test('Save text makes a candidate without touching main; Verify commits it once', async () => {
  const head = git.head(root);
  const batch = await engine.saveText(edit);
  expect(batch).toMatchObject({ status: 'candidate', scope: 'variant/club-web/field-quest', files: [quest], base: head });
  expect(read(quest)).toContain('Field notes');
  expect(git.head(root)).toBe(head);

  const verified = await engine.verify(batch, batch.candidate!);
  expect(verified.status).toBe('integrated');
  expect(read(quest)).toContain('Trail notes');
  expect(run('log', '-1', '--format=%B')).toContain(`Job: ${batch.id} r1\nScope: variant/club-web/field-quest`);
  expect(run('rev-parse', 'HEAD^')).toBe(head);

  // A second click returns the same commit.
  const again = await engine.verify(batch, batch.candidate!);
  expect(again.commit).toBe(verified.commit);
  expect(run('rev-list', '--count', 'HEAD')).toBe('2');
  expect(store.batches.ledger(batch.id).map(event => event.status))
    .toEqual(['queued', 'claimed', 'candidate', 'accepting', 'prepared', 'integrated']);
});

test('asynchronous checks do not integrate before they finish and rerun if main moves', async () => {
  let release!: () => void;
  let started!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  const checking = new Promise<void>(resolve => { started = resolve; });
  let calls = 0;
  engine = batchEngine({ root, store: () => store, worktrees: join(dir, 'worktrees'), checks: async () => {
    calls++;
    if (calls === 1) { started(); await waiting; }
    return null;
  } });
  const batch = await engine.saveText(edit);
  const result = engine.verify(batch, batch.candidate!);
  await checking;
  expect(store.batches.get(batch.id)?.status).toBe('accepting');
  expect(read(quest)).toContain('Field notes');
  commit(atlas, "export const title = 'Atlas 2';\n");
  release();
  expect((await result).status).toBe('integrated');
  expect(calls).toBe(2);
});

test('a check error records a failure and does not integrate', async () => {
  engine = batchEngine({ root, store: () => store, worktrees: join(dir, 'worktrees'), checks: async () => {
    throw new Error('test runner unavailable');
  } });
  const batch = await engine.saveText(edit);
  expect(await engine.verify(batch, batch.candidate!)).toMatchObject({ status: 'failed', reason: expect.stringContaining('test runner unavailable') });
  expect(read(quest)).toContain('Field notes');
});

test('an unrelated commit and an unrelated uncommitted edit do not block Verify', async () => {
  const batch = await engine.saveText(edit);
  commit(atlas, "export const title = 'Atlas 2';\n");
  const other = git.head(root);
  put(shared, "export const heading = 'Session archive (local)';\n");
  const verified = await engine.verify(batch, batch.candidate!);
  expect(verified.status).toBe('integrated');
  expect(run('rev-parse', 'HEAD^')).toBe(other);
  expect(read(shared)).toContain('(local)');
  expect(read(quest)).toContain('Trail notes');
});

test('a commit in the check scope makes the candidate stale; Apply again makes a new revision', async () => {
  const batch = await engine.saveText(edit);
  commit('src/club-web/variants/field-quest/field-quest.css', '.field-quest { color: red; }\n');
  const stale = await engine.verify(batch, batch.candidate!);
  expect(stale).toMatchObject({ status: 'stale' });
  expect(stale.reason).toContain('field-quest.css');
  expect(read(quest)).toContain('Field notes');

  const again = await engine.resubmit(stale);
  expect(again).toMatchObject({ status: 'candidate', revision: 2, base: git.head(root) });
  expect((await engine.verify(again, again.candidate!)).status).toBe('integrated');
  expect(read(quest)).toContain('Trail notes');
});

test('an uncommitted edit to the same file keeps the batch prepared until it is gone', async () => {
  const batch = await engine.saveText(edit);
  put(quest, "export const title = 'Field notes';\n// local\n");
  const held = await engine.verify(batch, batch.candidate!);
  expect(held.status).toBe('prepared');
  expect(held.reason).toMatch(/local changes/);
  expect(read(quest)).toContain('// local');

  run('checkout', '--', quest);
  expect((await engine.verify(batch, batch.candidate!)).status).toBe('integrated');
});

test('Verify after a crash between the git write and the record recovers the same commit', async () => {
  const batch = await engine.saveText(edit);
  store.batches.verify(batch, batch.candidate!, scopeOf(batch.scope).write);
  // Prepare, then the git write, then a crash: the record is missing.
  const prepared = git.prepare(root, {
    base: batch.base, candidate: batch.candidate!, files: batch.files, check: () => false, message: 'Crash test', ref: 'refs/review/test',
  });
  if (prepared.status !== 'prepared') throw new Error('expected prepared');
  store.batches.prepared(batch, prepared);
  expect(git.integrate(root, prepared.head, prepared.commit).status).toBe('integrated');

  const recovered = await engine.verify(batch, batch.candidate!);
  expect(recovered).toMatchObject({ status: 'integrated', commit: prepared.commit });
  expect(run('rev-list', '--count', 'HEAD')).toBe('2');
});

test('Reject leaves main unchanged; a candidate outside its scope is blocked', async () => {
  const head = git.head(root);
  const batch = await engine.saveText(edit);
  expect((await engine.reject(batch)).status).toBe('rejected');
  expect(git.head(root)).toBe(head);

  const job = store.batches.create({ kind: 'text', scope: 'variant/club-web/field-quest', base: head, input: edit });
  const { batch: claimed, token } = store.batches.claim(job, 'worker');
  const worktree = join(dir, 'outside');
  git.addWorktree(root, worktree, head);
  writeFileSync(join(worktree, atlas), "export const title = 'Changed';\n");
  const candidate = git.freeze(root, worktree, head, 'refs/review/test-outside', 'Outside');
  expect(store.batches.report(claimed, token, candidate, scopeOf(claimed.scope).write))
    .toMatchObject({ status: 'blocked', reason: expect.stringContaining(atlas) });
});

test('an expired claim returns to the queue, and the old token cannot report', () => {
  const job = store.batches.create({ kind: 'text', scope: 'shared', base: git.head(root), input: edit });
  const { token } = store.batches.claim(job, 'w1');
  now += 101;
  expect(store.batches.get(job.id)?.status).toBe('queued');
  const second = store.batches.claim(job, 'w2');
  expect(second.batch.attempt).toBe(2);
  expect(() => store.batches.report(job, token, { commit: 'c'.repeat(40), files: [shared] }, () => true)).toThrow(/inactive/);
});

test('an edit that cannot apply is refused before a batch exists', async () => {
  await expect(engine.saveText({ ...edit, before: 'Missing text' })).rejects.toThrow(/not a string literal/);
  expect(store.batches.list()).toEqual([]);
});

test('one Save text for two variants makes one batch with one scope over both variant files', async () => {
  commit(atlas, "export const title = 'Field notes';\n");
  const batch = await engine.saveText({ ...edit, variants: ['field-quest', 'pocket-atlas'] });
  expect(batch).toMatchObject({ status: 'candidate', scope: 'variant/club-web/field-quest+variant/club-web/pocket-atlas' });
  expect([...batch.files].sort()).toEqual([quest, atlas].sort());
  expect((await engine.verify(batch, batch.candidate!)).status).toBe('integrated');
  expect(read(quest)).toContain('Trail notes');
  expect(read(atlas)).toContain('Trail notes');
});

/** Sends one queued style request to the agent: one agent batch on the current head. */
function agentBatch(key = 'agent') {
  const request = store.submit({ ...variantOf(styleSubmission, { key }), baseCommit: git.head(root) });
  const [batch] = store.dispatch([{ scope: 'variant/club-web/field-quest', input: {
    app: clubWebApp.id, variants: ['field-quest'], kind: 'style', requests: [{ id: request.id, revision: request.revision }],
  } }], git.head(root));
  return { request, batch };
}

test('an agent changes files in its own worktree; the queue freezes them, and Verify commits them', async () => {
  const head = git.head(root);
  const { request, batch } = agentBatch();
  const work = await engine.claim(batch, 'test worker');
  expect(work).toMatchObject({ batch: { status: 'claimed', attempt: 1 }, requests: [{ id: request.id, status: 'sent' }] });
  expect(work.path).toBe(join(dir, 'worktrees', `${batch.id}-r1-a1`));
  expect(readFileSync(join(work.path, quest), 'utf8')).toContain('Field notes');
  expect(engine.workspace(batch)).toBe(work.path);

  writeFileSync(join(work.path, quest), "export const title = 'Field notes';\nexport const gap = '28px';\n");
  const reported = await engine.report(batch, work.token, 'Field Quest member card padding-top is 28px.');
  expect(reported).toMatchObject({ status: 'candidate', files: [quest], reason: 'Field Quest member card padding-top is 28px.' });
  expect(existsSync(work.path)).toBe(false);
  expect(git.head(root)).toBe(head);
  expect(read(quest)).not.toContain('gap');

  expect((await engine.verify(batch, reported.candidate!)).status).toBe('integrated');
  expect(read(quest)).toContain('gap');
  const message = run('log', '-1', '--format=%B');
  expect(message).toMatch(/^Review batch \(style, variant\/club-web\/field-quest\): 1 request for field-quest/);
  expect(message).toContain(`Review-Request: ${request.id} r1`);
});

test('an agent edit outside the write scope is blocked; Block records the reason', async () => {
  const { batch } = agentBatch();
  const work = await engine.claim(batch, 'test worker');
  writeFileSync(join(work.path, shared), "export const heading = 'Changed';\n");
  expect(await engine.report(batch, work.token, 'Changed the heading.')).toMatchObject({ status: 'blocked', reason: expect.stringContaining(shared) });

  const other = agentBatch('other').batch;
  const second = await engine.claim(other, 'test worker');
  expect(await engine.block(other, second.token, 'Needs a prop in src/ui/content.ts.'))
    .toMatchObject({ status: 'blocked', reason: 'Needs a prop in src/ui/content.ts.' });
  expect(existsSync(second.path)).toBe(false);
});

test('a late report after expiry and takeover is refused and leaves the new attempt alone', async () => {
  const { batch } = agentBatch();
  const late = await engine.claim(batch, 'w1');
  writeFileSync(join(late.path, quest), "export const title = 'Late';\n");
  now += 101;
  const current = await engine.claim(batch, 'w2');
  expect(current.path).toBe(join(dir, 'worktrees', `${batch.id}-r1-a2`));
  // The takeover removed the expired attempt's worktree.
  expect(existsSync(late.path)).toBe(false);
  await expect(engine.report(batch, late.token, 'Late.')).rejects.toThrow(/inactive/);
  expect(existsSync(current.path)).toBe(true);
  writeFileSync(join(current.path, quest), "export const title = 'Current';\n");
  expect(await engine.report(batch, current.token, 'Current.')).toMatchObject({ status: 'candidate', attempt: 2 });
});

test('Send again queues a new revision of an agent batch, unless one of its requests was edited', async () => {
  const { request, batch } = agentBatch();
  const work = await engine.claim(batch, 'test worker');
  await engine.block(batch, work.token, 'Not now.');
  expect(await engine.resubmit(batch)).toMatchObject({ status: 'queued', revision: 2, input: { requests: [{ id: request.id }] } });

  const next = { ...batch, revision: 2 };
  await engine.withdraw(next);
  store.submit({ ...variantOf(styleSubmission, { key: 'edited' }), baseCommit: git.head(root), replaces: { id: request.id, revision: 1 } });
  await expect(engine.resubmit(next)).rejects.toThrow(/edited/);
});

test('the queue applies a text batch itself; an agent cannot claim one', async () => {
  const job = store.batches.create({ kind: 'text', scope: 'variant/club-web/field-quest', base: git.head(root), input: edit });
  await expect(engine.claim(job, 'test worker')).rejects.toThrow(/text batch/);
  expect(store.batches.get(job.id)?.status).toBe('queued');
});

const styleEdit = (value: string, media = '') => ({
  id: 'color', updatedAt: '2026-12-04T10:00:00Z', variant: 'field-quest', rule: '.book-hero .intro', media,
  interaction: 'base' as const, property: 'color', value,
});

test('Save on the Edits row writes edits.css and the texts, and commits at once without a Compare', async () => {
  commit('src/club-web/variants/field-quest/mount.ts', "import './field-quest.css';\nexport const mount = 1;\n");
  commit('src/club-web/variants/field-quest/field-quest.css', '.field-quest { color: black; }\n');
  const head = run('rev-parse', 'HEAD');
  const saved = await engine.saveEdits({
    app: clubWebApp.id, variants: ['field-quest'], texts: [edit],
    styles: [styleEdit('#087d2f'), { ...styleEdit('1.2rem', '(max-width: 480px)'), id: 'size', property: 'font-size' }],
  });
  expect(saved).toMatchObject({ kind: 'edit', status: 'integrated', scope: 'variant/club-web/field-quest' });
  expect(run('rev-parse', 'HEAD^')).toBe(head);
  expect(read('src/club-web/variants/field-quest/edits.css')).toContain('.field-quest .book-hero .intro {\n    color: #087d2f');
  expect(read('src/club-web/variants/field-quest/edits.css')).toContain('@media (max-width: 480px)');
  expect(read('src/club-web/variants/field-quest/mount.ts')).toBe("import './field-quest.css';\nimport './edits.css';\nexport const mount = 1;\n");
  expect(read(quest)).toContain('Trail notes');
  expect(run('log', '-1', '--format=%s')).toBe('Review edits (field-quest): 2 style, 1 text');

  // A second Save replaces the value of the same rule and keeps one import.
  await engine.saveEdits({ app: clubWebApp.id, variants: ['field-quest'], texts: [], styles: [styleEdit('#0a5c24')] });
  const css = read('src/club-web/variants/field-quest/edits.css');
  expect(css.match(/color:/g)).toHaveLength(1);
  expect(css).toContain('#0a5c24');
  expect(read('src/club-web/variants/field-quest/mount.ts').match(/edits\.css/g)).toHaveLength(1);
});

test('a Save with a style outside its variants fails before the queue makes a batch or a worktree', async () => {
  const head = run('rev-parse', 'HEAD');
  await expect(engine.saveEdits({ app: clubWebApp.id, variants: ['field-quest'], texts: [], styles: [{ ...styleEdit('red'), variant: 'pocket-atlas' }] }))
    .rejects.toThrow(/pocket-atlas, which this save does not include/);
  await expect(engine.saveText({ ...edit, after: edit.before })).rejects.toThrow(/same as the old one/);
  expect(store.batches.list()).toEqual([]);
  expect(existsSync(join(dir, 'worktrees')) ? execFileSync('ls', [join(dir, 'worktrees')], { encoding: 'utf8' }) : '').toBe('');
  expect(run('rev-parse', 'HEAD')).toBe(head);
});

test('a variant without a root class gets its data-variant prefix; a failed save is replaced by the next one', async () => {
  commit('src/club-web/variants/pocket-atlas/mount.ts', "import './pocket-atlas.css';\n");
  commit('src/club-web/variants/pocket-atlas/pocket-atlas.css', '[data-variant="pocket-atlas"] main { color: black; }\n');
  const failing = batchEngine({ root, store: () => store, worktrees: join(dir, 'worktrees'), checks: () => 'Typecheck failed.' });
  const input = { app: clubWebApp.id, variants: ['pocket-atlas'] as [string], texts: [], styles: [{ ...styleEdit('red'), variant: 'pocket-atlas' }] };
  const failed = await failing.saveEdits(input);
  expect(failed).toMatchObject({ status: 'failed', reason: 'Typecheck failed.' });
  const saved = await engine.saveEdits(input);
  expect(saved.status).toBe('integrated');
  expect(store.batches.get(failed.id)?.status).toBe('withdrawn');
  expect(read('src/club-web/variants/pocket-atlas/edits.css')).toContain('[data-variant="pocket-atlas"] .book-hero .intro');
});
