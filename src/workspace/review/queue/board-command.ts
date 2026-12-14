import { Command } from 'effect/ui';
import { Effect, Layer, Schema } from 'effect';
import { AppId } from '../../apps';
import { Message } from '../board-message';
import { loadChanges, saveChanges, type LocalDraft, type State } from '../change-set';
import { ReviewQueue } from './client';
import { BatchRecord, Commit, SubmittedChange, EditInput, QueueView, Reference, RequestRecord, type Submission } from './protocol';

const Action = Schema.Union([
  Schema.Struct({ type: Schema.Literal('history') }),
  Schema.Struct({ type: Schema.Literal('sync') }),
  Schema.Struct({
    type: Schema.Literal('submit'), baseCommit: Commit,
    /** One change set per variant. */
    sets: Schema.Array(Schema.Struct({ changes: Schema.Array(SubmittedChange), existing: Schema.NullOr(RequestRecord) })),
  }),
  Schema.Struct({ type: Schema.Literal('authorize'), request: RequestRecord }),
  Schema.Struct({ type: Schema.Literal('withdraw'), ref: Reference }),
  /** Save on the Edits row: the queue writes and commits the reviewer's edits. */
  Schema.Struct({ type: Schema.Literal('saveEdits'), input: EditInput }),
  /** Request shared change: a note request in the shared scope, for a variant batch that is blocked on a shared file. */
  Schema.Struct({ type: Schema.Literal('shared'), baseCommit: Commit, request: RequestRecord, reason: Schema.String }),
  Schema.Struct({ type: Schema.Literals(['verifyBatch', 'rejectBatch', 'withdrawBatch', 'resubmitBatch']), ref: Reference, candidate: Schema.NullOr(Commit) }),
]);

function localPath(raw: string) {
  const url = new URL(raw, 'http://localhost');
  return url.pathname + url.search + url.hash;
}

/**
 * The bytes of state records that one submission may hold. The queue takes at most 256 KB per operation
 * (queue/service.ts), and the rest of a change is small.
 */
export const stateBudget = 128 * 1024;
/** The bytes of one change's state record, also when its submission has few changes. */
const stateCap = 32 * 1024;

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

/** The state record that goes with a submitted change, in at most `budget` bytes: whole, without its log entries, or null. */
export function boundedState(state: State | null, budget: number): State | null {
  if (!state) return null;
  if (bytes(state) <= budget) return state;
  const lean = { ...state, entries: null };
  return bytes(lean) <= budget ? lean : null;
}

/** The share of `stateBudget` for each change of a submission with `count` changes. */
export const stateShare = (count: number) => Math.min(stateCap, Math.floor(stateBudget / Math.max(count, 1)));

/**
 * The submitted copy of a draft, with its state record in at most `budget` bytes (`boundedState`). An agent reads the
 * owning instance's Model and props, and replays the entries with `Story.fromLog`. The queue checks that the checkout
 * includes the draft's source commit.
 */
export function snapshot(change: LocalDraft, budget = 0): SubmittedChange | null {
  if (!change.theme || !change.sourceCommit) return null;
  return {
    ...change, theme: change.theme, url: localPath(change.url),
    element: { ...change.element, state: boundedState(change.element.state, budget) },
  };
}

/** Tells whether a request holds the draft unchanged. The state record is evidence, so the comparison leaves it out. */
function sameDraft(change: LocalDraft, recorded: SubmittedChange) {
  if (change.id !== recorded.id || change.updatedAt !== recorded.updatedAt) return false;
  const candidate = snapshot(change);
  if (!candidate) return false;
  const normalize = (draft: SubmittedChange) => Schema.decodeUnknownSync(SubmittedChange)({ ...draft, element: { ...draft.element, state: null } });
  return JSON.stringify(normalize(candidate)) === JSON.stringify(normalize(recorded));
}

