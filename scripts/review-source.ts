// CSS source attribution for agents: npm run review:source -- <options>
// Opens a variant page without the review board (so without drafts), and asks Chrome (DevTools Protocol) which
// declaration gives an element its value of each property. Prints JSON: the declaration as written, its file and
// line, the declarations that it overrides, the custom properties that it reads, and the conditions of the run.
// For agents only (decision of 2026-12-13): the inspector does not show it. Use it on demand: a request whose source
// is not clear, a Save that a stronger rule blocks, or a result that does not match the preview.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer as createNetServer } from 'node:net';
import path from 'node:path';
import { chromium, type Page } from '@playwright/test';
import { Schema } from 'effect';
import { createServer } from 'vite';
import { apps, appById, appIdOf } from '../src/workspace/apps.ts';
import { StateAction, stepsText, type StateSteps } from '../src/workspace/manifest.ts';
import { attribute, declaredNames, lineOf, referencedVariables, type Attribution, type CdpMatched, type Declaration } from '../src/workspace/review/attribution/cascade.ts';

const help = `Usage: npm run review:source -- [--change <file>] [options]
  --change <file>   a change record, or a submission (first change, or --index <n>), as JSON. "-" reads stdin.
                    It gives the app, variant, page, scenario, element, viewport, theme, state, property, and the
                    component state (action.steps), which opens before the tool reads the element.
  --app <id>        app ID (default club-web)        --variant <id>     variant ID
  --path <route>    page route, for example /live    --scenario <id>    fixture scenario
  --selector <css>  the element                      --property <name>  repeat for more properties
  --viewport <WxH>  default 390x844                  --theme light|dark default light
  --state base|hover|focus|pressed                   --url <origin>     a running dev server (default: own server)
The JSON keeps unknown results: "kind": "unknown" with the candidates, or "line": null when the source line is not certain.`;

type Options = Record<string, string | string[]>;
const options: Options = {};
const argv = process.argv.slice(2);
for (let index = 0; index < argv.length; index += 1) {
  const key = argv[index]!;
  if (key === '--help') { console.log(help); process.exit(0); }
  if (!key.startsWith('--') || argv[index + 1] === undefined) fail(`Unknown argument ${key}. Run with --help.`);
  const name = key.slice(2), value = argv[++index]!;
  if (name === 'property') options.property = [...(options.property as string[] | undefined ?? []), value];
  else options[name] = value;
}
const one = (name: string) => options[name] as string | undefined;

function fail(message: string): never {
  console.error(JSON.stringify({ error: message }));
  process.exit(1);
}

type ChangeRecord = {
  app?: string; variant?: string; path?: string; scenario?: string | null; viewport?: { width: number; height: number };
  theme?: string; element?: { selector?: string }; scope?: { interaction?: string; media?: string };
  style?: { property?: string; properties?: ReadonlyArray<{ property: string }> } | null;
  action?: unknown;
};
let change: ChangeRecord = {};
if (one('change')) {
  const text = one('change') === '-' ? readFileSync(0, 'utf8') : readFileSync(one('change')!, 'utf8');
  const data = JSON.parse(text);
  change = Array.isArray(data.changes) ? data.changes[Number(one('index') ?? 0)] : data;
  if (!change) fail('The submission has no change at that index.');
}

const app = one('app') ? apps.find(item => item.id === one('app')) : change.app ? appById(appIdOf(change.app)) : apps.find(item => item.id === 'club-web');
if (!app) fail(`No app ${one('app') ?? change.app}.`);
const variant = one('variant') ?? change.variant;
const route = one('path') ?? change.path ?? '/';
const scenario = one('scenario') ?? change.scenario ?? null;
const selector = one('selector') ?? change.element?.selector;
if (!selector) fail('Give --selector or a change with an element.');
const [width, height] = (one('viewport') ?? (change.viewport ? `${change.viewport.width}x${change.viewport.height}` : '390x844')).split('x').map(Number);
const theme = one('theme') ?? change.theme ?? 'light';
const state = one('state') ?? change.scope?.interaction ?? 'base';
const properties = (options.property as string[] | undefined)
  ?? [...(change.style?.property ? [change.style.property] : []), ...(change.style?.properties ?? []).map(item => item.property)];
