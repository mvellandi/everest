// @vitest-environment happy-dom
// Story tests of the review board's queue flow: what a message does to the Model and which queue Commands it issues.
// Nothing runs: each test settles the Commands by hand with the message the Command would give
// (tests/unit/queue-commands.test.ts tests the Command bodies). The board's own Commands that only write the URL
// are settled with `Component.noop`.
import { expect, it } from '@effect/vitest';
import { Effect } from 'effect';
import { Command, Component } from 'effect/ui';
import { Story } from 'effect/ui/testing';
import { ReviewBoard } from '../../src/workspace/review/board.ts';
import { Message } from '../../src/workspace/review/board-message.ts';
import { appFor, readBoard } from '../../src/workspace/review/board-state.ts';
import type { LocalDraft } from '../../src/workspace/review/change-set.ts';
import { CloseCandidate, OpenCandidate, QueueCommand } from '../../src/workspace/review/queue/board-command.ts';
import type { BatchRecord, SubmittedChange, QueueView, RequestRecord } from '../../src/workspace/review/queue/protocol.ts';
import { baseCommit, styleSubmission } from '../support/queue-fixtures.ts';

const props = {
  base: 'http://localhost:5173/', initial: readBoard(new URL('http://localhost:5173/review/?app=club-web')), changes: [], openedCommit: null,
};
/** A style draft as the board stores it: it names the commit it was made on. */
const draft: SubmittedChange = { ...styleSubmission.changes[0], sourceCommit: baseCommit };
const request: RequestRecord = { id: 'request-1', revision: 1, submission: { ...styleSubmission, changes: [draft] }, status: 'sent' };
const ref = { id: 'batch-1', revision: 1 };
const candidate = 'd'.repeat(40);
const agentBatch = (status: BatchRecord['status']): BatchRecord => ({
  ...ref, seq: 1, status, at: 1, attempt: 1, owner: null, expiresAt: null, candidate, files: ['src/club-web/variants/field-quest/edits.css'],
  head: null, commit: null, reason: null, scope: 'variant/club-web/field-quest', base: baseCommit,
  kind: 'agent', input: { app: 'club-web', variants: ['field-quest'], kind: 'style', requests: [{ id: request.id, revision: 1 }] },
});
const view = (requests: RequestRecord[] = [], batches: BatchRecord[] = []): QueueView => ({ commit: baseCommit, requests, batches, agents: null });
const updated = (queue: QueueView, place: 'sync' | 'changes' | 'save', status = '') =>
  Message.QueueUpdated({ queue, status, place, tone: 'success', cleanupFailed: false });

type Cursor = ReturnType<typeof Story.start<typeof ReviewBoard>>;
type BoardMessage = Component.Message<typeof ReviewBoard>;

/** A pending Command of the board, typed so that a step can settle it with the message its body gives. */
const issued = (entry: Cursor['pending'][number]) =>
  entry.command as Command.Issued<BoardMessage | Component.Noop, never, BoardMessage | Component.Noop, 'Effect'>;

/** Settles the Commands that write the board's URL. They give no message. */
function shareUrl(s: Cursor) {
  for (let entry = s.pending.find(p => p.command.name === 'ShareBoardState'); entry; entry = s.pending.find(p => p.command.name === 'ShareBoardState')) {
    s.resolve(issued(entry), Component.noop);
  }
  return s;
}

/** The queue action of the oldest pending QueueCommand. */
const queueAction = (s: Cursor) =>
  (s.pending.find(p => p.command.name === QueueCommand.key)?.command.args as { readonly action: unknown } | undefined)?.action;

/** The board after it opened and read the queue. `given` replaces what `init` produced, its Commands included. */
const opened = (s: Cursor, queue: QueueView, changes: readonly LocalDraft[] = []) =>
  s.given(model => ({ ...model, changes, queue, viewedCommit: queue.commit }));

it.effect('opening reads the queue and writes the URL', () =>
  Effect.gen(function*() {
    const s = yield* Story.make(ReviewBoard, props);
    expect(s.pending.map(p => p.command.name)).toEqual(['ShareBoardState', QueueCommand.key]);
    expect(queueAction(s)).toEqual({ type: 'history' });
    shareUrl(s).resolve(QueueCommand, updated(view([request]), 'sync'));
    expect(s.model.queue?.requests).toEqual([request]);
    expect(s.model.viewedCommit).toBe(baseCommit);
    s.expectNone();
  }));

it.effect('Send submits the drafts on the queue\'s commit; the answer ends the busy state and shows the status', () =>
  Effect.gen(function*() {
    const s = opened(yield* Story.make(ReviewBoard, props), view(), [draft]);
    s.send(Message.SendDrafts({ ids: [draft.id] }));
    expect(s.model.queueBusy).toBe(true);
    expect(s.model.status).toBe('Submitting request…');
    expect(queueAction(s)).toMatchObject({ type: 'submit', baseCommit, sets: [{ existing: null, changes: [{ id: draft.id, sourceCommit: baseCommit }] }] });

    s.resolve(QueueCommand, updated(view([request]), 'changes', 'Sent to the agent.'));
    expect(s.model.queueBusy).toBe(false);
    expect(s.model.status).toEqual({ tone: 'success', text: 'Sent to the agent.' });
    // A sent draft stays with its request until the request closes.
    expect(s.model.changes.map(change => change.id)).toEqual([draft.id]);
    s.send(Message.QueueChanged()).resolve(QueueCommand, updated(view([{ ...request, status: 'withdrawn' }]), 'sync'));
    expect(s.model.changes).toEqual([]);
  }));