export function currentRequest(requests: readonly RequestRecord[], changes: readonly SubmittedChange[]) {
  const first = changes[0];
  return requests.find(request => (request.status === 'queued' || request.status === 'sent') &&
    request.submission.app === first.app && request.submission.variant === first.variant &&
    request.submission.changes.some(saved => changes.some(change => change.id === saved.id))) ?? null;
}

/** The agent batch that holds the request revision. */
export function batchOfRequest(batches: readonly BatchRecord[], request: RequestRecord) {
  return batches.find(batch => batch.kind === 'agent' &&
    batch.input.requests.some(ref => ref.id === request.id && ref.revision === request.revision)) ?? null;
}

/** Tells whether a request no longer needs the reviewer or the agent: withdrawn, replaced, or its batch is closed. */
export function requestClosed(view: QueueView, request: RequestRecord) {
  if (request.status !== 'sent') return ['withdrawn', 'superseded', 'closed'].includes(request.status);
  const batch = batchOfRequest(view.batches, request);
  return batch !== null && closedBatchStatuses.includes(batch.status);
}

function holds(request: RequestRecord, change: LocalDraft) {
  return request.submission.app === change.app && request.submission.variant === change.variant &&
    request.submission.changes.some(saved => saved.id === change.id && saved.updatedAt === change.updatedAt);
}

/**
 * Drafts that are not in a request. A submitted draft stays with its request until the reviewer
 * edits it, or chooses Edit and resubmit on the request.
 */
export function unsubmitted(changes: readonly LocalDraft[], queue: QueueView | null) {
  const held = queue?.requests.filter(request => request.status !== 'superseded') ?? [];
  return changes.filter(change => !held.some(request => holds(request, change)));
}

/** Statuses after which a batch no longer needs the reviewer. */
export const closedBatchStatuses: readonly BatchRecord['status'][] = ['integrated', 'rejected', 'withdrawn'];

const sameText = (edit: { app: string; variants: readonly string[]; before: string; after: string }, change: LocalDraft) =>
  Boolean(change.text) && change.app === edit.app && change.text!.before === edit.before && change.text!.after === edit.after &&
  edit.variants.includes(change.variant);

/** Tells whether a draft is in this Save text or Edits batch. */
export function inBatch(batch: BatchRecord, change: LocalDraft) {
  if (batch.kind === 'text') return sameText(batch.input, change);
  if (batch.kind !== 'edit' || change.app !== batch.input.app) return false;
  return batch.input.styles.some(style => style.id === change.id && style.updatedAt === change.updatedAt) ||
    batch.input.texts.some(text => sameText({ ...text, app: batch.input.app }, change));
}

/** The newest Edits batch of the app. */
export const editBatchOf = (view: QueueView | null, app: string) =>
  view?.batches.find(batch => batch.kind === 'edit' && batch.input.app === app) ?? null;

/** Removes the stored drafts of closed requests and batches. Their records stay in the queue. */
export function retireClosed(changes: readonly LocalDraft[], view: QueueView) {
  const closed = view.requests.filter(request => request.status !== 'superseded' && requestClosed(view, request));
  // A replaced or withdrawn Edits batch keeps its drafts: only a commit retires them.
  const batches = view.batches.filter(batch => batch.kind === 'edit' ? batch.status === 'integrated' : closedBatchStatuses.includes(batch.status));
  return changes.filter(change => !closed.some(request => holds(request, change)) && !batches.some(batch => inBatch(batch, change)));
}

/** The submission with its retry key: the SHA-256 of its content, so that sending it again finds the same request. */
const withRetryKey = (input: Omit<Submission, 'key'>) => Effect.promise(async (): Promise<Submission> => {
  const data = new TextEncoder().encode(JSON.stringify(input));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return { ...input, key: [...digest].map(byte => byte.toString(16).padStart(2, '0')).join('') };
});

