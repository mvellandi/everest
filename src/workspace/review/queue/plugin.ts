import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { Schema } from 'effect';
import type { Plugin } from 'vite';
import { apps } from '../../apps.ts';
import type { ExperienceManifest } from '../../manifest';
import { AgentChoices, QueueError, queueChangedEvent, reviewCommitMeta } from './protocol.ts';
import { loopbackHosts, queueService } from './service.ts';
import { openQueue } from './store.ts';
import { batchEngine } from './batch-engine.ts';
import { textWrites } from './text-source.ts';
import { candidatePreview } from './candidate-preview.ts';
import { integrationChecks } from './integration-checks.ts';

// The pages that get the source commit: the board and each app with review support (apps.ts).
const commitPages = new Set(['/review/', ...apps.filter(app => app.support === 'review').map(app => app.path)]);

function previewUrl(raw: string) {
  const url = new URL(raw, 'http://localhost');
  if (url.protocol !== 'http:' || !loopbackHosts.includes(url.hostname) || url.username || url.password) {
    throw new QueueError('Use a local development preview URL.');
  }
  return url;
}

function validatePreview(experiences: readonly ExperienceManifest[], app: string, variant: string, raw: string) {
  let actual: URL;
  try {
    actual = previewUrl(raw);
  } catch {
    throw new QueueError('Use a local development preview URL.');
  }
  const group = experiences.find(entry => entry.id === app)?.previews.find(group => group.id === variant);
  if (!group?.entry) throw new QueueError('Unknown app or variant.');
  const expected = previewUrl(group.entry);
  if (actual.pathname.replace(/\/index\.html$/, '/') !== expected.pathname ||
      actual.searchParams.get('variant') !== expected.searchParams.get('variant')) {
    throw new QueueError('The preview URL does not match the recorded variant.');
  }
}

/** Each variant is registered in the app's manifest with a preview entry. */
export function checkRegistered(experiences: readonly ExperienceManifest[], app: string, variants: readonly string[]) {
  const groups = experiences.find(entry => entry.id === app)?.previews ?? [];
  const unknown = variants.find(variant => !groups.some(group => group.id === variant && group.entry));
  if (unknown !== undefined) throw new QueueError(`${unknown} is not a registered variant of ${app}.`);
}

export function reviewQueuePlugin(root: string): Plugin {
  const commit = () => execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  const includes = (tested: string) => {
    try {
      execFileSync('git', ['merge-base', '--is-ancestor', tested, 'HEAD'], { cwd: root, stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  };
  const memory = process.env.EVEREST_TEST_QUEUE === 'memory';
  const directory = join(homedir(), '.local', 'state', 'everest', 'review-queue',
    createHash('sha256').update(realpathSync(root)).digest('hex'));
  let db: ReturnType<typeof openQueue> | undefined;
  function store() {
    if (db) return db;
    if (memory) return db = openQueue(':memory:');
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    return db = openQueue(join(directory, 'queue.sqlite'));
  }

  /** Tells the agent thread that a batch of requests waits. The URL file is optional and stays outside the repository. */
  function notifyAgent(count: number) {
    // Tests never start an agent: the test queue and Vitest refuse to send.
    if (memory || process.env.VITEST) return;
    let url: string;
    try {
      url = readFileSync(join(directory, 'webhook-url'), 'utf8').trim();
    } catch {
      return;
    }
    let target: URL;
    try {
      target = new URL(url);
    } catch {
      return console.warn('[review queue] webhook-url is not a URL.');
    }
    if (target.protocol !== 'https:' && !(target.protocol === 'http:' && loopbackHosts.includes(target.hostname))) {
      return console.warn('[review queue] webhook-url must use https, or http on a loopback address.');
    }
    void fetch(target, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ event: 'review-request', count }),
      signal: AbortSignal.timeout(10_000),
    }).then(
      response => { if (!response.ok) console.warn('[review queue] webhook answered', response.status); },
      error => console.warn('[review queue] webhook failed:', error instanceof Error ? error.message : error),
    );
  }

  /**
   * The agent of each request kind, for the board. The file is optional and stays outside the repository, like
   * webhook-url: `agents.json` in the queue directory (a link to roles/variant-change-implementer/agents.json in the plans
   * repository), or the file that EVEREST_REVIEW_AGENTS names (the preview tests use a fixture).
   */
  let agentsProblem = '';
  function readAgents() {
    const path = process.env.EVEREST_REVIEW_AGENTS ? resolve(root, process.env.EVEREST_REVIEW_AGENTS) : memory ? null : join(directory, 'agents.json');
    if (!path) return null;
    let text: string;
    try {
      text = readFileSync(path, 'utf8');
    } catch {
      return null;
    }
    try {
      const agents = Schema.decodeUnknownSync(AgentChoices)(JSON.parse(text));
      agentsProblem = '';
      return agents;
    } catch (error) {
      const problem = error instanceof Error ? error.message : String(error);
      // The board asks every few seconds: report a problem once, not on each read.
      if (problem !== agentsProblem) console.warn(`[review queue] ${path} is not valid: ${problem}`);
      agentsProblem = problem;
      return null;
    }
  }

  let headWatch: ReturnType<typeof setInterval> | undefined;
  const candidates = candidatePreview({ root, directory });

  return {
    name: 'local-review-queue',
    apply: 'serve',
    configureServer(server) {
      // A merge to the checkout changes what a reviewer can verify. Tell the board without a reload.
      let head = commit();
      headWatch = setInterval(() => {
        execFile('git', ['rev-parse', 'HEAD'], { cwd: root }, (error, stdout) => {
          const next = stdout.trim();
          if (error || next === head) return;
          head = next;
          server.ws.send({ type: 'custom', event: queueChangedEvent });
        });
      }, 2000);
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      const engine = batchEngine({ root, store, worktrees: join(directory, 'worktrees'), releasing: candidates.release,
        ...(!memory && process.env.EVEREST_TEST_INTEGRATION !== '1' ? { checks: integrationChecks(root, directory) } : {}),
      });
      // Before Vite's own middleware, so the candidate's pages and modules come from its server.
      server.middlewares.use(candidates.middleware);
      server.middlewares.use(queueService({
        store, commit, includes, dispatch: notifyAgent, candidates, agents: readAgents,
        // The test queue never writes the checkout's git data. It checks the edit and stops.
        batches: memory ? {
          ...engine,
          saveText: async edit => {
            textWrites(root, edit);
            throw new QueueError('The test queue does not make batches.', 409);
          },
          claim: async () => {
            throw new QueueError('The test queue does not give out worktrees.', 409);
          },
          saveEdits: async () => {
            throw new QueueError('The test queue does not save edits.', 409);
          },
        } : engine,
        changed: () => server.ws.send({ type: 'custom', event: queueChangedEvent }),
        loadRegistry: async () => {
          const { experiences } = await server.ssrLoadModule('/src/workspace/experiences.dev.ts');
          return {
            checkPreview: (app, variant, url) => validatePreview(experiences, app, variant, url),
            checkVariants: (app, variants) => checkRegistered(experiences, app, variants),
          };
        },
      }));
    },
    closeServer() {
      clearInterval(headWatch);
      candidates.close();
      db?.close();
      db = undefined;
    },
    transformIndexHtml(_html, context) {
      if (!context.server || !commitPages.has(context.path.replace(/index\.html$/, ''))) return;
      return [{ tag: 'meta', attrs: { name: reviewCommitMeta, content: commit() }, injectTo: 'head' }];
    },
  };
}
