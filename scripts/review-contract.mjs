// The review contract check: npm run review:contract
// Prints what each app and variant supports on the review board (view, inspect, save, agent scope), then the errors and
// notes of the check (src/workspace/review/contract/check.ts). Exits with 1 when there is an error.
//   -- --json    the catalog of apps and inspector controls as JSON, for agents
//   -- --schema  the JSON Schema of both
//   -- --guide   writes the inspector control tables into guides/review-board.md
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';

const root = process.cwd();
const mode = ['schema', 'json', 'guide'].find(name => process.argv.includes(`--${name}`)) ?? 'table';
// Load the modules without the project Vite config, so no dev plugin starts (as scripts/list-previews.mjs does).
const server = await createServer({
  root, configFile: false, logLevel: 'silent', appType: 'custom',
  server: { middlewareMode: true, hmr: false, ws: false },
  resolve: { alias: { '@': path.join(root, 'src') } },
});
let failed = false;
try {
  const { experiences } = await server.ssrLoadModule('/src/workspace/experiences.dev.ts');
  const { apps } = await server.ssrLoadModule('/src/workspace/apps.ts');
  const { catalogOf, catalogJsonSchema } = await server.ssrLoadModule('/src/workspace/review/contract/catalog.ts');
  const { checkContract } = await server.ssrLoadModule('/src/workspace/review/contract/check.ts');
  const { inspectorSections, controlsJsonSchema, controlsTables } = await server.ssrLoadModule('/src/workspace/review/controls/catalog.ts');
  const catalog = catalogOf(apps, experiences);
  const at = relative => path.join(root, relative);
  const files = {
    exists: relative => existsSync(at(relative)),
    list: relative => existsSync(at(relative)) && statSync(at(relative)).isDirectory() ? readdirSync(at(relative)) : [],
    read: relative => readFileSync(at(relative), 'utf8'),
  };
  const issues = checkContract(apps, experiences, catalog, files);
  failed = issues.some(issue => issue.level === 'error');
  if (mode === 'schema') console.log(JSON.stringify({ apps: catalogJsonSchema(), controls: controlsJsonSchema() }, null, 2));
  else if (mode === 'json') console.log(JSON.stringify({ apps: catalog, controls: inspectorSections, issues }, null, 2));
  else if (mode === 'guide') {
    const guide = at('guides/review-board.md');
    const text = readFileSync(guide, 'utf8');
    const block = /(<!-- controls:start -->\n)[\s\S]*?(<!-- controls:end -->)/;
    if (!block.test(text)) throw new Error('guides/review-board.md has no controls markers.');
    writeFileSync(guide, text.replace(block, (_, start, end) => `${start}${controlsTables()}\n${end}`));
    console.log('Wrote the inspector control tables to guides/review-board.md.');
  }
  else {
    const yes = value => value ? 'yes' : 'no';
    const rows = [['App', 'Variant', 'View', 'Inspect', 'Save', 'Agent'], ...catalog.flatMap(app => app.variants.map(variant => [
      app.name, variant.name, yes(variant.capabilities.view), yes(variant.capabilities.inspect), yes(variant.capabilities.save), variant.capabilities.agent,
    ]))];
    const widths = rows[0].map((_, column) => Math.max(...rows.map(row => row[column].length)));
    for (const row of rows) console.log(row.map((cell, column) => cell.padEnd(widths[column])).join('  ').trimEnd());
    for (const issue of issues) console.log(`${issue.level === 'error' ? 'Error' : 'Note'}: ${issue.app}${issue.variant ? ` · ${issue.variant}` : ''}: ${issue.message}`);
    if (!issues.length) console.log('No issues.');
  }
} finally {
  await server.close();
}
process.exit(failed ? 1 : 0);
