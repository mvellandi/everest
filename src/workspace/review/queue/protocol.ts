import { Schema } from 'effect';
import { LocalDraft, Theme, mediaOptions } from '../change-set.ts';
import { AppRef, appById, type AppId } from '../../apps.ts';
import { editableProperties } from '../properties.ts';

export const queuePath = '/__review_queue';
/** The board's server forwards this path to the active candidate's preview server (candidate-preview.ts). */
export const candidatePrefix = '/__candidate/';
export const candidatePath = (batch: string) => `${candidatePrefix}${encodeURIComponent(batch)}/`;
export const Commit = Schema.String.check(Schema.isPattern(/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/));
const NonEmpty = Schema.String.check(Schema.isPattern(/\S/));
/**
 * A variant ID as the manifests write it, for example `field-quest`. It becomes part of a folder path and a write scope,
 * so every queue input and stored record refuses any other form when it is decoded.
 */
export const VariantId = Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]*$/));
/** One or more variant IDs. */
const VariantIds = Schema.NonEmptyArray(VariantId);
const Revision = Schema.Int.check(Schema.isGreaterThan(0));
export const Reference = Schema.Struct({ id: NonEmpty, revision: Revision });
/**
 * Request statuses. A request is intake only: Send to agent puts a queued request into an agent batch (`sent`),
 * and the batch decides the rest. `closed` is a request from before agent batches.
 */
export const Phase = Schema.Literals(['proposed', 'queued', 'sent', 'withdrawn', 'superseded', 'closed']);
/**
 * One change in a submission: the copy of a `LocalDraft` that the queue keeps and an agent reads (`snapshot` in
 * queue/board-command.ts makes it).
 */
export const SubmittedChange = Schema.Struct({
  ...LocalDraft.fields,
  theme: Theme,
  sourceCommit: Schema.optionalKey(Commit),
});
export type SubmittedChange = typeof SubmittedChange.Type;
export const Submission = Schema.Struct({
  version: Schema.Literal(4),
  kind: Schema.Literal('review-change-set'),
  key: NonEmpty,
  authorization: Schema.Literals(['reviewer', 'direct', 'proposal']),
  baseCommit: Commit,
  replaces: Schema.optionalKey(Reference),
  /** A request for a shared change that a blocked variant batch needs (Request shared change). */
  scope: Schema.optionalKey(Schema.Literal('shared')),
  app: AppRef,
  variant: VariantId,
  changes: Schema.Array(SubmittedChange).check(Schema.isMinLength(1)),
});
export type Submission = typeof Submission.Type;
export const RequestRecord = Schema.Struct({ ...Reference.fields, submission: Submission, status: Phase });
export type RequestRecord = typeof RequestRecord.Type;
/** The kind of a change decides the procedure and the model (agents.json): a note asks in words, else style, else text. */
export const RequestKind = Schema.Literals(['text', 'style', 'note']);
export type RequestKind = typeof RequestKind.Type;
export const changeKind = (change: Pick<SubmittedChange, 'style' | 'note'>): RequestKind =>
  change.note?.trim() ? 'note' : change.style ? 'style' : 'text';
/**
 * The app's folder under src/ for an app ID, from the app registry (src/workspace/apps.ts): "club-web" → "club-web",
 * "twitter" → "twitter". Only an app with review support has one.
 */
export function appDirectory(app: AppId) {
  const record = appById(app);
  if (!record || record.support !== 'review') throw new QueueError(`The review queue does not support the app ${app}.`, 409);
  return record.source.slice('src/'.length);
}
/**
 * The job of a request: its kind and write scope. Style and note change the variant. A text that reaches an agent
 * has no exact edit (text-source.ts), so it may also change shared files.
 */
