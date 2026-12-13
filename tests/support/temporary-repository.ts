// A temporary copy of this checkout with its own git history, queue, and dev server. A test can make and
// verify text batches there without writing the checkout's git data. HOME points into the copy, so the queue
// state is new, and no webhook file exists: no agent can start.
import { execFileSync, fork, type ChildProcess } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const checkout = join(import.meta.dirname, '..', '..');

export type TemporaryRepository = { root: string; url: string; git: (...args: string[]) => string; close: () => Promise<void> };

export async function temporaryRepository(port: number): Promise<TemporaryRepository> {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'everest-')));
  const root = join(directory, 'repository');
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: checkout, encoding: 'utf8' })
    .split('\0').filter(file => file && !file.startsWith('docs/'));
  for (const file of files) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    cpSync(join(checkout, file), join(root, file));
  }
  const env: NodeJS.ProcessEnv = {
    ...process.env, HOME: join(directory, 'home'),
    // Leaves port 4774 to the `npm run dev` server, as the suite's own server does (playwright.config.ts).
    EVEREST_TEST_INTEGRATION: '1', EVEREST_DEVTOOLS: 'off',
    GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid',
  };
  delete env.EVEREST_TEST_QUEUE;
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', env }).trim();
  git('init', '--quiet', '--initial-branch=main');
  git('add', '-A');
  git('commit', '--quiet', '-m', 'Test base');
  symlinkSync(join(checkout, 'node_modules'), join(root, 'node_modules'), 'dir');

  const modules = join(checkout, 'node_modules');
  const server: ChildProcess = fork(join(root, 'src/workspace/review/queue/dev-server.ts'),
    [root, '/', String(port), join(directory, 'vite-cache'), modules], {
      cwd: root, env, stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
      execArgv: ['--disable-warning=ExperimentalWarning', '--experimental-strip-types'],
    });
  await new Promise<void>((resolve, reject) => {
    server.once('message', () => resolve());
    server.once('exit', code => reject(new Error(`The test dev server stopped (${code}).`)));
  });
  return {
    root, url: `http://127.0.0.1:${port}`, git,
    close: async () => {
      const exited = new Promise(resolve => server.once('exit', resolve));
      server.disconnect();
      await exited;
      rmSync(directory, { recursive: true, force: true });
    },
  };
}
