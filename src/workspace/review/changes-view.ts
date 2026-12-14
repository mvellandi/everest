// The Changes section has two row types (private plans: product/simple-change-flow.md).
// 1. Edits: the reviewer's style and text drafts of the app. Save writes and commits them at once; Discard drops them.
// 2. Agent rows: one per note (or text that no exact edit can change). Send gives it to an agent; the row then shows
//    the agent's state in the same button: waiting, working, accept, or a problem. Withdraw stops it.
// The expand arrow at the start of a row shows its details. History keeps the closed work.
import type { Html } from 'effect/ui/html';
import { Button } from 'effect/ui/kit';
import { Check, Info, LoaderCircle, Save, Send, TriangleAlert, Undo2, X, type IconNode } from 'lucide';
import { icon } from '../../ui/icon';
import { tip } from './controls/controls';
import { appFor, type Board } from './board-state';
import { Message } from './board-message';
import { interactionLabel, mediaLabel, type LocalDraft } from './change-set';
import { editsOf } from './edits';
import { proposalForPage } from './map/pages';
import { batchOfRequest, closedBatchStatuses, unsubmitted } from './queue/board-command';
import { changeKind, type BatchRecord, type RequestKind, type RequestRecord, type TextOption } from './queue/protocol';

type State = 'idle' | 'processing' | 'agent' | 'accepted' | 'failed';
type Edits = ReturnType<typeof editsOf>;

function scopeText(change: LocalDraft) {
  const every = change.element.reviewKey ? ` · every ${change.element.reviewId}` : change.element.similar ? ' · every similar element' : '';
  const classed = change.element.classed ? ` · every ${change.element.classed.split(' ').slice(1).join(' ')} on the page` : '';
  return (change.scope.instances === 'all' ? every : change.scope.instances === 'class' ? classed : '')
    + (change.scope.media ? ` · ${mediaLabel(change.scope.media)}` : '')
    + (change.scope.interaction === 'base' ? '' : ` · ${interactionLabel(change.scope.interaction).toLowerCase()}`)
    + (change.action ? ` · ${change.action.label}` : '');
}

/** The element of the changes, or the first element and how many more. */
function labelOf(changes: readonly LocalDraft[]) {
  const labels = [...new Set(changes.map(change => change.element.label))];
  return labels.length > 1 ? `${labels[0]} and ${labels.length - 1} more` : labels[0] ?? 'Change';
}

const what = (change: LocalDraft) => change.style
  ? `${change.style.property} ${change.style.before} → ${change.style.after}`
  : change.text ? `${change.text.before} → ${change.text.after}` : change.note ?? '';

function changeList(h: Html.H<Message>, changes: readonly LocalDraft[], removable = false, losing: readonly string[] = []) {
  return h.ul.class('row-changes').children(changes.map(change => h.li.key(change.id).children(
    h.button.class('link').attr('type', 'button').on('click', Message.Reveal({ change })).children(change.element.label),
    h.span.class('where').children(h.code(change.path), scopeText(change)),
    h.span.class('what').children(what(change)),
    losing.includes(change.id) && h.span.class('warning').children('Does not show after Save: a stronger rule wins.'),
    removable && h.button.class('remove').attrs({ type: 'button', 'aria-label': `Remove change to ${change.element.label}` })
      .on('click', Message.Remove({ id: change.id })).children('✕'),
  )));
}

/** An icon button with a tooltip. `state` colors it with a state token. */
function iconButton(h: Html.H<Message>, model: Board, id: string, label: string, glyph: IconNode,
  message: Message | null, options: { state?: State; disabled?: boolean } = {}) {
  // aria-disabled, not disabled: a disabled button gets no pointer events, so its tooltip could not open.
  const off = options.disabled || !message;
  const button = h.button.class('icon-button state-button').attrs({
    type: 'button', 'aria-label': label, 'data-state': options.state ?? 'idle', 'aria-disabled': off ? 'true' : undefined,
  });
  return tip({ h, model }, id, label, tooltip => tooltip.trigger(off ? button : button.on('click', message))
    .children(icon(h, glyph, { size: 16 })));
}

