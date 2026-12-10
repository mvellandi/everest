// Runs a Vite dev server for another checkout of this repository, in a child process. The queue uses it for a
// candidate preview (candidate-preview.ts), with EVEREST_CANDIDATE set: vite.config.js then leaves out the queue
// plugin and the DevTools server. The candidate test uses it for a temporary repository.
// Arguments: checkout, base path, port, cache directory, the main checkout's node_modules.
// The checkout's node_modules is a link to that directory. The cache directory keeps the servers' caches apart.
import { createServer } from 'vite';

const [root, base, port, cacheDir, modules] = process.argv.slice(2);
const server = await createServer({
  root,
  base,
  configFile: `${root}/vite.config.js`,
  cacheDir,
  clearScreen: false,
  logLevel: 'warn',
  server: {
    host: '127.0.0.1',
    port: Number(port),
    strictPort: true,
    // A candidate page loads through the board's server. The HMR socket connects to this server directly.
    hmr: { host: '127.0.0.1', clientPort: Number(port) },
    // node_modules is a link, so Vite must serve files from the linked directory.
    fs: { allow: [root, modules, cacheDir] },
  },
});
await server.listen();
process.send?.({ ready: true });
if (!process.send) console.log(`ready http://127.0.0.1:${port}${base}`);
// The parent closes the channel when it stops the candidate or exits.
process.on('disconnect', () => void server.close().finally(() => process.exit(0)));
