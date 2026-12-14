// The queue service over HTTP: requests are intake only. Send to agent puts the queued requests into agent
// batches, one per kind and write scope. The batch engine is a stub here: no git, no agent, no model.
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { queuePath, type AgentChoices, type BatchRecord, type Operation, type QueueView, type RequestRecord, type Submission } from '../../src/workspace/review/queue/protocol.ts';
import { queueService } from '../../src/workspace/review/queue/service.ts';
import { QueueRequestError, ReviewQueue } from '../../src/workspace/review/queue/client.ts';
import { Effect } from 'effect';
import { openQueue } from '../../src/workspace/review/queue/store.ts';
import { baseCommit, styleSubmission as submission, variantOf } from '../support/queue-fixtures.ts';

const testedCommit = 'b'.repeat(40);
const unused = () => { throw new Error('Not used in this test.'); };
let dir: string;
let commit: string;
let ancestors: string[];
let events: string[];
let services: { server: Server; queue: ReturnType<typeof openQueue> }[];
type Client = Awaited<ReturnType<typeof start>>;

async function start(agents: AgentChoices | null = null) {
  const queue = openQueue(join(dir, 'queue.sqlite'));
  const handle = queueService({
    store: () => queue, commit: () => commit, includes: tested => tested === commit || ancestors.includes(tested), loadRegistry: async () => ({ checkPreview: () => {}, checkVariants: () => {} }),
    batches: {
      planText: unused, saveText: unused, saveEdits: unused, verify: unused, reject: unused, resubmit: async ref => queue.batches.resubmit(ref, commit), claim: unused, report: unused, block: unused,
      workspace: () => null, withdraw: async ref => queue.batches.withdraw(ref),
    },
    changed: () => events.push('changed'), dispatch: count => events.push('dispatch ' + count), agents: () => agents,
  });
  const server = createServer((req, res) => handle(req, res, () => { res.writeHead(404).end(); }));
  services.push({ server, queue });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  const post = (body: Operation, headers: Record<string, string> = {}) => fetch(address + queuePath, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-review-queue': '1', ...headers }, body: JSON.stringify(body),
  });
  return { post, address };
}

async function stop() {
  const active = services.splice(0);
  await Promise.all(active.map(async ({ server, queue }) => {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    queue.close();
  }));
}

async function submit(client: Client, value: Submission = submission): Promise<RequestRecord> {
  const res = await client.post({ type: 'submit', submission: value });
  expect(res.status).toBe(200);
  return res.json();
}

const history = async (client: Client): Promise<QueueView> => (await client.post({ type: 'history' })).json();

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'btc-review-'));
  commit = baseCommit;
  ancestors = [];
  events = [];
  services = [];
});

afterEach(async () => {
  await stop();
  rmSync(dir, { recursive: true, force: true });
});

test('a retried submit returns the same request across independent database connections', async () => {
  const one = await start();
  const two = await start();
  const [a, b] = await Promise.all([submit(one), submit(two)]);
  expect(a).toEqual(b);
  expect(a.status).toBe('queued');
  const changed = await two.post({ type: 'submit', submission: { ...submission, authorization: 'direct' } });
  expect(changed.status).toBe(409);
});

test('Send to agent makes one batch per request, once, and skips proposals; the webhook session names its agent session', async () => {
  const client = await start();
  const style = await submit(client);
  const note = await submit(client, variantOf(submission, { key: 'note', note: 'Make it lighter.' }));
  const atlas = await submit(client, variantOf(submission, { key: 'atlas-note', variant: 'pocket-atlas', note: 'An idea.' }));
  const proposed = await submit(client, { ...variantOf(submission, { key: 'proposed', variant: 'reading-room' }), authorization: 'proposal' });
  expect(proposed.status).toBe('proposed');
  events = [];

  expect(await (await client.post({ type: 'dispatch' })).json()).toEqual({ requests: 3, batches: 3 });
  expect((await client.post({ type: 'dispatch' })).status).toBe(409);
  expect(events).toEqual(['dispatch 3', 'changed']);

  const view = await history(client);
  const of = (id: string) => view.batches.find(batch => batch.kind === 'agent' && batch.input.requests[0].id === id)!;
  expect(of(style.id)).toMatchObject({ kind: 'agent', status: 'queued', base: baseCommit, scope: 'variant/club-web/field-quest',
    input: { app: 'club-web', variants: ['field-quest'], kind: 'style', requests: [{ id: style.id, revision: 1 }] } });
  expect(of(note.id).input).toMatchObject({ kind: 'note' });
  expect(of(atlas.id).scope).toBe('variant/club-web/pocket-atlas');
  expect(view.requests.find(request => request.id === proposed.id)?.status).toBe('proposed');
  expect(view.requests.filter(request => request.status === 'sent')).toHaveLength(3);

  // list shows the queued agent batches with their requests, for the webhook task.
  const listed = await (await client.post({ type: 'list' })).json() as { batch: BatchRecord; requests: RequestRecord[] }[];
  expect(listed.map(entry => entry.requests[0].id).sort()).toEqual([style.id, note.id, atlas.id].sort());
});