export function requestJob(submission: Submission) {
  const kind = changeKind(submission.changes[0]);
  const variant = `variant/${appDirectory(submission.app)}/${submission.variant}`;
  const scope = submission.scope === 'shared' ? 'shared' : kind === 'text' ? `shared+${variant}` : variant;
  return { kind, scope };
}
/** How a Save changes a text (text-source.ts). `request` means no exact edit fits: an agent must do it. */
export const TextHandling = Schema.Literals(['own', 'shared', 'override', 'data', 'request']);
/** One way to save a text: the files it writes and every variant whose text it changes. */
export const TextOption = Schema.Struct({
  handling: TextHandling, files: Schema.Array(Schema.String), variants: Schema.Array(NonEmpty), reason: Schema.NullOr(Schema.String),
});
export type TextOption = typeof TextOption.Type;
/** A text edit from the board's Changes section: one text in the selected variants, saved one way. */
export const TextEdit = Schema.Struct({
  app: AppRef, variants: VariantIds, before: NonEmpty, after: NonEmpty,
  handling: Schema.Literals(['own', 'shared', 'override', 'data']),
});
export type TextEdit = typeof TextEdit.Type;
/** One style draft that Save writes to the variant's edits.css (edit-source.ts). `rule` has no variant prefix. */
export const StyleEdit = Schema.Struct({
  id: NonEmpty, updatedAt: NonEmpty, variant: VariantId, rule: NonEmpty, media: Schema.String,
  interaction: Schema.Literals(['base', 'hover', 'focus', 'pressed']), property: NonEmpty, value: NonEmpty,
});
export type StyleEdit = typeof StyleEdit.Type;
/** The reviewer's edits of one app that one Save writes and commits without a Compare: styles and exact texts. */
export const EditInput = Schema.Struct({
  app: AppRef, variants: VariantIds, styles: Schema.Array(StyleEdit), texts: Schema.Array(TextEdit),
});
export type EditInput = typeof EditInput.Type;
/** Batch statuses. specs/README.md defines them for the job protocol and its traces. */
export const BatchStatus = Schema.Literals([
  'queued', 'claimed', 'candidate', 'blocked', 'accepting', 'prepared', 'integrated', 'stale', 'failed', 'rejected', 'withdrawn',
]);
export type BatchStatus = typeof BatchStatus.Type;
/** One event of a batch: the batch's state after a transition. The events of a batch are its ledger. */
export const BatchEvent = Schema.Struct({
  seq: Schema.Int, id: NonEmpty, revision: Revision, status: BatchStatus, at: Schema.Finite, attempt: Schema.Int,
  owner: Schema.NullOr(Schema.String), expiresAt: Schema.NullOr(Schema.Finite),
  candidate: Schema.NullOr(Commit), files: Schema.Array(Schema.String),
  head: Schema.NullOr(Commit), commit: Schema.NullOr(Commit), reason: Schema.NullOr(Schema.String),
});
export type BatchEvent = typeof BatchEvent.Type;
/** The requests of an agent batch: one kind, one write scope, one app. */
export const AgentInput = Schema.Struct({
  app: AppRef, variants: VariantIds, kind: RequestKind, requests: Schema.NonEmptyArray(Reference),
});
export type AgentInput = typeof AgentInput.Type;
/**
 * A job whose candidate is accepted or rejected as one change. An `edit` batch is one Save of the Edits row: the queue
 * applies it and commits it at once. A `text` batch is one Save text edit, which the queue applies. An `agent` batch
 * holds one request that an agent applies in a worktree that the queue makes.
 */
const batchFields = { ...BatchEvent.fields, scope: NonEmpty, base: Commit };
export const BatchRecord = Schema.Union([
  Schema.Struct({ ...batchFields, kind: Schema.Literal('edit'), input: EditInput }),
  Schema.Struct({ ...batchFields, kind: Schema.Literal('text'), input: TextEdit }),
  Schema.Struct({ ...batchFields, kind: Schema.Literal('agent'), input: AgentInput }),
]);
export type BatchRecord = typeof BatchRecord.Type;
/**
 * The agent that applies a batch of one kind: the model, its options, and the procedure (quick or full). The webhook task
 * delegates with these values. The source is `agents.json` (roles/variant-change-implementer in the plans repository).
 */
export const AgentChoice = Schema.Struct({
  provider: NonEmpty, model: NonEmpty,
  options: Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Number, Schema.Boolean])),
  procedure: Schema.Literals(['quick', 'full']),
});
export type AgentChoice = typeof AgentChoice.Type;
/** One agent per request kind. */
export const AgentChoices = Schema.Struct({ text: AgentChoice, style: AgentChoice, note: AgentChoice });
export type AgentChoices = typeof AgentChoices.Type;
export const QueueView = Schema.Struct({
  commit: Commit,
  requests: Schema.Array(RequestRecord),
  batches: Schema.Array(BatchRecord),
  /** The agent of each request kind, or null when the dev server has no `agents.json`. */
  agents: Schema.NullOr(AgentChoices),
});
export type QueueView = typeof QueueView.Type;
/** What a worker gets with its claim: it edits files in `path` only. */
export const AgentWork = Schema.Struct({
  batch: BatchRecord, token: NonEmpty, path: NonEmpty, requests: Schema.Array(RequestRecord),
});
export type AgentWork = typeof AgentWork.Type;
/**
 * The candidate preview that runs: the board loads its pages at `path`. `candidate` is null while a worker still
 * changes the files: then the preview shows the worker's worktree.
 */
