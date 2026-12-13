// Runs batches through the job protocol (model: specs/README.md). The queue is the worker for a text batch:
// it applies the edit with text-source.ts in its own worktree, so no agent runs. An agent batch gets a worktree
// from the queue at claim; the agent changes files there and reports, and the queue freezes the tree. Verify then
// prepares, integrates, and records the candidate. Each step is a store transition, so a crash between the
// git write and the record is repaired by repeating Verify.
import { existsSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import * as git from './git-candidates.ts';
import { QueueError, appDirectory, checkVariants, validateEdits, validateTextEdit, type AgentWork, type BatchRecord, type EditInput, type TextEdit } from './protocol.ts';
import { writeStyles } from './edit-source.ts';
import type { openQueue } from './store.ts';
import { scopeOf, type Scope } from './scopes.ts';
import { planText, saveText, textWrites } from './text-source.ts';
import { appIdOf } from '../../apps.ts';

type Store = ReturnType<typeof openQueue>;
type Ref = { id: string; revision: number };

export const candidateRef = (batch: BatchRecord) => `refs/review/candidates/${batch.id}/${batch.revision}-${batch.attempt}`;
export const integrationRef = (batch: BatchRecord) => `refs/review/integrations/${batch.id}/${batch.revision}`;

const textTitle = (edit: TextEdit) => `Review text (${edit.variants.join(', ')}, ${edit.handling}): "${edit.before}" → "${edit.after}"`;

function message(batch: BatchRecord) {
  if (batch.kind === 'text') return `${textTitle(batch.input)}\n\nJob: ${batch.id} r${batch.revision}\nScope: ${batch.scope}\n`;
  if (batch.kind === 'edit') {
    const { variants, styles, texts } = batch.input;
    const lines = [
      ...styles.map(style => `- ${style.variant}: ${style.rule} { ${style.property}: ${style.value} }${style.media ? ` at ${style.media}` : ''}`),
      ...texts.map(text => `- ${text.variants.join(', ')}: "${text.before}" → "${text.after}"`),
    ];
    return `Review edits (${variants.join(', ')}): ${styles.length} style, ${texts.length} text\n\n${lines.join('\n')}\n\n` +
      `Job: ${batch.id} r${batch.revision}\nScope: ${batch.scope}\n`;
  }
  const { kind, variants, requests } = batch.input;
  const count = `${requests.length} ${requests.length === 1 ? 'request' : 'requests'}`;
  return `Review batch (${kind}, ${batch.scope}): ${count} for ${variants.join(', ')}\n\n` +
    `Job: ${batch.id} r${batch.revision}\nScope: ${batch.scope}\n` +
    requests.map(request => `Review-Request: ${request.id} r${request.revision}\n`).join('');
}

/** The worktree of one attempt. A late worker of an older attempt can never touch the current one. */
const attemptName = (batch: BatchRecord) => `${batch.id}-r${batch.revision}-a${batch.attempt}`;

export function batchEngine(options: {
  root: string;
  store: () => Store;
  /** Directory for the queue's own worktrees, outside the checkout. */
  worktrees: string;
  /** How long an agent may hold a claim. Default: 2 h. */
  agentLeaseMs?: number;
  /** Runs before the queue removes an agent worktree, for example to stop a preview of it. */
  releasing?: (path: string) => void;
  /** Checks on the integration commit. Returns a reason when a check fails. */
  checks?: (input: { head: string; commit: string; files: readonly string[] }) => string | null | Promise<string | null>;
  scope?: (name: string) => Scope;
}) {
  const { root, store, worktrees, agentLeaseMs = 2 * 60 * 60_000, releasing = () => {} } = options;
  const scope = options.scope ?? scopeOf;
  const checks = options.checks ?? (() => null);
  let queue = Promise.resolve();
  /** Runs one operation at a time, so two Verify clicks cannot interleave. */
  const serial = <A>(operation: () => A) => {
    const result = queue.then(operation);
    queue = result.then(() => {}, () => {});
    return result;
  };

  /** The queue as worker for a text or edit batch: claim, apply at the base in a new worktree, freeze, report. */
  function applyText(batch: BatchRecord) {
    const { batch: claimed, token } = store().batches.claim(batch, 'queue');
    if (claimed.kind === 'agent') throw new QueueError('An agent applies an agent batch.', 409);
    const path = join(worktrees, attemptName(claimed));
    git.addWorktree(root, path, claimed.base);
    try {
      try {
        if (claimed.kind === 'text') saveText(path, claimed.input);
        else {
          for (const text of claimed.input.texts) saveText(path, text);
          writeStyles(path, claimed.input.app, claimed.input.styles);
        }
      } catch (error) {
        return store().batches.block(claimed, token, error instanceof Error ? error.message : String(error));
      }
      const candidate = git.freeze(root, path, claimed.base, candidateRef(claimed), message(claimed));
      return store().batches.report(claimed, token, candidate, scope(claimed.scope).write);
    } finally {
      git.removeWorktree(root, path);
    }
  }

  function removeAttempt(path: string) {
    releasing(path);
    git.removeWorktree(root, path);
    rmSync(path, { recursive: true, force: true });
  }

  /** Removes the worktrees of attempts that no longer hold a claim: expired, taken over, or from an earlier process. */
  function sweep() {
    if (!existsSync(worktrees)) return;
    const current = new Set(store().batches.list().filter(batch => batch.status === 'claimed').map(attemptName));
    for (const name of readdirSync(worktrees)) if (!current.has(name)) removeAttempt(join(worktrees, name));
    git.pruneWorktrees(root);
  }

  /** The worktree of the batch's current claim, if an agent holds it. */
  function workspace(ref: Ref) {
    const batch = store().batches.get(ref.id);
    if (batch?.kind !== 'agent' || batch.status !== 'claimed' || batch.revision !== ref.revision) return null;
    const path = join(worktrees, attemptName(batch));
    return existsSync(path) ? path : null;
  }

  /** An agent claims a batch. The queue makes the attempt's worktree from the base; the agent edits files there only. */
  function claimAgent(ref: Ref, worker: string): AgentWork {
    sweep();
    const { batch, token } = store().batches.claim(ref, worker, agentLeaseMs);
    if (batch.kind !== 'agent') {
      store().batches.release(ref);
      throw new QueueError('The queue applies a text batch itself.', 409);
    }
    const path = join(worktrees, attemptName(batch));
    try {
      git.addWorktree(root, path, batch.base);
      symlinkSync(join(root, 'node_modules'), join(path, 'node_modules'), 'dir');
    } catch (error) {
      removeAttempt(path);
      store().batches.release(ref);
      throw error;
    }
    const queue = store();
    return { batch, token, path, requests: batch.input.requests.map(request => queue.get(request)) };
  }

  /** The agent is done. The queue checks the claim, freezes the attempt's worktree, and records the candidate. */
  function reportAgent(ref: Ref, token: string, note: string) {
    const batch = store().batches.requireClaim(ref, token);
    const path = join(worktrees, attemptName(batch));
    try {
      const candidate = git.freeze(root, path, batch.base, candidateRef(batch), message(batch));
      return store().batches.report(ref, token, candidate, scope(batch.scope).write, note);
    } finally {
      removeAttempt(path);
    }
  }

  function blockAgent(ref: Ref, token: string, reason: string) {
    const batch = store().batches.requireClaim(ref, token);
    try {
      return store().batches.block(ref, token, reason);
    } finally {
      removeAttempt(join(worktrees, attemptName(batch)));
    }
  }

  /** An edit batch needs no Compare: the reviewer saw each value. Apply, then verify and integrate at once. */
  async function acceptEdits(batch: BatchRecord) {
    const applied = applyText(batch);
    if (applied.status !== 'candidate') return applied;
    store().batches.verify(applied, applied.candidate!, scope(applied.scope).write);
    return finish(applied);
  }

  /** The write scope of an edit: each variant directory, and the files that each text edit writes. */
  function editScope(input: EditInput) {
    const parts = new Set(input.variants.map(variant => `variant/${appDirectory(input.app)}/${variant}`));
    for (const text of input.texts) for (const part of textWrites(root, text).scope.split('+')) parts.add(part);
    return [...parts].sort().join('+');
  }

  /**
   * Save on the Edits row. A failed, blocked, or stale edit batch of the app is replaced; a running one refuses. The queue
   * server decodes `app` to an app ID (`AppRef`); a direct caller can still pass an app name.
   */
  async function saveEdits(raw: EditInput) {
    const input = { ...raw, app: appIdOf(raw.app), texts: raw.texts.map(text => ({ ...text, app: appIdOf(text.app) })) };
    validateEdits(input);
    for (const batch of store().batches.list()) {
      if (batch.kind !== 'edit' || batch.input.app !== input.app) continue;
      if (['failed', 'blocked', 'stale'].includes(batch.status)) store().batches.withdraw(batch);
      else if (!['integrated', 'rejected', 'withdrawn'].includes(batch.status)) throw new QueueError('A save is still running.', 409);
    }
    return acceptEdits(store().batches.create({ kind: 'edit', scope: editScope(input), base: git.head(root), input }));
  }

  /** A new revision of the batch on the current main. An agent batch needs every request to be current. */
  function resubmit(ref: Ref) {
    const batch = store().batches.get(ref.id);
    if (batch?.kind === 'agent') {
      const queue = store();
      if (batch.input.requests.some(request => queue.list().some(record => record.id === request.id && record.revision > request.revision))) {
        throw new QueueError('A request of this batch was edited. Withdraw the batch.', 409);
      }
      return queue.batches.resubmit(ref, git.head(root));
    }
    if (batch?.kind === 'edit') return acceptEdits(store().batches.resubmit(ref, git.head(root)));
    return applyText(store().batches.resubmit(ref, git.head(root)));
  }

  /** Applies the accepted change to the current head and runs the checks: prepared, stale, or failed. */
  async function prepareOnce(ref: Ref) {
    const batch = store().batches.get(ref.id)!;
    const result = git.prepare(root, {
      base: batch.base, candidate: batch.candidate!, files: batch.files, check: scope(batch.scope).check,
      message: message(batch), ref: integrationRef(batch),
    });
    if (result.status === 'stale') return store().batches.prepared(ref, result);
    // This invariant applies even when a caller supplies additional integration checks.
    const changed = git.changedPaths(root, result.head, result.commit);
    if (changed.join('\n') !== [...batch.files].sort().join('\n')) {
      return store().batches.prepared(ref, { status: 'failed', head: result.head,
        reason: `The merged result changes ${changed.join(', ')}.` });
    }
    let failure: string | null;
    try {
      failure = await checks({ head: result.head, commit: result.commit, files: batch.files });
    } catch (error) {
      failure = `Checks could not run: ${error instanceof Error ? error.message : String(error)}`;
    }
    if (failure) return store().batches.prepared(ref, { status: 'failed', head: result.head, reason: failure });
    return store().batches.prepared(ref, result);
  }

  /** One step from `prepared`: record a commit that is already in main, or the git write, or prepare again. */
  function integrateOnce(ref: Ref): { step: 'recorded' | 'written' | 'moved' | 'refused'; batch: BatchRecord } {
    const batch = store().batches.get(ref.id)!;
    // A commit already in main (the step after the git write, or a retry after a crash): record it.
    if (git.isIntegrated(root, batch.commit!)) return { step: 'recorded', batch: store().batches.record(ref) };
    const result = git.integrate(root, batch.head!, batch.commit!);
    if (result.status === 'moved') return { step: 'moved', batch: store().batches.reprepare(ref) };
    if (result.status === 'refused') return { step: 'refused', batch: store().batches.note(ref, result.reason) };
    return { step: 'written', batch };
  }

  /** Prepare, integrate, and record, from whatever step the batch is at. */
  async function finish(ref: Ref) {
    for (let round = 0; round < 8; round++) {
      const batch = store().batches.get(ref.id)!;
      if (batch.status === 'accepting') await prepareOnce(ref);
      else if (batch.status !== 'prepared') return batch;
      else {
        const result = integrateOnce(ref);
        if (result.step === 'refused') return result.batch;
      }
    }
    throw new QueueError('Main keeps moving. Verify again.', 409);
  }

  return {
    /** Where a text is and the ways a Save can change it. Reads the checkout only. */
    planText: (raw: Pick<TextEdit, 'app' | 'variants' | 'before'>) => {
      const edit = { ...raw, app: appIdOf(raw.app) };
      appDirectory(edit.app);
      checkVariants(edit.variants);
      return planText(root, edit);
    },
    /** Makes a text batch and its candidate. An edit that cannot apply is refused before a batch exists. */
    saveText: (raw: TextEdit) => serial(() => {
      const edit = { ...raw, app: appIdOf(raw.app) };
      validateTextEdit(edit);
      const { scope: name } = textWrites(root, edit);
      return applyText(store().batches.create({ kind: 'text', scope: name, base: git.head(root), input: edit }));
    }),
    saveEdits: (input: EditInput) => serial(() => saveEdits(input)),
    verify: (ref: Ref, candidate: string) => serial(() => {
      const batch = store().batches.get(ref.id);
      if (batch?.status === 'candidate') store().batches.verify(ref, candidate, scope(batch.scope).write);
      else if (batch?.status !== 'accepting' && batch?.status !== 'prepared') {
        if (batch?.status === 'integrated' && batch.revision === ref.revision && batch.candidate === candidate) return batch;
        throw new QueueError(batch ? `The batch is ${batch.status}.` : 'Batch not found.', batch ? 409 : 404);
      }
      return finish(ref);
    }),
    reject: (ref: Ref) => serial(() => store().batches.reject(ref)),
    withdraw: (ref: Ref) => serial(() => store().batches.withdraw(ref)),
    resubmit: (ref: Ref) => serial(() => resubmit(ref)),
    claim: (ref: Ref, worker: string) => serial(() => claimAgent(ref, worker)),
    report: (ref: Ref, token: string, note: string) => serial(() => reportAgent(ref, token, note)),
    block: (ref: Ref, token: string, reason: string) => serial(() => blockAgent(ref, token, reason)),
    workspace,
    /** The single steps, for model replay. */
    steps: { applyText, prepareOnce, integrateOnce, finish },
  };
}