test('the typed client decodes each answer of the service, and turns a refusal into a QueueRequestError', async () => {
  const client = await start();
  const send = <O extends Operation>(operation: O) => Effect.runPromise(Effect.gen(function*() {
    const queue = yield* ReviewQueue;
    return yield* queue.send(operation);
  }).pipe(Effect.provide(ReviewQueue.layer(client.address))));

  const request = await send({ type: 'submit', submission });
  expect(request.status).toBe('queued');
  const idea = await send({ type: 'submit', submission: variantOf(submission, { key: 'idea', note: 'An idea.' }) });
  expect((await send({ type: 'withdraw', ref: idea })).status).toBe('withdrawn');
  expect(await send({ type: 'dispatch' })).toEqual({ requests: 1, batches: 1 });
  const [listed] = await send({ type: 'list' });
  expect(listed.requests[0].id).toBe(request.id);
  const view = await send({ type: 'history' });
  expect(view.batches.map(batch => batch.input.app)).toEqual(['club-web']);
  expect((await send({ type: 'withdrawBatch', ref: listed.batch })).status).toBe('withdrawn');

  const refused = await Effect.runPromise(Effect.gen(function*() {
    const queue = yield* ReviewQueue;
    return yield* Effect.flip(queue.send({ type: 'dispatch' }));
  }).pipe(Effect.provide(ReviewQueue.layer(client.address))));
  expect(refused).toBeInstanceOf(QueueRequestError);
  expect(refused.message).toBe('No request is waiting for the agent.');
});

test('a text request may change shared files; a shared change request has the shared scope', async () => {
  const client = await start();
  await submit(client, { ...submission, key: 'text', changes: submission.changes.map(change => ({
    ...change, style: null, text: { before: 'Mina Rao', after: 'Mina R.' },
  })) });
  await submit(client, { ...variantOf(submission, { key: 'shared', note: 'Add a prop.' }), scope: 'shared' });
  await client.post({ type: 'dispatch' });
  expect((await history(client)).batches.map(batch => batch.scope).sort()).toEqual(['shared', 'shared+variant/club-web/field-quest']);
  // A shared request is a note.
  expect((await client.post({ type: 'submit', submission: { ...submission, key: 'shared-style', scope: 'shared' } })).status).toBe(400);
});

test('Send again on an agent batch calls the agent webhook', async () => {
  const client = await start();
  await submit(client);
  await client.post({ type: 'dispatch' });
  const [batch] = (await history(client)).batches;
  await client.post({ type: 'withdrawBatch', ref: batch });
  events = [];
  expect(await (await client.post({ type: 'resubmitBatch', ref: batch })).json()).toMatchObject({ kind: 'agent', revision: 2, status: 'queued' });
  expect(events).toEqual(['dispatch 1', 'changed']);
});

test('a request has one kind of change', async () => {
  const client = await start();
  const note = variantOf(submission, { key: 'n', note: 'Lighter.' }).changes[0];
  const mixed = { ...submission, key: 'mixed', changes: [...submission.changes, { ...note, id: 'note' }] };
  const res = await client.post({ type: 'submit', submission: mixed });
  expect(res.status).toBe(400);
  expect(await res.json()).toMatchObject({ error: 'A request has one kind of change: text, style, or note.' });
});

test('a sent request cannot be withdrawn or replaced while its batch is open', async () => {
  const client = await start();
  const first = await submit(client);
  await client.post({ type: 'dispatch' });
  expect((await client.post({ type: 'withdraw', ref: first })).status).toBe(409);
  const edited = {
    ...submission, key: 'edited', replaces: { id: first.id, revision: first.revision },
    changes: submission.changes.map(change => ({ ...change, style: { ...change.style!, after: '32px' } })),
  };
  const refused = await client.post({ type: 'submit', submission: edited });
  expect(refused.status).toBe(409);
  expect(await refused.json()).toMatchObject({ error: 'Its batch is open. Withdraw the batch first.' });

  const [batch] = (await history(client)).batches;
  expect((await client.post({ type: 'withdrawBatch', ref: batch })).status).toBe(200);
  expect(await submit(client, edited)).toMatchObject({ id: first.id, revision: 2, status: 'queued' });
  expect((await history(client)).requests.find(request => request.revision === 1)?.status).toBe('superseded');
});

