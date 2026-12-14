// The agent rows of an app: one per note group, proposal, sent batch, or text that needs an agent. The Changes panel
// shows them below Edits, and the Map shows them as pins (private plans: product/note-pins.md). Both read the row's
// state and number here, so the two places cannot differ.
import type { Board } from './board-state';
import type { LocalDraft } from './change-set';
import type { TextGroup } from './edits';
import { closedBatchStatuses, unsubmitted } from './queue/board-command';
import { changeKind, type BatchRecord, type RequestKind, type RequestRecord } from './queue/protocol';

export type AgentRow = {
  key: string;
  /** 1, 2, … in Changes order, per app. For display only: it can change after Send. Use `key` to find a row. */
  number: number;
  label: string;
  changes: readonly LocalDraft[];
  /** Unsent drafts: Send submits them. */
  ids: readonly string[];
  batch: BatchRecord | null;
  /** A proposal from an agent: Send authorizes it. */
  proposal: RequestRecord | null;
  reason: string | null;
  /** A text that needs an agent: its handling can still change to an exact edit. */
  text: TextGroup | null;
  /** The kind of request: it decides the agent (`agents.json`). */
  kind: RequestKind;
};

/** The element of the changes, or the first element and how many more. */
export function labelOf(changes: readonly LocalDraft[]) {
  const labels = [...new Set(changes.map(change => change.element.label))];
  return labels.length > 1 ? `${labels[0]} and ${labels.length - 1} more` : labels[0] ?? 'Change';
}

/** What a change asks for: the note, or the value or text it changes. */
export const changeSummary = (change: LocalDraft) => change.style
  ? `${change.style.property} ${change.style.before} → ${change.style.after}`
  : change.text ? `${change.text.before} → ${change.text.after}` : change.note ?? '';

/**
 * The agent rows of the app. `texts` are the app's text groups whose handling is `request`. Only the board's app has
 * text plans, so the Map passes none. The text rows come last, so the numbers of the other rows do not depend on them.
 */
export function agentRows(model: Board, app: string, texts: readonly TextGroup[] = []): AgentRow[] {
  const queue = model.queue;
  const requestOf = (batch: BatchRecord) => batch.kind === 'agent'
    ? queue?.requests.find(request => request.id === batch.input.requests[0].id && request.revision === batch.input.requests[0].revision) ?? null
    : null;
  // A committed batch stays for a moment in its done state.
  const open = (queue?.batches ?? []).filter(batch => batch.kind === 'agent' && batch.input.app === app
    && (!closedBatchStatuses.includes(batch.status) || model.finished.includes(batch.id)));
  const sent = open.map(batch => {
    const changes = requestOf(batch)?.submission.changes ?? [];
    return { key: batch.id, label: labelOf(changes), changes, ids: [], batch, proposal: null, reason: batch.reason, text: null,
      kind: batch.kind === 'agent' ? batch.input.kind : 'note' as const };
  });
  const proposals = (queue?.requests ?? []).filter(request => request.submission.app === app && request.status === 'proposed')
    .map(request => ({
      key: request.id, label: labelOf(request.submission.changes), changes: request.submission.changes, ids: [],
      batch: null, proposal: request, reason: 'An agent proposed this change.', text: null, kind: changeKind(request.submission.changes[0]),
    }));
  // The notes of one action (one group) are one row: Send, Remove, and Reveal apply to all of them.
  const grouped = new Map<string, LocalDraft[]>();
  for (const change of unsubmitted(model.changes, model.queue)) {
    if (change.app !== app || changeKind(change) !== 'note') continue;
    const key = change.group ?? change.id;
    grouped.set(key, [...grouped.get(key) ?? [], change]);
  }
  const notes = [...grouped.values()].map(changes => ({
    key: changes[0].id, label: labelOf(changes), changes, ids: changes.map(change => change.id), batch: null, proposal: null, reason: null, text: null,
    kind: 'note' as const,
  }));
  const textRows = texts.map(group => ({
    key: group.plan + group.after, label: `Text ${group.before}`, changes: group.entries, ids: group.entries.map(change => change.id),
    batch: null, proposal: null, reason: null, text: group, kind: 'text' as const,
  }));
  return [...sent, ...proposals, ...notes, ...textRows].map((row, index) => ({ ...row, number: index + 1 }));
}

export const batchLabels: Record<BatchRecord['status'], string> = {
  queued: 'waiting for the agent', claimed: 'agent working', candidate: 'ready to accept', blocked: 'blocked', accepting: 'committing',
  prepared: 'not committed', integrated: 'committed', stale: 'main changed', failed: 'checks failed', rejected: 'withdrawn', withdrawn: 'withdrawn',
};

/** `ready`: the agent's result waits for the reviewer. `agent`: the agent works. */
export type RowState = 'idle' | 'processing' | 'agent' | 'ready' | 'accepted' | 'failed';

/** The row's state and its label, for the row and its pins. */
export function rowStatus(model: Board, row: AgentRow) {
  const { batch } = row;
  const status = batch?.status ?? null;
  const problem = status === 'blocked' || status === 'failed' || status === 'stale';
  const done = batch !== null && model.finished.includes(batch.id);
  const committing = status === 'accepting' || status === 'prepared' || (batch !== null && model.accepting.includes(batch.id));
  const state: RowState = !batch ? 'idle' : done ? 'accepted' : status === 'queued' || committing ? 'processing'
    : problem ? 'failed' : status === 'candidate' ? 'ready' : 'agent';
  const label = committing && !done ? 'committing' : status ? batchLabels[status] : row.proposal ? 'proposed' : 'not sent';
  return { state, label, status, problem, done, committing };
}