/** One reviewer action on the queue (`Action`), then a read of the queue. Its key differs from the `ReviewQueue` service. */
export class QueueCommand extends Command.Service<QueueCommand>()('ReviewQueueAction', {
  args: { action: Action },
  success: Message,
}) {
  /** Requires the queue client (`ReviewQueue`). The board provides `ReviewQueue.layer(window.location.origin)`. */
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const queue = yield* ReviewQueue;
    return ({ action }) => {
      const place = action.type === 'saveEdits' ? 'save' : action.type === 'sync' || action.type === 'history' ? 'sync' : 'changes';
      return Effect.gen(function*() {
        let status = '';
        let tone: 'success' | 'error' | 'info' = 'success';
        if (action.type === 'submit') {
          const { baseCommit, sets } = action;
          const results: RequestRecord[] = [];
          for (const { changes, existing } of sets) {
            const [first] = changes;
            const same = existing?.submission.baseCommit === baseCommit && existing.submission.changes.length === changes.length &&
              changes.every(change => existing.submission.changes.some(saved => sameDraft(change, saved)));
            const submission = same ? existing.submission : yield* withRetryKey({
              version: 4, kind: 'review-change-set', authorization: 'reviewer', baseCommit,
              app: first.app, variant: first.variant, changes,
              ...(existing ? { replaces: { id: existing.id, revision: existing.revision } } : {}),
            });
            results.push(yield* queue.send({ type: 'submit', submission }));
          }
          // Send: a reviewer's request goes to the agent at once.
          if (results.some(result => result.status === 'queued')) yield* queue.send({ type: 'dispatch' });
          status = results.length > 1 ? `Sent ${results.length} requests to the agent.` : 'Sent to the agent.';
        } else if (action.type === 'authorize') {
          const { id, revision, submission: { key: _key, ...input } } = action.request;
          const submission = yield* withRetryKey({ ...input, authorization: 'reviewer', replaces: { id, revision } });
          yield* queue.send({ type: 'submit', submission });
          yield* queue.send({ type: 'dispatch' });
          status = 'Proposal sent to the agent.';
        } else if (action.type === 'withdraw') {
          yield* queue.send({ type: 'withdraw', ref: action.ref });
          status = 'Request withdrawn. It is in History.';
        } else if (action.type === 'saveEdits') {
          const batch = yield* queue.send({ type: 'saveEdits', input: action.input });
          status = batchStatus(batch);
          tone = batchTone(batch);
        } else if (action.type === 'shared') {
          const { request, reason, baseCommit } = action;
          const { changes } = request.submission;
          const notes = [...new Set(changes.flatMap(change => change.note ? [change.note] : []))];
          const note = `Add the shared change that this request needs: ${reason}` + (notes.length ? ` Request: ${notes.join(' ')}` : '');
          const { key: _key, replaces: _replaces, ...input } = request.submission;
          // One note for every element of the request, as one group.
          const elements = changes.filter((change, index) => changes.findIndex(other => other.element.selector === change.element.selector) === index);
          const group = elements.length > 1 ? crypto.randomUUID() : null;
          const updatedAt = new Date().toISOString();
          const submission = yield* withRetryKey({
            ...input, baseCommit, authorization: 'reviewer', scope: 'shared',
            changes: elements.map(change => ({ ...change, id: crypto.randomUUID(), updatedAt, style: null, text: null, note, group })),
          });
          yield* queue.send({ type: 'submit', submission });
          yield* queue.send({ type: 'dispatch' });
          status = 'Shared change sent to the agent. After it is committed, send the blocked change again.';
        } else if (action.type === 'verifyBatch' || action.type === 'rejectBatch' || action.type === 'withdrawBatch' || action.type === 'resubmitBatch') {
          const batch = action.type === 'verifyBatch'
            ? yield* queue.send({ type: action.type, ref: action.ref, candidate: action.candidate! })
            : yield* queue.send({ type: action.type, ref: action.ref });
          status = batchStatus(batch);
          tone = batchTone(batch);
        }
        const view = yield* queue.send({ type: 'history' });
        const saved = loadChanges();
        const remaining = retireClosed(saved, view);
        let cleanupFailed = false;
        if (remaining.length !== saved.length) {
          try {
            saveChanges(remaining);
          } catch {
            cleanupFailed = true;
          }
        }
        return Message.QueueUpdated({ queue: view, status, place, tone, cleanupFailed });
      }).pipe(Effect.catchTag('QueueRequestError', error => Effect.succeed(Message.QueueFailed({ place, status: error.message }))));
    };
  }));
}