export const CandidateView = Schema.Struct({ id: NonEmpty, revision: Revision, candidate: Schema.NullOr(Commit), path: NonEmpty });
export type CandidateView = typeof CandidateView.Type;

export class QueueError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function decode<S extends Schema.Decoder<unknown>>(schema: S, input: unknown): S['Type'] {
  try {
    return Schema.decodeUnknownSync(schema)(input);
  } catch (error) {
    throw new QueueError(error instanceof Error ? error.message : 'Invalid request.');
  }
}

// One set of field checks for every write path: submit (validateSubmission), Save on the Edits row (validateEdits),
// and Save text (validateTextEdit). The queue runs them before it makes a worktree, so a bad edit fails with a reason
// instead of a blocked candidate. The form of a variant ID is in the schemas (`VariantId`). The property and the width
// range are checked here, not in the schemas: the editable properties can change, and a stored record must still decode.
// The queue server also checks that each variant is registered in the app's manifest (plugin.ts).
/** Text that would end a declaration or a rule, or open a comment, in the edits.css that Save writes. */
const breaksCss = /[{};]|\/\*|\*\//;

/** Why a style value cannot be saved or requested, or null. Save writes plain declarations, so no `!important`. */
export function styleProblem(style: { property: string; value: string; media: string }) {
  if (!editableProperties.includes(style.property)) return `The inspector does not edit ${style.property}.`;
  if (!style.value.trim()) return `The value of ${style.property} is empty.`;
  if (breaksCss.test(style.value) || /!\s*important/i.test(style.value)) return `The value of ${style.property} is not a single CSS value: ${style.value}`;
  if (!mediaOptions.some(option => option.value === style.media)) return `Unknown width range ${style.media}.`;
  return null;
}

/** Each variant once. */
export function checkVariants(variants: readonly string[]) {
  if (new Set(variants).size !== variants.length) throw new QueueError('Each variant is named once.');
}

export function validateSubmission(submission: Submission) {
  const { app, variant, changes } = submission;
  appDirectory(app);
  if (new Set(changes.map(change => change.id)).size !== changes.length) throw new QueueError('Draft IDs must be unique.');
  if (new Set(changes.map(changeKind)).size !== 1) throw new QueueError('A request has one kind of change: text, style, or note.');
  if (submission.scope === 'shared' && changeKind(changes[0]) !== 'note') throw new QueueError('A shared change request is a note.');
  for (const change of changes) {
    const { id, style, text, note, element, scope, viewport, path } = change;
    if (!id || !Number.isFinite(Date.parse(change.updatedAt)) || change.app !== app || change.variant !== variant ||
        !path.startsWith('/') || path.startsWith('//') || viewport.width <= 0 || viewport.height <= 0 ||
        !mediaOptions.some(option => option.value === scope.media) || !element.anchor || !element.selector ||
        !element.source?.instancePath || !element.source.component || (!style && !text && !note?.trim()) ||
        (text && (!text.after.trim() || text.after === text.before)) ||
        (style && (styleProblem({ property: style.property, value: style.after, media: scope.media }) !== null || style.after === style.before))) {
      throw new QueueError('A change has an invalid target, scope, property or value.');
    }
  }
}

/** Save text: a supported app, valid variants, and a real change. */
export function validateTextEdit(edit: TextEdit) {
  appDirectory(edit.app);
  checkVariants(edit.variants);
  if (!edit.after.trim() || edit.after === edit.before) throw new QueueError('The new text is empty or the same as the old one.');
}

/** Save on the Edits row: every style and text stays in the declared variants, and every style is one valid declaration. */
export function validateEdits(input: EditInput) {
  appDirectory(input.app);
  checkVariants(input.variants);
  if (!input.styles.length && !input.texts.length) throw new QueueError('No edits to save.');
  if (new Set(input.styles.map(style => style.id)).size !== input.styles.length) throw new QueueError('Style edit IDs must be unique.');
  for (const style of input.styles) {
    if (!input.variants.includes(style.variant)) throw new QueueError(`A style edit names ${style.variant}, which this save does not include.`);
    if (breaksCss.test(style.rule)) throw new QueueError(`The rule ${style.rule} is not a single selector.`);
    const problem = styleProblem(style);
    if (problem) throw new QueueError(problem);
  }
  for (const text of input.texts) {
    validateTextEdit(text);
    if (text.app !== input.app) throw new QueueError(`A text edit belongs to ${text.app}, not ${input.app}.`);
    const outside = text.variants.find(variant => !input.variants.includes(variant));
    if (outside !== undefined) throw new QueueError(`A text edit names ${outside}, which this save does not include.`);
  }
}

