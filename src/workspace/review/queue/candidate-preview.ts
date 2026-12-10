// Shows one candidate in the board's panes (private plans: product/change-management.md, sections 6 and 10.2.4).
// The queue checks out the candidate commit in its own worktree and runs one child Vite dev server for it
// (dev-server.ts). The board's server forwards `/__candidate/<batch>/` to that child, so the candidate pane
// has the same origin as the board. Use this only for trusted local candidates: a same-origin page can call the queue.
// Only one candidate is active at a time. Opening another one stops the first.
// While an agent works on a batch, the preview can run on the agent's own worktree instead: each file the agent
// saves shows at once (Vite hot update). The queue stops that preview before it removes the worktree.
import { fork, type ChildProcess } from 'node:child_process';
import { request, type IncomingMessage, type ServerResponse } from 'node:http';
import { rmSync, symlinkSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import * as git from './git-candidates.ts';
import { QueueError, candidatePath, candidatePrefix, type BatchRecord } from './protocol.ts';

/** `source` is the candidate commit, or the agent's worktree path. `own` tells whether this module made the worktree. */
type Active = { id: string; source: string; port: number; worktree: string; own: boolean; child: ChildProcess; ready: Promise<void> };

function freePort() {
  return new Promise<number>((resolve, reject) => {
    const server = createServer().once('error', reject).listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
}

export function candidatePreview(options: { root: string; directory: string; startTimeout?: number }) {
  const { root, directory } = options;
  let active: Active | null = null;
  let started = 0;

  function stop() {
    if (!active) return;
    const { child, worktree, own } = active;
    active = null;
    if (child.connected) child.disconnect();
    if (own) child.once('exit', () => git.removeWorktree(root, worktree));
    setTimeout(() => child.kill(), 5000).unref();
  }

  async function start(batch: BatchRecord, source: { commit: string } | { workspace: string }): Promise<Active> {
    // Each start has its own worktree, so a stopping server never loses its files to a new one.
    // The first start removes the worktrees that an earlier process left.
    if (started++ === 0) {
      rmSync(join(directory, 'candidate'), { recursive: true, force: true });
      git.pruneWorktrees(root);
    }
    const own = 'commit' in source;
    const worktree = own ? join(directory, 'candidate', `${batch.id}-${started}`) : source.workspace;
    if (own) {
      git.addWorktree(root, worktree, source.commit);
      symlinkSync(join(root, 'node_modules'), join(worktree, 'node_modules'), 'dir');
    }
    const port = await freePort();
    const child = fork(join(root, 'src/workspace/review/queue/dev-server.ts'), [
      worktree, candidatePath(batch.id), String(port), join(directory, 'candidate-cache'), join(root, 'node_modules'),
    ], {
      cwd: worktree,
      env: { ...process.env, EVEREST_CANDIDATE: '1' },
      execArgv: ['--disable-warning=ExperimentalWarning', '--experimental-strip-types'],
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    });
    const ready = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new QueueError('The candidate preview did not start.', 504)), options.startTimeout ?? 60_000);
      child.once('message', () => { clearTimeout(timer); resolve(); });
      child.once('exit', () => { clearTimeout(timer); reject(new QueueError('The candidate preview stopped.', 502)); });
    });
    return { id: batch.id, source: own ? source.commit : worktree, port, worktree, own, child, ready };
  }

  return {
    /**
     * Starts the batch's candidate preview, or keeps the one that runs. With `workspace`, the preview shows the
     * agent's worktree while the agent works. Resolves when it serves pages.
     */
    async open(batch: BatchRecord, workspace: string | null = null) {
      const source = workspace ? { workspace } : batch.candidate ? { commit: batch.candidate } : null;
      if (!source) throw new QueueError('The batch has no candidate.', 409);
      const key = 'workspace' in source ? source.workspace : source.commit;
      if (active?.id !== batch.id || active.source !== key) {
        stop();
        active = await start(batch, source);
      }
      const current = active;
      try {
        await current.ready;
      } catch (error) {
        if (active === current) stop();
        throw error;
      }
      return { id: batch.id, revision: batch.revision, candidate: workspace ? null : batch.candidate, path: candidatePath(batch.id) };
    },
    close: stop,
    /** Stops the preview if it shows this worktree. The queue calls it before it removes an agent's worktree. */
    release(path: string) {
      if (active?.worktree === path) stop();
    },
    /** Forwards `/__candidate/<batch>/` requests to the active candidate's server. */
    middleware(req: IncomingMessage, res: ServerResponse, next: () => void) {
      if (!req.url?.startsWith(candidatePrefix)) return next();
      const current = active;
      if (!current || !req.url.startsWith(candidatePath(current.id))) {
        res.statusCode = 404;
        return res.end('No active candidate at this path.');
      }
      const upstream = request({ host: '127.0.0.1', port: current.port, method: req.method, path: req.url, headers: req.headers }, response => {
        res.writeHead(response.statusCode ?? 502, response.headers);
        response.pipe(res);
      });
      upstream.on('error', () => {
        if (res.headersSent) return res.destroy();
        res.statusCode = 502;
        res.end('The candidate preview is not running.');
      });
      req.pipe(upstream);
    },
  };
}