test('a queued request can be withdrawn; a proposal needs authorization first', async () => {
  const client = await start();
  const proposal = await submit(client, { ...submission, authorization: 'proposal' });
  expect((await client.post({ type: 'dispatch' })).status).toBe(409);
  const request = await submit(client, {
    ...submission, key: 'authorized', authorization: 'direct', replaces: { id: proposal.id, revision: proposal.revision },
  });
  expect(request).toMatchObject({ id: proposal.id, revision: 2, status: 'queued' });
  expect(await (await client.post({ type: 'withdraw', ref: request })).json()).toMatchObject({ status: 'withdrawn' });
  expect((await client.post({ type: 'dispatch' })).status).toBe(409);
});

test('the queue view names the agent of each request kind, from the dev server\'s agents.json', async () => {
  const agent = (model: string, procedure: 'quick' | 'full') => ({ provider: 'claudeAgent', model, options: { effort: 'low' }, procedure });
  const agents = { text: agent('claude-haiku-5-5', 'quick'), style: agent('claude-haiku-5-5', 'quick'), note: agent('claude-opus-5-5', 'full') } as const;
  const client = await start(agents);
  const view = await Effect.runPromise(Effect.gen(function*() {
    const queue = yield* ReviewQueue;
    return yield* queue.send({ type: 'history' });
  }).pipe(Effect.provide(ReviewQueue.layer(client.address))));
  expect(view.agents).toEqual(agents);
});

test('a request status from before agent batches reads as closed', async () => {
  const client = await start();
  const request = await submit(client);
  const db = new DatabaseSync(join(dir, 'queue.sqlite'));
  db.prepare("INSERT INTO transitions (id, revision, status, at) VALUES (?, 1, 'verified', 2000)").run(request.id);
  db.close();
  expect((await history(client)).requests).toMatchObject([{ id: request.id, status: 'closed' }]);
});

test('a stored row that is not valid stops the read with status 500 and names the row', async () => {
  const client = await start();
  const request = await submit(client);
  const db = new DatabaseSync(join(dir, 'queue.sqlite'));
  const broken = JSON.stringify({ ...submission, variant: '' });
  db.prepare('UPDATE revisions SET submission = ? WHERE id = ?').run(broken, request.id);
  db.close();

  for (const body of [{ type: 'history' }, { type: 'withdraw', ref: { id: request.id, revision: 1 } }] as const) {
    const res = await client.post(body);
    expect(res.status).toBe(500);
    expect((await res.json()).error).toMatch(new RegExp(`^The stored request ${request.id} revision 1 is not valid: `));
  }

  const repaired = new DatabaseSync(join(dir, 'queue.sqlite'));
  repaired.prepare("INSERT INTO batch_revisions (id, revision, kind, scope, base, input) VALUES ('batch-1', 1, 'text', 'shared', ?, '{}')")
    .run(baseCommit);
  repaired.prepare("INSERT INTO batch_events (id, revision, status, at, attempt, files) VALUES ('batch-1', 1, 'queued', 1, 0, '[]')").run();
  repaired.prepare('UPDATE revisions SET submission = ? WHERE id = ?').run(JSON.stringify(submission), request.id);
  repaired.close();
  const res = await client.post({ type: 'history' });
  expect(res.status).toBe(500);
  expect((await res.json()).error).toMatch(/^The stored batch batch-1 revision 1 is not valid: /);
});

test('rejects invalid snapshots and cross-origin requests', async () => {
  const client = await start();
  expect((await client.post({ type: 'submit', submission }, { origin: 'https://other.example' })).status).toBe(403);
  expect((await client.post({ type: 'submit', submission }, { 'sec-fetch-site': 'same-site' })).status).toBe(403);
  expect((await client.post({ type: 'submit', submission: { ...submission, changes: [] } })).status).toBe(400);
  expect((await client.post({ type: 'submit', submission: { ...submission, baseCommit: testedCommit } })).status).toBe(409);
  expect(await history(client)).toEqual({ commit: baseCommit, requests: [], batches: [], agents: null });
});

test('a draft recorded on an earlier commit of the checkout can be submitted', async () => {
  const client = await start();
  const earlier = 'd'.repeat(40);
  const input = { ...submission, key: 'earlier-draft', changes: submission.changes.map(change => ({ ...change, sourceCommit: earlier })) };
  const refused = await client.post({ type: 'submit', submission: input });
  expect(refused.status).toBe(409);
  expect(await refused.json()).toMatchObject({ error: expect.stringContaining('does not include') });
  ancestors = [earlier];
  expect(await submit(client, input)).toMatchObject({ status: 'queued', submission: { baseCommit } });
});
