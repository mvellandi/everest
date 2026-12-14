// Changes and queue records store the app ID (`club-web`), not the app's name (`Club Web`). Records from before
// 2026-12-13 have the name: reading them gives the ID, and the stored rows stay as they are (migration rules of the
// architecture review of 2026-12-13).
import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Schema } from 'effect';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppRef, appIdOf, clubWebApp, emailApp } from '../../src/workspace/apps.ts';
import { LocalDraft } from '../../src/workspace/review/change-set.ts';
import { appDirectory, decode, Submission } from '../../src/workspace/review/queue/protocol.ts';
import { openQueue } from '../../src/workspace/review/queue/store.ts';
import { styleSubmission } from '../support/queue-fixtures.ts';

/** The request as the board wrote it before the change: the app's name in the request and in each change. */
const legacy = {
  ...styleSubmission, key: 'legacy-draft', app: 'Club Web',
  changes: styleSubmission.changes.map(change => ({ ...change, app: 'Club Web' })),
};
const legacyEdit = {
  app: 'Club Web', variants: ['field-quest'], styles: [],
  texts: [{ app: 'Club Web', variants: ['field-quest'], before: 'Field notes', after: 'Trail notes', handling: 'own' }],
};

describe('app ID', () => {
  it('reads an app name from an earlier record as the app ID, and keeps other values for the checks', () => {
    expect(appIdOf('Club Web')).toBe('club-web');
    expect(appIdOf('Twitter profile')).toBe('twitter');
    expect(appIdOf('club-web')).toBe('club-web');
    expect(appIdOf('Unknown')).toBe('Unknown');
    expect(Schema.decodeUnknownSync(AppRef)('Club Web')).toBe('club-web');
    expect(Schema.encodeSync(AppRef)(clubWebApp.id)).toBe('club-web');
    // A value that is neither an app name nor an app ID does not decode.
    expect(() => Schema.decodeUnknownSync(AppRef)('Unknown App')).toThrow();
    expect(appDirectory(clubWebApp.id)).toBe('club-web');
    expect(() => appDirectory(emailApp.id)).toThrow('does not support the app email');
  });

  it('loads a local draft and decodes a request that has the app name', () => {
    const draft = Schema.decodeUnknownSync(LocalDraft)(legacy.changes[0]);
    expect(draft.app).toBe('club-web');
    const submission = decode(Submission, legacy);
    expect(submission.app).toBe('club-web');
    expect(submission.changes.map(change => change.app)).toEqual(['club-web']);
  });
});

describe('queue records from before the app ID', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'everest-app-id-')); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  /** Writes rows as the earlier queue wrote them: the JSON has the app's name. */
  function legacyQueue() {
    const path = join(dir, 'queue.sqlite');
    openQueue(path).close();
    const db = new DatabaseSync(path);
    db.prepare('INSERT INTO revisions (id, revision, submission_key, submission) VALUES (?, 1, ?, ?)')
      .run('request-1', legacy.key, JSON.stringify(legacy));
    db.prepare("INSERT INTO transitions (id, revision, status, at) VALUES ('request-1', 1, 'queued', 1)").run();
    db.prepare("INSERT INTO batch_revisions (id, revision, kind, scope, base, input) VALUES ('batch-1', 1, 'edit', ?, ?, ?)")
      .run('variant/club-web/field-quest', 'a'.repeat(40), JSON.stringify(legacyEdit));
    db.prepare("INSERT INTO batch_events (id, revision, status, at, attempt, files) VALUES ('batch-1', 1, 'integrated', 1, 0, '[]')").run();
    db.close();
    return openQueue(path);
  }

  it('reads the app ID, keeps the stored rows, and accepts a retry of the earlier request', () => {
    const queue = legacyQueue();
    const [request] = queue.list();
    expect(request.submission.app).toBe('club-web');
    expect(request.submission.changes[0].app).toBe('club-web');
    const [batch] = queue.batches.list();
    expect(batch.input.app).toBe('club-web');
    expect(batch.kind === 'edit' && batch.input.texts[0].app).toBe('club-web');

    // A board that sent the request before the change retries with the same key: the queue returns the same record.
    expect(queue.submit(legacy)).toMatchObject({ id: 'request-1', revision: 1 });
    queue.close();

    const db = new DatabaseSync(join(dir, 'queue.sqlite'));
    const stored = db.prepare("SELECT submission FROM revisions WHERE id = 'request-1'").get() as { submission: string };
    expect(JSON.parse(stored.submission).app).toBe('Club Web');
    db.close();
  });
});
