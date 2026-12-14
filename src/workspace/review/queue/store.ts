import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Schema } from 'effect';
import {
  BatchEvent, BatchRecord, QueueError, RequestRecord, decode, Submission, validateSubmission,
  type AgentInput, type EditInput, type BatchStatus, type Reference, type TextEdit,
} from './protocol.ts';

const schema = `
PRAGMA busy_timeout = 5000;
CREATE TABLE IF NOT EXISTS revisions (
  id TEXT NOT NULL, revision INTEGER NOT NULL, submission_key TEXT NOT NULL UNIQUE, submission TEXT NOT NULL,
  PRIMARY KEY (id, revision)
) STRICT;
CREATE TABLE IF NOT EXISTS transitions (
  seq INTEGER PRIMARY KEY, id TEXT NOT NULL, revision INTEGER NOT NULL, status TEXT NOT NULL, at INTEGER NOT NULL,
  token TEXT, expires_at INTEGER, report TEXT, reason TEXT,
  FOREIGN KEY (id, revision) REFERENCES revisions (id, revision)
) STRICT;
CREATE INDEX IF NOT EXISTS transitions_revision ON transitions (id, revision, seq);
CREATE TABLE IF NOT EXISTS batch_revisions (
  id TEXT NOT NULL, revision INTEGER NOT NULL, kind TEXT NOT NULL, scope TEXT NOT NULL, base TEXT NOT NULL, input TEXT NOT NULL,
  PRIMARY KEY (id, revision)
) STRICT;
CREATE TABLE IF NOT EXISTS batch_events (
  seq INTEGER PRIMARY KEY, id TEXT NOT NULL, revision INTEGER NOT NULL, status TEXT NOT NULL, at INTEGER NOT NULL,
  attempt INTEGER NOT NULL, owner TEXT, token TEXT, expires_at INTEGER, candidate TEXT, files TEXT NOT NULL,
  head TEXT, commit_sha TEXT, reason TEXT,
  FOREIGN KEY (id, revision) REFERENCES batch_revisions (id, revision)
) STRICT;
CREATE INDEX IF NOT EXISTS batch_events_revision ON batch_events (id, revision, seq);
`;

const batchWithStatus = `
SELECT r.kind, r.scope, r.base, r.input, e.*
FROM batch_revisions r JOIN batch_events e ON e.seq = (
  SELECT MAX(seq) FROM batch_events WHERE id = r.id AND revision = r.revision
)
WHERE r.revision = (SELECT MAX(revision) FROM batch_revisions WHERE id = r.id)`;

/** Rows as SQLite gives them. Only `stored` turns a row into a record: the other code reads a row's id and status. */
type EventRow = {
  seq: number; id: string; revision: number; status: string; at: number; attempt: number; owner: string | null;
  token: string | null; expires_at: number | null; candidate: string | null; files: string; head: string | null;
  commit_sha: string | null; reason: string | null;
};
type BatchRow = EventRow & { kind: string; scope: string; base: string; input: string };

/**
 * Every read decodes the stored row with the schema of the protocol. A row that does not decode is a fault of the
 * queue, not of the request: status 500, with the row named, before the record reaches the board or an agent.
 *
 * Decoding also migrates earlier rows. Rows from before 2026-12-13 store the app's name as `app`: `AppRef` reads it
 * as the app ID. The stored rows stay as they are, so revisions, submission keys, and the event ledger keep their
 * original values.
 */
function stored<S extends Schema.Decoder<unknown>>(schema: S, row: string, read: () => unknown): S['Type'] {
  try {
    return Schema.decodeUnknownSync(schema)(read());
  } catch (error) {
    throw new QueueError(`The stored ${row} is not valid: ${error instanceof Error ? error.message : String(error)}`, 500);
  }
}

const eventFields = (row: EventRow) => ({
  seq: row.seq, id: row.id, revision: row.revision, status: row.status, at: row.at, attempt: row.attempt, owner: row.owner,
  expiresAt: row.expires_at, candidate: row.candidate, files: JSON.parse(row.files), head: row.head, commit: row.commit_sha,
  reason: row.reason,
});

const batchEvent = (row: EventRow) => stored(BatchEvent, `event ${row.seq} of batch ${row.id}`, () => eventFields(row));

const batchRecord = (row: BatchRow) => stored(BatchRecord, `batch ${row.id} revision ${row.revision}`,
  () => ({ ...eventFields(row), kind: row.kind, scope: row.scope, base: row.base, input: JSON.parse(row.input) }));

/** Statuses after which a batch takes no more work. */
const closedBatch: readonly BatchStatus[] = ['integrated', 'rejected', 'withdrawn'];
const requestStatuses: readonly RequestRecord['status'][] = ['proposed', 'queued', 'sent', 'withdrawn', 'superseded'];