/** A state that needs no action: an icon with a label for screen readers and a tooltip. */
function stateIcon(h: Html.H<Message>, model: Board, id: string, label: string, glyph: IconNode, state: State) {
  return tip({ h, model }, id, label, tooltip => tooltip.trigger(h.button.class('icon-button state-button').attrs({
    type: 'button', 'aria-label': label, 'data-state': state, 'aria-disabled': 'true',
  })).children(icon(h, glyph, { size: 16 })));
}

const variantNames = (model: Board, ids: readonly string[]) =>
  new Intl.ListFormat('en').format(ids.map(id => appFor(model.app).groups.find(group => group.id === id)?.name ?? id));

/** What the chosen handling of a text does, in one line. */
function planLine(model: Board, option: TextOption, selected: readonly string[]) {
  const others = option.variants.filter(id => !selected.includes(id));
  switch (option.handling) {
    case 'own': return `Saves to ${option.files.join(', ')}.`;
    case 'shared': return `Saves to ${option.files.join(', ')}. Changes ${variantNames(model, option.variants)}.`
      + (others.length ? ` Also changes ${variantNames(model, others)}.` : '');
    case 'override': return `Saves overrides to ${option.files.join(', ')}. Only ${variantNames(model, option.variants)} change.`;
    case 'data': return `${option.reason ?? 'The text is shared data.'} Saves to ${option.files.join(', ')}. Changes ${variantNames(model, option.variants)}.`;
    case 'request': return `Needs an agent: ${option.reason ?? 'no exact edit fits.'}`;
  }
}

function alternativeLabel(model: Board, option: TextOption, selected: readonly string[]) {
  const others = option.variants.filter(id => !selected.includes(id));
  switch (option.handling) {
    case 'shared': return others.length ? `Edit the shared file instead (also changes ${variantNames(model, others)})` : 'Edit the shared file instead';
    case 'override': return 'Change only the selected variants';
    case 'own': return 'Edit the variant files';
    case 'data': return 'Edit the shared data';
    case 'request': return 'Ask an agent instead';
  }
}

type TextGroup = Edits['groups'][number];

/** A text draft group: where the text is, how Save changes it, and the other ways to change it. */
function textGroupView(h: Html.H<Message>, model: Board, group: TextGroup, editable: boolean) {
  return h.div.key(group.plan + group.after).class('text-group').attrs({ role: 'group', 'aria-label': `Text ${group.before}` }).children(
    h.p(`${group.before} → `, h.strong(group.after)),
    h.p.class('where').children(variantNames(model, group.variants), ' · ', h.code(group.entries[0].path)),
    h.p.class('plan').children(!group.planned || group.planned.options === null ? 'Finding the text in source…'
      : group.planned.error ?? (group.chosen ? planLine(model, group.chosen, group.variants) : '')),
    editable && h.div.class('actions').children(
      group.options.filter(option => option !== group.chosen).map(option => h.button.key(option.handling).class('link')
        .attr('type', 'button').on('click', Message.TextHandlingChosen({ key: group.plan, handling: option.handling }))
        .children(alternativeLabel(model, option, group.variants))),
      h.button.class('remove').attrs({ type: 'button', 'aria-label': `Remove text change ${group.before}` })
        .on('click', Message.RemoveMany({ ids: group.entries.map(change => change.id) })).children('✕'),
    ),
  );
}

/** The Edits row: every style and exact text draft of the app, saved as one bundle. */
function editsRow(h: Html.H<Message>, model: Board, edits: Edits) {
  const { styles, groups, entries, running, failed } = edits;
  const done = model.finished.includes('edits');
  const state: State = done ? 'accepted' : running ? 'processing' : failed ? 'failed' : 'idle';
  const label = done ? 'Saved' : running ? 'Saving edits' : failed ? `Save ${failed.status}. Save again` : 'Save edits';
  const variants = appFor(model.app).groups.filter(group => styles.some(change => change.variant === group.id));
  return h.div.class('row').attrs({ role: 'group', 'aria-label': 'Edits', 'data-state': state }).children(
    h.details.children(
      h.summary('Edits ', h.span.class('count').children(`· ${entries.length}`)),
      failed && h.p.class('reason').children(failed.reason ?? `Save ${failed.status}.`),
      variants.map(group => h.section.key(group.id).attr('aria-label', `${group.name} edits`).children(
        h.h3(group.name),
        changeList(h, styles.filter(change => change.variant === group.id), !running, model.unsaved),
      )),
      groups.filter(group => group.chosen?.handling !== 'request').map(group => textGroupView(h, model, group, !running)),
    ),
    h.div.class('row-actions').children(
      done ? stateIcon(h, model, 'edits:save', label, Check, 'accepted')
        : running ? stateIcon(h, model, 'edits:save', label, LoaderCircle, 'processing')
        : iconButton(h, model, 'edits:save', label, Save, entries.length && model.queue ? Message.SaveEdits() : null, { state }),
      iconButton(h, model, 'edits:discard', 'Discard edits', X,
        running || done ? null : Message.RemoveMany({ ids: entries.map(change => change.id) })),
    ),
  );
}

