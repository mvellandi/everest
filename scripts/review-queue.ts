import { readFileSync } from 'node:fs';
import { sendQueueOperation } from '../src/workspace/review/queue/client.ts';
import { Operation, decode } from '../src/workspace/review/queue/protocol.ts';

const help = `Usage: npm run review:queue -- <list|history|submit|withdraw|claimBatch|reportBatch|blockBatch>
The Vite development server must be running. Set EVEREST_REVIEW_URL for a different loopback port.
JSON input on stdin
  list, history: no input. list shows the agent batches that wait for an agent, with their requests.
    history shows every request and batch, also the claimed and finished ones.
  submit: { submission } with explicit authorization "reviewer", "direct", or "proposal"
  withdraw: { ref: { id, revision } } for a proposed or queued request
  claimBatch: { ref: { id, revision }, worker } returns { batch, token, path, requests }. Change files in path only.
  reportBatch: { ref, token, note } freezes the files in path as the candidate. note: what changed, one sentence.
  blockBatch: { ref, token, reason }`;

try {
  const [type, ...extra] = process.argv.slice(2);
  if (type === '--help' || !type) {
    console.log(help);
  } else {
    if (extra.length || !['list', 'history', 'submit', 'withdraw', 'claimBatch', 'reportBatch', 'blockBatch'].includes(type)) {
      throw new Error('Unknown command. Run with --help.');
    }
    const base = new URL(process.env.EVEREST_REVIEW_URL ?? 'http://localhost:5173');
    if (base.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname) || base.username || base.password) {
      throw new Error('Use an HTTP loopback address for the development server.');
    }
    const input = ['list', 'history'].includes(type) ? {} : JSON.parse(readFileSync(0, 'utf8'));
    const operation = decode(Operation, { ...input, type });
    const result = await sendQueueOperation(base.href, operation);
    console.log(JSON.stringify(result, null, 2));
    // The hint goes to stderr, so that stdout stays JSON for scripts and agents.
    if (type === 'list' && Array.isArray(result) && result.length === 0) {
      console.error('No queued agent batches. A batch that an agent claimed or finished, and every request, is in `history`.');
    }
  }
} catch (error) {
  console.error(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
  process.exitCode = 1;
}