export const Operation = Schema.Union([
  Schema.Struct({ type: Schema.Literal('history') }),
  /** The queued agent batches with their requests. */
  Schema.Struct({ type: Schema.Literal('list') }),
  Schema.Struct({ type: Schema.Literal('submit'), submission: Submission }),
  /** Withdraws a proposed or queued request. A sent request closes with its batch. */
  Schema.Struct({ type: Schema.Literal('withdraw'), ref: Reference }),
  /** Send to agent: puts the waiting requests into agent batches, one per kind and write scope. */
  Schema.Struct({ type: Schema.Literal('dispatch') }),
  /** A worker claims a queued agent batch. The answer names the worktree where the worker changes files. */
  Schema.Struct({ type: Schema.Literal('claimBatch'), ref: Reference, worker: NonEmpty }),
  /** The worker is done: the queue freezes the worktree as the candidate. `note` tells the reviewer what changed. */
  Schema.Struct({ type: Schema.Literal('reportBatch'), ref: Reference, token: NonEmpty, note: NonEmpty }),
  /** The worker cannot make a candidate, for example because the change needs a shared file. */
  Schema.Struct({ type: Schema.Literal('blockBatch'), ref: Reference, token: NonEmpty, reason: NonEmpty }),
  /** Where a text is and the ways a Save can change it in the selected variants. Reads the checkout only. */
  Schema.Struct({ type: Schema.Literal('planText'), app: AppRef, variants: VariantIds, before: NonEmpty }),
  /** Save on the Edits row: the queue writes the styles and texts in its own worktree, then commits them to main. */
  Schema.Struct({ type: Schema.Literal('saveEdits'), input: EditInput }),
  /** Makes a text batch: the queue applies the edit in its own worktree (see text-source.ts). Verify commits it. */
  Schema.Struct({ type: Schema.Literal('saveText'), ...TextEdit.fields }),
  /** Verify: commits the named candidate onto the current main. Repeating it after a crash returns the same commit. */
  Schema.Struct({ type: Schema.Literal('verifyBatch'), ref: Reference, candidate: Commit }),
  Schema.Struct({ type: Schema.Literal('rejectBatch'), ref: Reference }),
  Schema.Struct({ type: Schema.Literal('withdrawBatch'), ref: Reference }),
  /** Applies the same edit again as a new revision on the current main. */
  Schema.Struct({ type: Schema.Literal('resubmitBatch'), ref: Reference }),
  /** Starts the preview of the batch's candidate. Only one candidate preview runs at a time. */
  Schema.Struct({ type: Schema.Literal('openCandidate'), ref: Reference }),
  Schema.Struct({ type: Schema.Literal('closeCandidate') }),
  /** Every event of one batch: its ledger. */
  Schema.Struct({ type: Schema.Literal('ledger'), id: NonEmpty }),
]);
export type Operation = typeof Operation.Type;

/**
 * The answer of each operation, as the queue service (service.ts) returns it. The client (client.ts) decodes each answer
 * with its schema, so a caller gets a typed value or an error, never unchecked JSON.
 */
export const OperationResult = {
  history: QueueView,
  list: Schema.Array(Schema.Struct({ batch: BatchRecord, requests: Schema.Array(RequestRecord) })),
  submit: RequestRecord,
  withdraw: RequestRecord,
  dispatch: Schema.Struct({ requests: Schema.Int, batches: Schema.Int }),
  claimBatch: AgentWork,
  reportBatch: BatchRecord,
  blockBatch: BatchRecord,
  planText: Schema.Array(TextOption),
  saveText: BatchRecord,
  saveEdits: BatchRecord,
  verifyBatch: BatchRecord,
  rejectBatch: BatchRecord,
  withdrawBatch: BatchRecord,
  resubmitBatch: BatchRecord,
  ledger: Schema.Array(BatchEvent),
  openCandidate: CandidateView,
  closeCandidate: Schema.Struct({}),
} satisfies Record<Operation['type'], Schema.Top>;
export type OperationResult<T extends Operation['type']> = (typeof OperationResult)[T]['Type'];

export const reviewCommitMeta = 'workspace-review-commit';
/** The Vite custom event and document event sent after the queue changes. */
export const queueChangedEvent = 'review-queue:changed';