type AgentRow = {
  key: string;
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

function agentRows(model: Board, edits: Edits): AgentRow[] {
  const queue = model.queue;
  const requestOf = (batch: BatchRecord) => batch.kind === 'agent'
    ? queue?.requests.find(request => request.id === batch.input.requests[0].id && request.revision === batch.input.requests[0].revision) ?? null
    : null;
  // A committed batch stays for a moment in its done state.
  const open = (queue?.batches ?? []).filter(batch => batch.kind === 'agent' && batch.input.app === model.app
    && (!closedBatchStatuses.includes(batch.status) || model.finished.includes(batch.id)));
  const sent = open.map(batch => {
    const changes = requestOf(batch)?.submission.changes ?? [];
    return { key: batch.id, label: labelOf(changes), changes, ids: [], batch, proposal: null, reason: batch.reason, text: null,
      kind: batch.kind === 'agent' ? batch.input.kind : 'note' as const };
  });
  const proposals = (queue?.requests ?? []).filter(request => request.submission.app === model.app && request.status === 'proposed')
    .map(request => ({
      key: request.id, label: labelOf(request.submission.changes), changes: request.submission.changes, ids: [],
      batch: null, proposal: request, reason: 'An agent proposed this change.', text: null, kind: changeKind(request.submission.changes[0]),
    }));
  // The notes of one action (one group) are one row: Send, Remove, and Reveal apply to all of them.
  const grouped = new Map<string, LocalDraft[]>();
  for (const change of unsubmitted(model.changes, model.queue)) {
    if (change.app !== model.app || changeKind(change) !== 'note') continue;
    const key = change.group ?? change.id;
    grouped.set(key, [...grouped.get(key) ?? [], change]);
  }
  const notes = [...grouped.values()].map(changes => ({
    key: changes[0].id, label: labelOf(changes), changes, ids: changes.map(change => change.id), batch: null, proposal: null, reason: null, text: null,
    kind: 'note' as const,
  }));
  const texts = edits.groups.filter(group => group.chosen?.handling === 'request').map(group => ({
    key: group.plan + group.after, label: `Text ${group.before}`, changes: group.entries, ids: group.entries.map(change => change.id),
    batch: null, proposal: null, reason: null, text: group, kind: 'text' as const,
  }));
  return [...sent, ...proposals, ...notes, ...texts];
}

const batchLabels: Record<BatchRecord['status'], string> = {
  queued: 'waiting for the agent', claimed: 'agent working', candidate: 'ready to accept', blocked: 'blocked', accepting: 'committing',
  prepared: 'not committed', integrated: 'committed', stale: 'main changed', failed: 'checks failed', rejected: 'withdrawn', withdrawn: 'withdrawn',
};

/** The agent that does a request of this kind, for example "claude-haiku-5-5 · effort low · quick procedure", or null. */
export function agentOf(model: Board, kind: RequestKind) {
  const agent = model.queue?.agents?.[kind];
  if (!agent) return null;
  return [agent.model, ...Object.entries(agent.options).map(([key, value]) => `${key} ${value}`), `${agent.procedure} procedure`].join(' · ');
}

function agentRow(h: Html.H<Message>, model: Board, row: AgentRow) {
  const { batch } = row;
  const agent = agentOf(model, row.kind);
  const status = batch?.status ?? null;
  const ref = batch ? { id: batch.id, revision: batch.revision } : null;
  const problem = status === 'blocked' || status === 'failed' || status === 'stale';
  const done = batch !== null && model.finished.includes(batch.id);
  const committing = status === 'accepting' || status === 'prepared' || (batch !== null && model.accepting.includes(batch.id));
  const state: State = !batch ? 'idle' : done ? 'accepted' : status === 'queued' || committing ? 'processing' : problem ? 'failed' : 'agent';
  const action = (kind: 'verify' | 'reject' | 'withdraw' | 'resubmit') => ref && !model.queueBusy
    ? Message.BatchAction({ action: kind, ref, candidate: kind === 'verify' ? batch!.candidate : null }) : null;
  const id = (part: string) => `agent:${row.key}:${part}`;
  // Null while the queue is busy: Send again is then off, not a button that does nothing.
  const resubmit = action('resubmit');

  // One state button, like Save on the Edits row: Send, then the spinner while the batch waits and while the agent works,
  // then Accept (a save), then the spinner while the queue commits, then the green check.
  const main = !batch
    ? iconButton(h, model, id('state'), row.proposal ? 'Authorize and send to the agent' : 'Send to the agent', Send,
      model.queueBusy || !model.queue ? null : row.proposal ? Message.AuthorizeProposal({ request: row.proposal }) : Message.SendDrafts({ ids: [...row.ids] }))
    : done ? stateIcon(h, model, id('state'), 'Committed', Check, 'accepted')
    : committing ? stateIcon(h, model, id('state'), 'Committing', LoaderCircle, 'processing')
    : status === 'queued' ? stateIcon(h, model, id('state'), 'Waiting for the agent', LoaderCircle, 'processing')
    : status === 'claimed' ? stateIcon(h, model, id('state'), 'The agent is working', LoaderCircle, 'agent')
    : status === 'candidate' ? iconButton(h, model, id('state'), 'Accept and commit', Save, action('verify'))
    : stateIcon(h, model, id('state'), `${batchLabels[status!]}: ${row.reason ?? ''}`.trim(), TriangleAlert, 'failed');
  const remove = !batch
    ? row.proposal ? null : iconButton(h, model, id('remove'), 'Remove', X, Message.RemoveMany({ ids: [...row.ids] }))
    : iconButton(h, model, id('remove'), status === 'candidate' ? 'Withdraw: reject the result' : 'Withdraw',
      Undo2, done || committing ? null : status === 'candidate' ? action('reject') : ['queued', 'blocked', 'stale', 'failed'].includes(status!) ? action('withdraw') : null);

  const live = status === 'claimed';
  const comparable = live || (batch?.candidate != null && (status === 'candidate' || problem));
  const compared = !model.map.open && model.compare?.ref.id === batch?.id && model.compare?.ref.revision === batch?.revision;
  return h.div.key(row.key).class('row').attrs({ role: 'group', 'aria-label': row.label, 'data-state': state }).children(
    h.details.children(
      h.summary(row.label, ' ', h.span.class('status').children('· ' + (committing && !done ? 'committing' : status ? batchLabels[status] : row.proposal ? 'proposed' : 'not sent'))),
      row.text ? textGroupView(h, model, row.text, true) : changeList(h, row.changes),
      row.reason && h.p.class('reason').children(row.reason),
      agent && h.p.class('agent').children(`Agent: ${agent}`),
      batch && (comparable || problem) && h.div.class('actions').children(
        ref && !model.compare && model.queue && proposalForPage(model, model.queue, batch)
          && Button(h, { onPress: Message.PreviewBatch({ ref }) }).children('Show proposal'),
        comparable && ref && Button(h, {
          onPress: compared ? Message.CompareClosed()
            : Message.CompareBatch({ ref, candidate: live ? null : batch.candidate, variant: batch.input.variants[0] }),
        }).attr('aria-pressed', compared ? 'true' : 'false').children(live ? 'Watch' : 'Compare'),
        problem && Button(h, { props: { disabled: !resubmit }, onPress: resubmit ?? undefined }).children('Send again'),
        status === 'blocked' && batch.scope !== 'shared' && ref && Button(h, {
          props: { disabled: model.queueBusy }, onPress: Message.RequestSharedChange({ ref }),
        }).children('Request shared change'),
      ),
    ),
    h.div.class('row-actions').children(main, remove),
  );
}

/** Closed batches and requests. A request whose batch was withdrawn can come back as a draft. */
function historyView(h: Html.H<Message>, model: Board) {
  const queue = model.queue;
  const batches = (queue?.batches ?? []).filter(batch => batch.input.app === model.app && closedBatchStatuses.includes(batch.status));
  const requests = (queue?.requests ?? []).filter(request => request.submission.app === model.app &&
    (request.status === 'withdrawn' || request.status === 'closed' || (request.status === 'sent' && queue &&
      closedBatchStatuses.includes(batchOfRequest(queue.batches, request)?.status ?? 'queued'))));
  const editable = (request: RequestRecord) => {
    const batch = queue && request.status === 'sent' ? batchOfRequest(queue.batches, request) : null;
    return request.status === 'closed' || (batch !== null && (batch.status === 'rejected' || batch.status === 'withdrawn'));
  };
  if (!batches.length && !requests.length) return null;
  return h.section.class('queue-history').attr('aria-label', 'History').children(
    h.details.children(
      h.summary('History ', h.span.class('status').children(`· ${batches.length + requests.length}`)),
      batches.map(batch => h.details.key(batch.id + ':' + batch.revision).class('request batch').children(
        h.summary(batch.kind === 'edit' ? `Edits · ${batch.input.styles.length + batch.input.texts.length}`
          : batch.kind === 'text' ? `Text · ${batch.input.before} → ${batch.input.after}` : `${batch.input.kind} · ${batch.input.variants.join(', ')}`,
        ' ', h.span.class('status').children('· ' + batchLabels[batch.status])),
        batch.commit && batch.status === 'integrated' && h.p('Commit ', h.code(batch.commit.slice(0, 7))),
        batch.reason && h.p(batch.reason),
      )),
      requests.map(request => h.details.key(request.id + ':' + request.revision).class('request').children(
        h.summary(request.submission.changes[0].element.label, ' ', h.span.class('status').children('· ' + (request.status === 'sent' && queue
          ? batchLabels[batchOfRequest(queue.batches, request)?.status ?? 'queued'] : request.status))),
        changeList(h, request.submission.changes),
        editable(request) && h.div.class('actions').children(Button(h, {
          props: { disabled: model.queueBusy }, onPress: Message.EditRequest({ request }),
        }).children('Edit and resubmit')),
      )),
    ),
  );
}

export function changesView(h: Html.H<Message>, model: Board) {
  const notice = typeof model.status === 'string' ? { tone: 'info', text: model.status } : model.status;
  const feedback = (tone: string, text: string) => h.p.class('feedback').attrs({
    role: 'status', 'aria-live': tone === 'error' ? 'assertive' : 'polite', 'data-tone': tone,
  }).children(text && icon(h, tone === 'error' ? TriangleAlert : tone === 'success' ? Check : Info, { size: 16 }), text);
  const edits = editsOf(model);
  const rows = agentRows(model, edits);
  const showEdits = edits.entries.length > 0 || edits.running || edits.failed !== null || model.finished.includes('edits');
  return [h.section.class('changes').attr('aria-labelledby', 'changes-title').children(
    h.h2.id('changes-title').children('Changes', model.view === 'map' && h.span.class('count').children(` · ${appFor(model.app).name}`)),
    model.storageFailed && feedback('error', 'Could not update browser storage. Reloading may lose changes or restore old drafts.'),
    model.syncError && feedback('error', `Cannot refresh the queue. ${model.syncError}`),
    feedback(notice.tone, notice.text),
    model.changes.some(change => change.app === model.app && (change.style || change.text)) && h.label.class('toggle').children(
      h.input.attr('type', 'checkbox').checked(model.showChanges).on('change', ({ checked }) => Message.ShowChanges({ show: checked })),
      'Show changes in previews',
    ),
    showEdits && editsRow(h, model, edits),
    rows.map(row => agentRow(h, model, row)),
    !showEdits && !rows.length && h.p.class('hint').children('No pending changes. Save commits edits. Send forwards notes to an agent.'),
  ), historyView(h, model)];
}