/** Asks the queue where a text is and how Save can change it. */
export class PlanText extends Command.Service<PlanText>()('PlanReviewText', {
  args: { key: Schema.String, app: AppId, variants: Schema.NonEmptyArray(Schema.String), before: Schema.String },
  success: Message,
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const queue = yield* ReviewQueue;
    return ({ key, app, variants, before }) => queue.send({ type: 'planText', app, variants, before }).pipe(Effect.match({
      onSuccess: options => Message.TextPlanned({ key, options, error: null }),
      onFailure: error => Message.TextPlanned({ key, options: [], error: error.message }),
    }));
  }));
}

/** Starts the batch's candidate preview. The queue answers when the preview serves pages. */
export class OpenCandidate extends Command.Service<OpenCandidate>()('OpenReviewCandidate', { args: { ref: Reference }, success: Message }) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const queue = yield* ReviewQueue;
    return ({ ref }) => queue.send({ type: 'openCandidate', ref }).pipe(Effect.match({
      onSuccess: view => Message.CompareOpened({ ref, candidate: view.candidate, path: view.path }),
      onFailure: error => Message.CompareFailed({ ref, error: error.message }),
    }));
  }));
}

/** Stops the candidate preview. A failure leaves it to stop with the next one or with the dev server. */
export class CloseCandidate extends Command.Service<CloseCandidate>()('CloseReviewCandidate', {}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const queue = yield* ReviewQueue;
    return () => queue.send({ type: 'closeCandidate' }).pipe(Effect.ignore);
  }));
}

function batchTone(batch: BatchRecord) {
  if (['failed', 'blocked', 'stale'].includes(batch.status)) return 'error';
  return closedBatchStatuses.includes(batch.status) ? 'success' : 'info';
}

/** What the reviewer needs to know after a batch step. */
export function batchStatus(batch: BatchRecord) {
  const commit = batch.commit?.slice(0, 7);
  switch (batch.status) {
    case 'candidate': return 'The agent is done. Compare, then accept or withdraw it.';
    case 'integrated': return batch.kind === 'edit' ? `Edits saved (${commit}).` : `Committed (${commit}).`;
    case 'prepared': return batch.reason ? `Not committed yet: ${batch.reason}` : 'Not committed yet. Verify again.';
    case 'queued': return batch.kind === 'agent' ? 'Main changed the same files. Sent to the agent again.' : 'Queued.';
    case 'stale': case 'failed': case 'blocked': return `${batch.kind === 'edit' ? 'Save' : 'Change'} ${batch.status}: ${batch.reason ?? ''}`.trim();
    default: return `Batch ${batch.status}.`;
  }
}

/** Copies a request's changes back into the drafts, so that the reviewer can edit and submit them again. */
export const reopenRequest = Command.make('ReopenReviewRequest', { args: { request: RequestRecord } }, ({ request }) =>
  Effect.sync(() => {
    const updatedAt = new Date().toISOString();
    return Message.RequestReopened({ changes: request.submission.changes.map(change => ({ ...change, updatedAt })) });
  }),
);

/** Every queue Command of the board. It requires `ReviewQueue`: `ReviewQueue.layer(origin)`, or a fake queue in a test. */
export const queueCommands = Layer.mergeAll(QueueCommand.layer, PlanText.layer, OpenCandidate.layer, CloseCandidate.layer);
