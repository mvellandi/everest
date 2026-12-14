// The agent rows of an app, their numbers, and their state: the Changes panel and the Map pins read them
// (private plans: product/note-pins.md).
import { expect, it } from 'vitest';
import { agentRows, rowStatus } from '../../src/workspace/review/agent-rows.ts';
import type { Board } from '../../src/workspace/review/board-state.ts';
import type { LocalDraft } from '../../src/workspace/review/change-set.ts';
import type { BatchRecord, QueueView, RequestRecord } from '../../src/workspace/review/queue/protocol.ts';
import { baseCommit, styleSubmission } from '../support/queue-fixtures.ts';
import { clubWebApp, twitterApp, type AppId } from '../../src/workspace/apps.ts';


const note = (id: string, app: AppId = clubWebApp.id, group: string | null = null): LocalDraft => ({
  ...styleSubmission.changes[0], id, app, style: null, note: `Note ${id}`, group,
});
const request = (id: string, status: RequestRecord['status'], changes: readonly LocalDraft[]): RequestRecord =>
  ({ id, revision: 1, submission: { ...styleSubmission, key: id, changes: changes.map(change => ({ ...change, theme: 'light' })) }, status });
const batch = (id: string, status: BatchRecord['status'], requestId: string, app: AppId = clubWebApp.id): BatchRecord => ({
  id, revision: 1, seq: 1, status, at: 1, attempt: 1, owner: null, expiresAt: null, candidate: null, files: [],
  head: null, commit: null, reason: null, scope: 'variant/club-web/field-quest', base: baseCommit,
  kind: 'agent', input: { app, variants: ['field-quest'], kind: 'note', requests: [{ id: requestId, revision: 1 }] },
});
/** The rows read only these fields of the board. */
const model = (changes: readonly LocalDraft[], requests: RequestRecord[] = [], batches: BatchRecord[] = [], finished: string[] = []) =>
  ({ changes, finished, accepting: [], queue: { commit: baseCommit, requests, batches, agents: null } satisfies QueueView }) as unknown as Board;

it('numbers the rows of each app from 1, in Changes order: sent, proposed, not sent', () => {
  const sent = note('sent');
  const m = model([note('a'), note('b'), note('t', twitterApp.id), sent],
    [request('r-sent', 'sent', [sent]), request('r-proposed', 'proposed', [note('p')])], [batch('b-sent', 'claimed', 'r-sent')]);
  expect(agentRows(m, 'club-web').map(row => [row.number, row.key])).toEqual([[1, 'b-sent'], [2, 'r-proposed'], [3, 'a'], [4, 'b']]);
  expect(agentRows(m, 'twitter').map(row => [row.number, row.key])).toEqual([[1, 't']]);
});

it('keeps the notes of one group in one row', () => {
  const rows = agentRows(model([note('a', clubWebApp.id, 'g'), note('b', clubWebApp.id, 'g')]), 'club-web');
  expect(rows.map(row => row.ids)).toEqual([['a', 'b']]);
});

it('a closed batch has no row, except in its done state; a failed batch stays open', () => {
  const sent = note('sent');
  const requests = [request('r', 'sent', [sent])];
  expect(agentRows(model([sent], requests, [batch('b', 'integrated', 'r')]), 'club-web')).toEqual([]);
  const done = model([sent], requests, [batch('b', 'integrated', 'r')], ['b']);
  expect(agentRows(done, 'club-web').map(row => rowStatus(done, row).state)).toEqual(['accepted']);
  const failed = model([sent], requests, [batch('b', 'failed', 'r')]);
  expect(agentRows(failed, 'club-web').map(row => rowStatus(failed, row))).toMatchObject([{ state: 'failed', label: 'checks failed' }]);
});

it('tells a result that waits for the reviewer from an agent that works', () => {
  const sent = note('sent');
  const status = (state: BatchRecord['status']) => {
    const m = model([sent], [request('r', 'sent', [sent])], [batch('b', state, 'r')]);
    const [row] = agentRows(m, 'club-web');
    const { state: rowState, label } = rowStatus(m, row!);
    return [rowState, label];
  };
  expect(status('queued')).toEqual(['processing', 'waiting for the agent']);
  expect(status('claimed')).toEqual(['agent', 'agent working']);
  expect(status('candidate')).toEqual(['ready', 'ready to accept']);
  const m = model([note('a')]);
  expect(rowStatus(m, agentRows(m, 'club-web')[0]!)).toMatchObject({ state: 'idle', label: 'not sent' });
});