const revisionWithStatus = `
SELECT r.id, r.revision, r.submission, t.status
FROM revisions r JOIN transitions t ON t.seq = (
  SELECT MAX(seq) FROM transitions WHERE id = r.id AND revision = r.revision
)`;

type Row = { id: string; revision: number; submission: string; status: string };

function record(row: Row): RequestRecord {
  // A status from before agent batches (claimed, applied, verified, …) reads as closed.
  const status = (requestStatuses as readonly string[]).includes(row.status) ? row.status : 'closed';
  return stored(RequestRecord, `request ${row.id} revision ${row.revision}`,
    () => ({ id: row.id, revision: row.revision, submission: JSON.parse(row.submission), status }));
}

export function openQueue(path: string, clock = Date.now, leaseMs = 30 * 60_000) {
  const db = new DatabaseSync(path);
  try {
    db.exec(schema);
  } catch (error) {
    db.close();
    throw error;
  }
  const all = db.prepare(`${revisionWithStatus} ORDER BY r.rowid DESC`);
  const current = db.prepare(`${revisionWithStatus} WHERE r.id = ? ORDER BY r.revision DESC LIMIT 1`);
  const byKey = db.prepare(`${revisionWithStatus} WHERE r.submission_key = ?`);
  const insert = db.prepare('INSERT INTO revisions (id, revision, submission_key, submission) VALUES (?, ?, ?, ?)');
  const event = db.prepare('INSERT INTO transitions (id, revision, status, at) VALUES (?, ?, ?, ?)');
  const batchesAll = db.prepare(`${batchWithStatus} ORDER BY e.seq DESC`);
  const batchById = db.prepare(`${batchWithStatus} AND r.id = ?`);
  const batchesExpired = db.prepare(`${batchWithStatus} AND e.status = 'claimed' AND e.expires_at <= ?`);
  const batchLedger = db.prepare('SELECT * FROM batch_events WHERE id = ? ORDER BY seq');
  const batchRevision = db.prepare('INSERT INTO batch_revisions (id, revision, kind, scope, base, input) VALUES (?, ?, ?, ?, ?, ?)');
  const batchEventInsert = db.prepare(`INSERT INTO batch_events
    (id, revision, status, at, attempt, owner, token, expires_at, candidate, files, head, commit_sha, reason)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

  /** Appends the batch's next state. Fields not named keep their value, except the claim and the reason. */
  function moveBatch(row: BatchRow, status: BatchStatus, now: number, patch: Partial<EventRow> = {}) {
    const next = { ...row, owner: null, token: null, expires_at: null, reason: null, ...patch };
    batchEventInsert.run(row.id, next.revision, status, now, next.attempt, next.owner, next.token, next.expires_at,
      next.candidate, next.files, next.head, next.commit_sha, next.reason);
  }

  /** The current row of a batch, after its record decodes. A transition writes the next row from it. */
  function requireBatch(ref: typeof Reference.Type, statuses: readonly BatchStatus[]) {
    const row = batchById.get(ref.id) as BatchRow | undefined;
    if (!row) throw new QueueError('Batch not found.', 404);
    const batch = batchRecord(row);
    if (batch.revision !== ref.revision) throw new QueueError('Batch revision is obsolete.', 409);
    if (!statuses.includes(batch.status)) throw new QueueError(`The batch is ${batch.status}.`, 409);
    return Object.assign(row, { batch });
  }

  const currentBatch = (id: string) => batchRecord(batchById.get(id) as BatchRow);

  function write(ref: typeof Reference.Type, status: RequestRecord['status'], now: number) {
    event.run(ref.id, ref.revision, status, now);
  }

  /** The newest agent batch that holds the request revision. */
  function batchOf(ref: typeof Reference.Type) {
    return (batchesAll.all() as BatchRow[]).map(batchRecord).find(batch => batch.kind === 'agent' &&
      batch.input.requests.some(request => request.id === ref.id && request.revision === ref.revision));
  }

  function transaction<A>(operation: (now: number) => A): A {
    db.exec('BEGIN IMMEDIATE');
    try {
      const now = clock();
      for (const row of batchesExpired.all(now) as BatchRow[]) moveBatch(row, 'queued', now);
      const result = operation(now);
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function latest(id: string) {
    return current.get(id) as Row | undefined;
  }

  function requireCurrent(ref: typeof Reference.Type) {
    const row = latest(ref.id);
    if (!row) throw new QueueError('Request not found.', 404);
    if (record(row).revision !== ref.revision) throw new QueueError('Request revision is obsolete.', 409);
    return row;
  }

  const batches = {
    list: () => transaction(() => (batchesAll.all() as BatchRow[]).map(batchRecord)),
    get: (id: string) => transaction(() => {
      const row = batchById.get(id) as BatchRow | undefined;
      return row ? batchRecord(row) : null;
    }),
    ledger: (id: string) => transaction(() => (batchLedger.all(id) as EventRow[]).map(batchEvent)),
    create: (input: { kind: 'text'; scope: string; base: string; input: TextEdit } | { kind: 'edit'; scope: string; base: string; input: EditInput }) =>
      transaction(now => createBatch(input, now)),
    /** A worker takes a queued batch. Each claim is a new attempt; the token proves the claim. */
    claim(ref: typeof Reference.Type, worker: string, lease = leaseMs) {
      return transaction(now => {
        const row = requireBatch(ref, ['queued']);
        const token = randomUUID();
        moveBatch(row, 'claimed', now, { attempt: row.attempt + 1, owner: worker, token, expires_at: now + lease });
        return { batch: currentBatch(ref.id), token };
      });
    },
    /** The batch, if the token is its current claim. An expired claim is no claim. */
    requireClaim: (ref: typeof Reference.Type, token: string) => transaction(() => {
      const row = requireBatch(ref, ['claimed']);
      if (row.token !== token) throw new QueueError('Claim is inactive.', 409);
      return currentBatch(ref.id);
    }),
    /** Ends a claim now, for a worker that stopped. The batch returns to the queue, as after lease expiry. */
    release: (ref: typeof Reference.Type) => transaction(now => {
      moveBatch(requireBatch(ref, ['claimed']), 'queued', now);
      return currentBatch(ref.id);
    }),
    /** The current claim reports its candidate. A candidate outside the write scope is blocked. */
    report(ref: typeof Reference.Type, token: string, candidate: { commit: string; files: readonly string[] }, write: (path: string) => boolean,
      note: string | null = null) {
      return transaction(now => {
        const row = requireBatch(ref, ['claimed']);
        if (row.token !== token) throw new QueueError('Claim is inactive.', 409);
        const outside = candidate.files.filter(path => !write(path));
        const inScope = candidate.files.length > 0 && outside.length === 0;
        moveBatch(row, inScope ? 'candidate' : 'blocked', now, {
          candidate: candidate.commit, files: JSON.stringify(candidate.files),
          reason: inScope ? note : candidate.files.length ? `The candidate changes files outside ${row.scope}: ${outside.join(', ')}.` : 'The candidate changes no file.',
        });
        return currentBatch(ref.id);
      });
    },
    /** The current claim could not make a candidate. */
    block(ref: typeof Reference.Type, token: string, reason: string) {
      return transaction(now => {
        const row = requireBatch(ref, ['claimed']);
        if (row.token !== token) throw new QueueError('Claim is inactive.', 409);
        moveBatch(row, 'blocked', now, { reason });
        return currentBatch(ref.id);
      });
    },
    /** The Verify decision. It names the candidate the reviewer saw. The write scope is checked again. */
    verify(ref: typeof Reference.Type, candidate: string, write: (path: string) => boolean) {
      return transaction(now => {
        const row = requireBatch(ref, ['candidate']);
        if (row.batch.candidate !== candidate) throw new QueueError('The candidate changed. Review it again.', 409);
        if (!row.batch.files.every(write)) throw new QueueError('The candidate changes files outside its scope.', 409);
        moveBatch(row, 'accepting', now);
        return currentBatch(ref.id);
      });
    },
    reject: (ref: typeof Reference.Type) => transaction(now => {
      moveBatch(requireBatch(ref, ['candidate']), 'rejected', now);
      return currentBatch(ref.id);
    }),
    withdraw: (ref: typeof Reference.Type) => transaction(now => {
      moveBatch(requireBatch(ref, ['queued', 'candidate', 'blocked', 'stale', 'failed']), 'withdrawn', now);
      return currentBatch(ref.id);
    }),
    /** A new revision of the same input on a new base. It replaces the previous revision. */
    resubmit(ref: typeof Reference.Type, base: string) {
      return transaction(now => {
        const row = requireBatch(ref, ['candidate', 'blocked', 'stale', 'failed', 'rejected', 'withdrawn']);
        batchRevision.run(row.id, row.revision + 1, row.kind, row.scope, base, row.input);
        batchEventInsert.run(row.id, row.revision + 1, 'queued', now, row.attempt, null, null, null, null, '[]', null, null, null);
        return currentBatch(ref.id);
      });
    },
    /** The result of applying the change to the current head and running the checks. */
    prepared(ref: typeof Reference.Type, result: { status: 'prepared' | 'stale' | 'failed'; head: string; commit?: string; reason?: string }) {
      return transaction(now => {
        moveBatch(requireBatch(ref, ['accepting']), result.status, now, {
          head: result.head, commit_sha: result.commit ?? null, reason: result.reason ?? null,
        });
        return currentBatch(ref.id);
      });
    },
    /** Main moved after prepare: prepare again. */
    reprepare: (ref: typeof Reference.Type) => transaction(now => {
      moveBatch(requireBatch(ref, ['prepared']), 'accepting', now, { head: null, commit_sha: null });
      return currentBatch(ref.id);
    }),
    /** The git write could not run, for example because uncommitted edits touch the same files. */
    note: (ref: typeof Reference.Type, reason: string) => transaction(now => {
      const row = requireBatch(ref, ['prepared']);
      moveBatch(row, 'prepared', now, { reason });
      return currentBatch(ref.id);
    }),
    /** Records the integrated commit. */
    record: (ref: typeof Reference.Type) => transaction(now => {
      moveBatch(requireBatch(ref, ['prepared']), 'integrated', now);
      return currentBatch(ref.id);
    }),
  };

  function createBatch(input: { kind: BatchRecord['kind']; scope: string; base: string; input: TextEdit | AgentInput | EditInput }, now: number) {
    const id = randomUUID();
    batchRevision.run(id, 1, input.kind, input.scope, input.base, JSON.stringify(input.input));
    batchEventInsert.run(id, 1, 'queued', now, 0, null, null, null, null, '[]', null, null, null);
    return currentBatch(id);
  }

  return {
    close: () => db.close(),
    batches,
    list: () => transaction(() => (all.all() as Row[]).map(record)),
    get: (ref: typeof Reference.Type) => transaction(() => record(requireCurrent(ref))),
    submit(input: unknown, accept: (submission: Submission) => void = () => {}) {
      const submission = decode(Submission, input);
      validateSubmission(submission);
      const json = JSON.stringify(submission);
      return transaction(now => {
        const existing = byKey.get(submission.key) as Row | undefined;
        if (existing) {
          // Compare with the stored snapshot decoded now, so that a retry from before the app ID change still matches.
          if (existing.submission !== json && JSON.stringify(record(existing).submission) !== json) throw new QueueError('Submission key already belongs to a different snapshot.', 409);
          return record(existing);
        }
        accept(submission);
        let ref: typeof Reference.Type = { id: randomUUID(), revision: 1 };
        if (submission.replaces) {
          const previous = requireCurrent(submission.replaces);
          const original = record(previous);
          // A sent request is replaceable only after its batch was rejected or withdrawn, so no open batch
          // can still integrate the old revision.
          const batch = original.status === 'sent' ? batchOf(previous) : undefined;
          if (original.submission.app !== submission.app || original.submission.variant !== submission.variant ||
              !['proposed', 'queued', 'sent', 'closed'].includes(original.status) ||
              (batch && batch.status !== 'rejected' && batch.status !== 'withdrawn')) {
            throw new QueueError(batch && !closedBatch.includes(batch.status)
              ? 'Its batch is open. Withdraw the batch first.' : 'This revision cannot replace the current request.', 409);
          }
          if (submission.authorization === 'proposal' && original.submission.authorization !== 'proposal') {
            throw new QueueError('An agent proposal cannot replace an authorized request.', 409);
          }
          write(previous, 'superseded', now);
          ref = { id: previous.id, revision: previous.revision + 1 };
        }
        insert.run(ref.id, ref.revision, submission.key, json);
        write(ref, submission.authorization === 'proposal' ? 'proposed' : 'queued', now);
        return record(latest(ref.id)!);
      });
    },
    withdraw(ref: typeof Reference.Type) {
      return transaction(now => {
        const row = requireCurrent(ref);
        if (!['proposed', 'queued'].includes(row.status)) {
          throw new QueueError('Only a proposed or queued request can be withdrawn. Withdraw a sent request with its batch.', 409);
        }
        write(row, 'withdrawn', now);
        return record(latest(ref.id)!);
      });
    },
    /**
     * Send to agent: makes one agent batch per group and marks its requests sent, in one transaction. Every request
     * must still be the current, queued revision, so a request is in at most one batch.
     */
    dispatch(groups: readonly { scope: string; input: AgentInput }[], base: string) {
      return transaction(now => groups.map(group => {
        for (const ref of group.input.requests) {
          const row = requireCurrent(ref);
          if (row.status !== 'queued') throw new QueueError('A request is no longer queued. Reload the board.', 409);
          write(ref, 'sent', now);
        }
        return createBatch({ kind: 'agent', scope: group.scope, base, input: group.input }, now);
      }));
    },
  };
}
