import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  Operation, QueueError, decode, queuePath, requestJob, type AgentChoices, type AgentInput, type BatchRecord, type CandidateView, type RequestRecord,
} from './protocol.ts';
import type { batchEngine } from './batch-engine.ts';
import type { openQueue } from './store.ts';

export const loopbackHosts = ['localhost', '127.0.0.1', '[::1]'];
const loopbackAddresses = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];

async function readOperation(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 256 * 1024) {
      req.resume();
      throw new QueueError('Request exceeds 256 KB.', 413);
    }
    chunks.push(chunk);
  }
  let body: unknown;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new QueueError('Expected JSON.');
  }
  return decode(Operation, body);
}

/** One agent batch per request: one row on the board, one agent session. */
function agentGroups(requests: readonly RequestRecord[]) {
  return requests.map(request => {
    const { kind, scope } = requestJob(request.submission);
    const { app, variant } = request.submission;
    return { scope, input: { app, kind, variants: [variant] as [string], requests: [{ id: request.id, revision: request.revision }] as AgentInput["requests"] } };
  });
}

/** The checks of a queue input against the app manifests. */
export type Registry = {
  checkPreview: (app: string, variant: string, url: string) => void;
  checkVariants: (app: string, variants: readonly string[]) => void;
};

export function queueService({
  store, commit, includes, loadRegistry, batches, candidates, changed = () => {}, dispatch = () => {}, agents = () => null,
}: {
  store: () => ReturnType<typeof openQueue>;
  commit: () => string;
  /** Tells whether the checkout contains the given commit. */
  includes: (tested: string) => boolean;
  /**
   * The checks against the app manifests, which the development server loads: a variant is registered in its app, and
   * a change's URL is that variant's preview. Each throws a QueueError.
   */
  loadRegistry: () => Promise<Registry>;
  /** Runs text batches: Save text, Verify, Reject. */
  batches: Pick<ReturnType<typeof batchEngine>,
    'planText' | 'saveText' | 'saveEdits' | 'verify' | 'reject' | 'withdraw' | 'resubmit' | 'claim' | 'report' | 'block' | 'workspace'>;
  /** Runs the preview of one candidate, or of an agent's worktree while it works, for the board's panes. */
  candidates?: { open: (batch: BatchRecord, workspace?: string | null) => Promise<CandidateView>; close: () => void };
  /** Runs after an operation that changes the queue. */
  changed?: () => void;
  /** Tells the agent that batches wait. Runs once per Send to agent with the number of new batches. */
  dispatch?: (count: number) => void;
  /** The agent of each request kind, for the board. Read on each history, so an edit needs no restart. */
  agents?: () => AgentChoices | null;
}) {

  async function handle(req: IncomingMessage) {
    const { host, origin } = req.headers;
    const port = req.socket.localPort;
    if (!loopbackAddresses.includes(req.socket.remoteAddress ?? '') ||
        !loopbackAddresses.includes(req.socket.localAddress ?? '') ||
        !loopbackHosts.some(name => host === name + ':' + port || (port === 80 && host === name))) {
      throw new QueueError('The queue is available on the loopback interface only.', 403);
    }
    if ((origin !== undefined && origin !== 'http://' + host) ||
        (req.headers['sec-fetch-site'] !== undefined && req.headers['sec-fetch-site'] !== 'same-origin')) {
      throw new QueueError('Cross-origin queue access is disabled.', 403);
    }
    if (req.method !== 'POST') throw new QueueError('Use POST.', 405);
    if (req.headers['content-type']?.split(';')[0] !== 'application/json' || req.headers['x-review-queue'] !== '1') {
      throw new QueueError('Expected a review queue JSON request.', 415);
    }
    const operation = await readOperation(req);
    const result = await apply(operation);
    if (!['history', 'list', 'ledger', 'planText', 'openCandidate', 'closeCandidate'].includes(operation.type)) changed();
    return result;
  }

  async function apply(operation: Operation) {
    const queue = store();
    switch (operation.type) {
      case 'history':
        return { commit: commit(), requests: queue.list(), batches: queue.batches.list(), agents: agents() };
      case 'list':
        return queue.batches.list().filter(batch => batch.kind === 'agent' && batch.status === 'queued')
          .map(batch => ({ batch, requests: batch.kind === 'agent' ? batch.input.requests.map(ref => queue.get(ref)) : [] }));
      case 'submit': {
        const registry = await loadRegistry();
        const request = queue.submit(operation.submission, submission => {
          if (submission.baseCommit !== commit()) throw new QueueError('The checkout changed. Reload the board and submit again.', 409);
          if (submission.changes.some(change => change.sourceCommit !== undefined && !includes(change.sourceCommit))) {
            throw new QueueError('A change was recorded on a commit that this checkout does not include. Select its element again.', 409);
          }
          for (const change of submission.changes) registry.checkPreview(submission.app, submission.variant, change.url);
        });
        return request;
      }
      case 'withdraw':
        return queue.withdraw(operation.ref);
      case 'dispatch': {
        // Oldest first: the list is newest first.
        const waiting = queue.list().filter(request => request.status === 'queued').reverse();
        if (!waiting.length) throw new QueueError('No request is waiting for the agent.', 409);
        const made = queue.dispatch(agentGroups(waiting), commit());
        dispatch(made.length);
        return { requests: waiting.length, batches: made.length };
      }
      case 'claimBatch':
        return batches.claim(operation.ref, operation.worker);
      case 'reportBatch':
        return batches.report(operation.ref, operation.token, operation.note);
      case 'blockBatch':
        return batches.block(operation.ref, operation.token, operation.reason);
      case 'planText':
        (await loadRegistry()).checkVariants(operation.app, operation.variants);
        return batches.planText(operation);
      case 'saveText': {
        const { type: _type, ...edit } = operation;
        (await loadRegistry()).checkVariants(edit.app, edit.variants);
        return batches.saveText(edit);
      }
      case 'saveEdits':
        (await loadRegistry()).checkVariants(operation.input.app, operation.input.variants);
        return batches.saveEdits(operation.input);
      case 'verifyBatch': {
        const batch = await batches.verify(operation.ref, operation.candidate);
        if (batch.kind !== 'agent' || batch.status !== 'stale') return batch;
        // Main changed the same files: the agent applies the request again on the current main.
        const again = await batches.resubmit(batch);
        dispatch(1);
        return again;
      }
      case 'rejectBatch':
        return batches.reject(operation.ref);
      case 'withdrawBatch':
        return batches.withdraw(operation.ref);
      case 'resubmitBatch': {
        const batch = await batches.resubmit(operation.ref);
        // A new agent revision needs a worker: call the agent webhook as Send to agent does.
        if (batch.kind === 'agent') dispatch(1);
        return batch;
      }
      case 'ledger':
        return queue.batches.ledger(operation.id);
      case 'openCandidate': {
        const batch = queue.batches.get(operation.ref.id);
        if (!batch || batch.revision !== operation.ref.revision) throw new QueueError('The batch changed. Reload the board.', 409);
        if (!candidates) throw new QueueError('This queue shows no candidates.', 409);
        return candidates.open(batch, batches.workspace(operation.ref));
      }
      case 'closeCandidate':
        candidates?.close();
        return {};
    }
  }

  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (req.url?.split('?')[0] !== queuePath) return next();
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    void handle(req).then(
      result => res.end(JSON.stringify(result)),
      error => {
        res.statusCode = error instanceof QueueError ? error.status : 500;
        res.end(JSON.stringify({ error: error instanceof QueueError ? error.message : 'The local queue is unavailable.' }));
        if (!(error instanceof QueueError)) console.error('[review queue]', error);
      },
    );
  };
}