if (!properties.length) fail('Give --property, or a change with a style edit.');
// The component state that shows the element (a tab, a dialog, an open list, expanded content). A change from before
// 2026-12-14 has one `step`; decoding gives its `steps`.
const action = change.action ? Schema.decodeUnknownSync(StateAction)(change.action) : null;
const forced: Record<string, string[]> = { base: [], hover: ['hover'], focus: ['focus', 'focus-visible'], pressed: ['hover', 'active'] };
if (!forced[state]) fail(`Unknown state ${state}.`);

const root = process.cwd();
const git = (...args: string[]) => { try { return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim(); } catch { return null; } };
const commit = git('rev-parse', 'HEAD');
const dirty = (git('status', '--porcelain', '--', 'src', 'main.css', 'themes') ?? '') !== '';

/** Repeats the steps with accessible roles, as an agent's Playwright test does (apply-review-request). */
async function openState(page: Page, steps: StateSteps) {
  const timeout = 10_000;
  for (const step of steps) {
    switch (step._tag) {
      case 'SelectTab':
        await page.getByRole('tablist', { name: step.list, exact: true }).getByRole('tab', { name: step.tab, exact: true }).click({ timeout });
        break;
      case 'OpenDialog':
        await page.getByRole('button', { name: step.trigger, exact: true }).click({ timeout });
        await page.getByRole('dialog', { name: step.dialog, exact: true }).waitFor({ timeout });
        break;
      case 'OpenSelect':
        await page.getByRole('combobox', { name: step.select, exact: true }).click({ timeout });
        await page.getByRole('listbox').waitFor({ timeout });
        break;
      case 'Expand': {
        const button = page.getByRole('button', { name: step.button, exact: true });
        await button.click({ timeout });
        await page.waitForFunction(node => node?.getAttribute('aria-expanded') === 'true', await button.elementHandle(), { timeout });
        break;
      }
    }
  }
}

