// The board's queue Commands, run through their Layers over a fake queue (tests/support/fake-queue.ts): the
// operations each Command sends, in order, and the message it gives the board. No server, no browser.
import { expect, it } from '@effect/vitest';
import { Effect, Layer } from 'effect';
import { afterEach, beforeEach, describe, vi } from 'vitest';
import type { LocalDraft } from '../../src/workspace/review/change-set.ts';
import { CloseCandidate, OpenCandidate, PlanText, QueueCommand, queueCommands } from '../../src/workspace/review/queue/board-command.ts';
import type { BatchRecord, SubmittedChange, QueueView, RequestRecord } from '../../src/workspace/review/queue/protocol.ts';
import { fakeQueue } from '../support/fake-queue.ts';
import { baseCommit, styleSubmission } from '../support/queue-fixtures.ts';
import { clubWebApp } from '../../src/workspace/apps.ts';

/** A draft as the board sends it: a submitted draft names the commit it was made on. */
const draft: SubmittedChange = { ...styleSubmission.changes[0], sourceCommit: baseCommit };
const edited: SubmittedChange = { ...draft, updatedAt: '2026-12-02T10:00:00Z', style: { ...draft.style!, after: '32px' } };
const submission = { ...styleSubmission, changes: [draft] };
const request: RequestRecord = { id: 'request-1', revision: 1, submission, status: 'queued' };
/** Where the board keeps its drafts (`change-set.ts`). */
const draftsKey = 'review-board:changes';
const view = (requests: RequestRecord[] = [], batches: BatchRecord[] = []): QueueView => ({ commit: baseCommit, requests, batches, agents: null });
const editBatch = (status: BatchRecord['status'], reason: string | null = null): BatchRecord => ({
  seq: 1, id: 'batch-1', revision: 1, status, at: 1, attempt: 1, owner: null, expiresAt: null, candidate: null, files: [],
  head: null, commit: status === 'integrated' ? 'c'.repeat(40) : null, reason, scope: 'variant/club-web/field-quest', base: baseCommit,
  kind: 'edit', input: { app: clubWebApp.id, variants: ['field-quest'], styles: [], texts: [] },
});
const ref = { id: 'batch-1', revision: 1 };

const commands = (queue: ReturnType<typeof fakeQueue>) => queueCommands.pipe(Layer.provide(queue.layer));

/** Runs one Command's body over the fake queue, as the board's runtime would. */
const run = <A, E>(command: { readonly effect: Effect.Effect<A, E, Layer.Success<ReturnType<typeof commands>>> }, queue: ReturnType<typeof fakeQueue>) =>
  command.effect.pipe(Effect.provide(commands(queue)));

/** The board keeps its drafts in localStorage. Node has none: this one is a Map. */
let storage: Map<string, string>;
beforeEach(() => {
  storage = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, value); },
  });
});
afterEach(() => { vi.unstubAllGlobals(); });
const storedDrafts = () => JSON.parse(storage.get(draftsKey) ?? '[]') as LocalDraft[];