it.effect('a draft without a source commit is not sent, and the status says why', () =>
  Effect.gen(function*() {
    const { sourceCommit: _sourceCommit, ...unpinned } = draft;
    const s = opened(yield* Story.make(ReviewBoard, props), view(), [unpinned]);
    s.send(Message.SendDrafts({ ids: [draft.id] })).expectNone();
    expect(s.model.queueBusy).toBe(false);
    expect(s.model.status).toBe('A change has no source commit. Select its element again, then submit.');
  }));

it.effect('a refusal shows in the place of the action: an error status after Send, the sync error after a refresh', () =>
  Effect.gen(function*() {
    const s = opened(yield* Story.make(ReviewBoard, props), view(), [draft]);
    s.send(Message.SendDrafts({ ids: [draft.id] }))
      .resolve(QueueCommand, Message.QueueFailed({ place: 'changes', status: 'The checkout does not include the draft\'s source commit.' }));
    expect(s.model.queueBusy).toBe(false);
    expect(s.model.status).toEqual({ tone: 'error', text: 'The checkout does not include the draft\'s source commit.' });
    expect(s.model.changes.map(change => change.id)).toEqual([draft.id]);

    s.send(Message.QueueChanged()).resolve(QueueCommand, Message.QueueFailed({ place: 'sync', status: 'The local queue is unavailable.' }));
    expect(s.model.syncError).toBe('The local queue is unavailable.');
    expect(s.model.status).toEqual({ tone: 'error', text: 'The checkout does not include the draft\'s source commit.' });
  }));

it.effect('Compare opens the candidate preview; a failure shows in the comparison; Close stops the preview', () =>
  Effect.gen(function*() {
    const s = opened(yield* Story.make(ReviewBoard, props), view([request], [agentBatch('candidate')]));
    shareUrl(s.send(Message.CompareBatch({ ref, candidate, variant: 'field-quest' })));
    expect(s.model.compare).toMatchObject({ ref, candidate, variant: 'field-quest', path: null, error: null });
    s.resolve(OpenCandidate.make({ ref }), Message.CompareFailed({ ref, error: 'The candidate preview did not start.' }));
    expect(s.model.compare?.error).toBe('The candidate preview did not start.');

    shareUrl(s.send(Message.CompareBatch({ ref, candidate, variant: 'field-quest' })))
      .resolve(OpenCandidate, Message.CompareOpened({ ref, candidate, path: '/__candidate/batch-1/' }));
    expect(s.model.compare).toMatchObject({ path: '/__candidate/batch-1/', error: null });

    s.send(Message.CompareClosed()).resolve(CloseCandidate, Component.noop);
    expect(s.model.compare).toBeNull();
  }));

it.effect('Verify names the candidate; when the batch is integrated, the comparison ends and the preview stops', () =>
  Effect.gen(function*() {
    const s = opened(yield* Story.make(ReviewBoard, props), view([request], [agentBatch('candidate')]));
    shareUrl(s.send(Message.CompareBatch({ ref, candidate, variant: 'field-quest' })))
      .resolve(OpenCandidate, Message.CompareOpened({ ref, candidate, path: '/__candidate/batch-1/' }));

    s.send(Message.BatchAction({ action: 'verify', ref, candidate }));
    expect(s.model.accepting).toEqual([ref.id]);
    expect(queueAction(s)).toEqual({ type: 'verifyBatch', ref, candidate });

    s.resolve(QueueCommand, updated(view([request], [{ ...agentBatch('integrated'), commit: 'c'.repeat(40) }]), 'changes', 'Committed (ccccccc).'));
    expect(s.model.compare).toBeNull();
    expect(s.model.accepting).toEqual([]);
    expect(s.model.changes).toEqual([]);
    s.expectHas(CloseCandidate);
    s.resolve(CloseCandidate, Component.noop);
    // The committed row shows its done state, then leaves.
    const finished = s.pending.find(p => p.command.name === 'FinishReviewRow');
    expect(finished?.command.args).toEqual({ key: ref.id });
    s.resolve(issued(finished!), Message.RowFinished({ key: ref.id }));
    expect(s.model.finished).toEqual([]);
  }));

it.effect('Reveal selects the recorded instance, also of a change for every instance, in the app of the change', () =>
  Effect.gen(function*() {
    const s = opened(yield* Story.make(ReviewBoard, props), view());
    // A change for every member card: its selector matches every card, so Reveal asks for the card that was selected.
    const every: LocalDraft = { ...draft, scope: { ...draft.scope, instances: 'all' }, element: { ...draft.element, selector: '[data-review-id="member-card"]' } };
    shareUrl(s.send(Message.Reveal({ change: every })));
    expect(s.model.request).toMatchObject({ selector: '[data-review-id="member-card"][data-review-key="mina-rao"]', scope: { instances: 'all' } });

    // A pin on the Map can reveal a change of the other app.
    const variant = appFor('twitter').groups[0]!.id;
    shareUrl(s.send(Message.Reveal({ change: { ...draft, app: 'twitter', variant, path: '/', routeId: null } })));
    expect(s.model.app).toBe('twitter');
    expect(s.model.request).toMatchObject({ variant });
    s.expectNone();
  }));