async function freePort() {
  return new Promise<number>((resolve, reject) => {
    const server = createNetServer().once('error', reject).listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
}

// Its own server runs without the review queue and the DevTools server, as a candidate preview server does.
let server: Awaited<ReturnType<typeof createServer>> | null = null;
let origin = one('url');
if (!origin) {
  process.env.EVEREST_CANDIDATE = '1';
  const port = await freePort();
  server = await createServer({ root, logLevel: 'silent', server: { host: '127.0.0.1', port, strictPort: true, hmr: false } });
  await server.listen();
  origin = `http://127.0.0.1:${port}`;
}

const query = new URLSearchParams();
if (variant) query.set('variant', variant);
if (scenario) query.set('scenario', scenario);
const page_url = `${origin}${app.path}${query.size ? `?${query}` : ''}#${route}`;

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: width!, height: height! } });
  await context.addInitScript(mode => { try { localStorage.setItem('everest-theme', mode); } catch { /* none */ } }, theme);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const sheets = new Map<string, { sourceURL: string; ownerNode?: number; origin: string }>();
  cdp.on('CSS.styleSheetAdded', ({ header }) => sheets.set(header.styleSheetId, header));
  await page.goto(page_url);
  if (action) {
    await openState(page, action.steps).catch(() => fail(`Could not open ${action.label} (${stepsText(action.steps)}) on ${page_url}.`));
  }
  const target = page.locator(selector).first();
  await target.waitFor({ state: 'attached', timeout: 15000 }).catch(() => fail(`No element matches ${selector} on ${page_url}.`));
  await page.evaluate(() => document.fonts.ready);
  const matches = await page.locator(selector).count();
  const ancestors = await target.evaluate(element => {
    const labels: string[] = [];
    for (let node = element.parentElement; node; node = node.parentElement) {
      labels.push(node.tagName.toLowerCase() + [...node.classList].map(name => `.${name}`).join(''));
    }
    return labels;
  });

  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root: documentNode } = await cdp.send('DOM.getDocument', { depth: 0 });
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: documentNode.nodeId, selector });
  if (forced[state]!.length) await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: forced[state]! });
  const matched = await cdp.send('CSS.getMatchedStylesForNode', { nodeId }) as unknown as CdpMatched;
  // The browser expands each declared name: a shorthand into its longhands, a longhand into itself.
  const expanded = new Map(await page.evaluate(names => names.map(name => {
    const probe = document.createElement('div');
    probe.style.setProperty(name, 'initial');
    return [name, Array.from(probe.style)] as const;
  }), declaredNames(matched).filter(name => !name.startsWith('--'))));
  const longhands = (name: string) => expanded.get(name) ?? [];
  // A forced state can start a transition: read the values when it ends.
  await page.evaluate(() => Promise.race([
    Promise.all(document.getAnimations().map(animation => animation.finished.catch(() => null))),
    new Promise(resolve => setTimeout(resolve, 2000)),
  ]));
  const names = [...new Set([...properties, ...properties.flatMap(name => longhands(name))])];
  const computed = new Map(await target.evaluate((element, list) =>
    list.map(name => [name, getComputedStyle(element).getPropertyValue(name).trim()] as const), names));

  const files = new Map<string, string | null>();
  async function fileOf(styleSheetId: string | null) {
    if (!styleSheetId) return null;
    if (files.has(styleSheetId)) return files.get(styleSheetId)!;
    const header = sheets.get(styleSheetId);
    let file: string | null = null;
    if (header?.ownerNode) {
      const { node } = await cdp.send('DOM.describeNode', { backendNodeId: header.ownerNode });
      const attributes = node.attributes ?? [];
      const id = attributes[attributes.indexOf('data-vite-dev-id') + 1];
      if (attributes.includes('data-vite-dev-id') && id) file = id.split('?')[0]!;
    }
    if (!file && header?.sourceURL.startsWith(origin!)) file = path.join(root, new URL(header.sourceURL).pathname);
    files.set(styleSheetId, file);
    return file;
  }
  async function located(item: Declaration) {
    const file = await fileOf(item.styleSheetId);
    const inside = file && file.startsWith(root + path.sep) && existsSync(file) ? path.relative(root, file) : null;
    const line = inside ? lineOf(readFileSync(file!, 'utf8'), item.selector, item.text) : null;
    return {
      origin: item.origin, selector: item.selector, specificity: item.specificity, declaration: item.text,
      important: item.important, ...(item.at.length ? { conditions: item.at } : {}),
      file: inside ?? (item.origin === 'user-agent' ? 'user agent' : file), line,
      ...(inside && line === null ? { note: 'Not certain in this file as written: it can come from a file that this file imports (for example Tailwind), or occur more than once.' } : {}),
    };
  }
  async function describe(property: string, result: Attribution, depth: number): Promise<unknown> {
    const base = { property, computed: computed.get(property) || (await target.evaluate((element, name) => getComputedStyle(element).getPropertyValue(name).trim(), property)) || null };
    if (result.kind === 'none') return { ...base, kind: 'none', note: 'No declaration: the initial value applies.' };
    if (result.kind === 'unknown') return { ...base, kind: 'unknown', reason: result.reason, candidates: await Promise.all(result.candidates.map(located)) };
    const references = depth < 3
      ? await Promise.all(referencedVariables(result.winner.value).map(name => describe(name, attribute(name, matched, longhands), depth + 1)))
      : [];
    return {
      ...base, kind: result.kind,
      ...(result.kind === 'inherited' ? { from: ancestors[result.ancestor] ?? `ancestor ${result.ancestor + 1}` } : {}),
      winner: await located(result.winner),
      overridden: await Promise.all(result.overridden.slice(0, 5).map(located)),
      ...(references.length ? { references } : {}),
    };
  }

  const report = {
    app: app.id, variant: variant ?? null, url: page_url.replace(origin, ''), commit, uncommittedSourceChanges: dirty,
    viewport: { width, height }, theme, state, componentState: action && { id: action.id, label: action.label, steps: action.steps }, element: { selector, matches, ...(matches > 1 ? { note: 'Several elements match; the first one is used.' } : {}) },
    properties: await Promise.all(properties.map(property => describe(property, attribute(property, matched, longhands), 0))),
  };
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser.close();
  await server?.close();
}