describe('QueueCommand', () => {
  it.effect('Send submits one request per variant with a content key, sends it to the agent, and reads the queue', () =>
    Effect.gen(function*() {
      const queue = fakeQueue({ submit: ({ submission }) => ({ ...request, submission }), dispatch: () => ({ requests: 1, batches: 1 }), history: () => view([request]) });
      const action = { type: 'submit', baseCommit, sets: [{ changes: [draft], existing: null }] } as const;
      const message = yield* run(QueueCommand.make({ action }), queue);
      expect(queue.types()).toEqual(['submit', 'dispatch', 'history']);
      expect(message).toMatchObject({ _tag: 'QueueUpdated', status: 'Sent to the agent.', place: 'changes', tone: 'success', cleanupFailed: false });
      const [first] = queue.sent;
      expect(first.type === 'submit' && first.submission).toMatchObject({ authorization: 'reviewer', app: clubWebApp.id, variant: 'field-quest', key: expect.stringMatching(/^[a-f0-9]{64}$/) });

      // The same drafts give the same key, so the queue returns the same request when the board sends again.
      const again = fakeQueue({ submit: ({ submission }) => ({ ...request, submission }), dispatch: () => ({ requests: 0, batches: 0 }), history: () => view([request]) });
      yield* run(QueueCommand.make({ action }), again);
      expect(again.sent[0]).toEqual(first);
    }));

  it.effect('Send keeps an unchanged request, and an edited draft replaces its request', () =>
    Effect.gen(function*() {
      const queue = fakeQueue({ submit: ({ submission }) => ({ ...request, submission }), dispatch: () => ({ requests: 1, batches: 1 }), history: () => view() });
      const message = yield* run(QueueCommand.make({ action: { type: 'submit', baseCommit, sets: [
        { changes: [draft], existing: request },
        { changes: [edited], existing: { ...request, id: 'request-2' } },
      ] } }), queue);
      expect(queue.types()).toEqual(['submit', 'submit', 'dispatch', 'history']);
      const [kept, replaced] = queue.sent.flatMap(operation => operation.type === 'submit' ? [operation.submission] : []);
      expect(kept).toEqual(submission);
      expect(replaced).toMatchObject({ replaces: { id: 'request-2', revision: 1 }, changes: [edited] });
      expect(message).toMatchObject({ _tag: 'QueueUpdated', status: 'Sent 2 requests to the agent.' });
    }));

  it.effect('a refusal stops the action and gives the queue\'s message in the place of the action', () =>
    Effect.gen(function*() {
      const queue = fakeQueue({ submit: () => 'The checkout does not include the draft\'s source commit.' });
      const message = yield* run(QueueCommand.make({ action: { type: 'submit', baseCommit, sets: [{ changes: [draft], existing: null }] } }), queue);
      expect(queue.types()).toEqual(['submit']);
      expect(message).toEqual(expect.objectContaining({ _tag: 'QueueFailed', place: 'changes', status: 'The checkout does not include the draft\'s source commit.' }));

      const empty = fakeQueue({});
      const failed = yield* run(QueueCommand.make({ action: { type: 'history' } }), empty);
      expect(failed).toMatchObject({ _tag: 'QueueFailed', place: 'sync', status: 'The fake queue has no answer to history.' });
    }));

  it.effect('Save on the Edits row reports the batch result in the Save place, with its tone', () =>
    Effect.gen(function*() {
      const saved = fakeQueue({ saveEdits: () => editBatch('integrated'), history: () => view([], [editBatch('integrated')]) });
      const input = { app: clubWebApp.id, variants: ['field-quest'] as const, styles: [], texts: [] };
      expect(yield* run(QueueCommand.make({ action: { type: 'saveEdits', input } }), saved))
        .toMatchObject({ _tag: 'QueueUpdated', place: 'save', tone: 'success', status: 'Edits saved (ccccccc).' });

      const failed = fakeQueue({ saveEdits: () => editBatch('failed', 'The build failed.'), history: () => view() });
      expect(yield* run(QueueCommand.make({ action: { type: 'saveEdits', input } }), failed))
        .toMatchObject({ _tag: 'QueueUpdated', place: 'save', tone: 'error', status: 'Save failed: The build failed.' });
    }));

  it.effect('Verify names the candidate the reviewer saw; Withdraw does not', () =>
    Effect.gen(function*() {
      const candidate = 'd'.repeat(40);
      const queue = fakeQueue({ verifyBatch: () => editBatch('integrated'), withdrawBatch: () => editBatch('withdrawn'), history: () => view() });
      yield* run(QueueCommand.make({ action: { type: 'verifyBatch', ref, candidate } }), queue);
      yield* run(QueueCommand.make({ action: { type: 'withdrawBatch', ref, candidate: null } }), queue);
      expect(queue.sent).toEqual([
        { type: 'verifyBatch', ref, candidate }, { type: 'history' },
        { type: 'withdrawBatch', ref }, { type: 'history' },
      ]);
    }));

  it.effect('after an action, drafts of closed requests leave the browser storage; a storage failure is reported', () =>
    Effect.gen(function*() {
      storage.set(draftsKey, JSON.stringify([draft, { ...draft, id: 'other' }]));
      const queue = fakeQueue({ withdraw: () => ({ ...request, status: 'withdrawn' }), history: () => view([{ ...request, status: 'withdrawn' }]) });
      const action = { type: 'withdraw', ref: { id: request.id, revision: 1 } } as const;
      expect(yield* run(QueueCommand.make({ action }), queue))
        .toMatchObject({ _tag: 'QueueUpdated', status: 'Request withdrawn. It is in History.', cleanupFailed: false });
      expect(storedDrafts().map(change => change.id)).toEqual(['other']);

      storage.clear();
      storage.set(draftsKey, JSON.stringify([draft]));
      vi.stubGlobal('localStorage', { getItem: () => storage.get(draftsKey) ?? null, setItem: () => { throw new Error('Quota exceeded.'); } });
      expect(yield* run(QueueCommand.make({ action }), queue)).toMatchObject({ _tag: 'QueueUpdated', cleanupFailed: true });
    }));
});

describe('the other queue Commands', () => {
  it.effect('PlanText gives the ways to save a text, or the refusal as the row\'s error', () =>
    Effect.gen(function*() {
      const option = { handling: 'own', files: ['src/club-web/variants/field-quest/copy.ts'], variants: ['field-quest'], reason: null } as const;
      const args = { key: 'row-1', app: clubWebApp.id, variants: ['field-quest'] as const, before: 'Field notes' };
      const planned = fakeQueue({ planText: () => [option] });
      expect(yield* run(PlanText.make(args), planned)).toMatchObject({ _tag: 'TextPlanned', key: 'row-1', options: [option], error: null });
      expect(planned.sent).toEqual([{ type: 'planText', app: clubWebApp.id, variants: ['field-quest'], before: 'Field notes' }]);

      const refused = fakeQueue({ planText: () => 'The text is not in the variant.' });
      expect(yield* run(PlanText.make(args), refused)).toMatchObject({ _tag: 'TextPlanned', options: [], error: 'The text is not in the variant.' });
    }));

  it.effect('OpenCandidate gives the preview path, or the refusal; CloseCandidate ignores a refusal', () =>
    Effect.gen(function*() {
      const opened = fakeQueue({ openCandidate: () => ({ ...ref, candidate: null, path: '/__candidate/batch-1/' }) });
      expect(yield* run(OpenCandidate.make({ ref }), opened)).toMatchObject({ _tag: 'CompareOpened', ref, candidate: null, path: '/__candidate/batch-1/' });

      const refused = fakeQueue({ openCandidate: () => 'The batch is queued.', closeCandidate: () => 'No candidate preview runs.' });
      expect(yield* run(OpenCandidate.make({ ref }), refused)).toMatchObject({ _tag: 'CompareFailed', ref, error: 'The batch is queued.' });
      yield* run(CloseCandidate.make({}), refused);
      expect(refused.types()).toEqual(['openCandidate', 'closeCandidate']);
    }));
});
