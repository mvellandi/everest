// Writes the style edits of a Save to each variant's edits.css. No model runs: the rule is the class selector that the
// board recorded at selection (selection.ts, ruleFor), with the variant's own prefix. A new value of the same
// property, selector, width, and state replaces the old one. The variant imports edits.css after its own stylesheet,
// so an edit wins over a variant rule of the same specificity.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import postcss, { type Container } from 'postcss';
import { QueueError, appDirectory, type StyleEdit } from './protocol.ts';
import type { AppId } from '../../apps.ts';

const pseudo: Record<StyleEdit['interaction'], string> = { base: '', hover: ':hover', focus: ':focus-visible', pressed: ':active' };
const header = '/* Review board edits. Save on the board writes these rules (src/workspace/review/queue/edit-source.ts). */\n';
const cssImport = /^import '\.\/([\w-]+)\.css';$/gm;

/** The variant's prefix: its root class if its stylesheet uses one (`.field-quest`), else its `data-variant` attribute. */
function prefixOf(directory: string, variant: string) {
  const own = readdirSync(directory).filter(name => name.endsWith('.css') && name !== 'edits.css')
    .some(name => readFileSync(join(directory, name), 'utf8').includes(`.${variant}`));
  return own ? `.${variant}` : `[data-variant="${variant}"]`;
}

/** Adds `import './edits.css';` after the last stylesheet import of the variant's module. */
function importEdits(checkout: string, directory: string) {
  for (const name of readdirSync(join(checkout, directory)).filter(entry => entry.endsWith('.ts'))) {
    const path = join(checkout, directory, name);
    const source = readFileSync(path, 'utf8');
    const imports = [...source.matchAll(cssImport)];
    if (!imports.length) continue;
    if (imports.some(match => match[1] === 'edits')) return null;
    const last = imports.at(-1)!;
    const end = last.index + last[0].length;
    writeFileSync(path, `${source.slice(0, end)}\nimport './edits.css';${source.slice(end)}`);
    return join(directory, name);
  }
  throw new QueueError(`No module in ${directory} imports a stylesheet.`, 409);
}

function ruleIn(container: Container, selector: string) {
  const found = container.nodes?.find(node => node.type === 'rule' && node.selector === selector);
  if (found?.type === 'rule') return found;
  const rule = postcss.rule({ selector });
  container.append(rule);
  return rule;
}

function mediaIn(container: Container, params: string) {
  const found = container.nodes?.find(node => node.type === 'atrule' && node.name === 'media' && node.params === params);
  if (found?.type === 'atrule') return found;
  const media = postcss.atRule({ name: 'media', params });
  container.append(media);
  return media;
}

/** Writes the edits and returns the changed files, relative to the checkout. */
export function writeStyles(checkout: string, app: AppId, styles: readonly StyleEdit[]) {
  const files: string[] = [];
  for (const variant of [...new Set(styles.map(style => style.variant))]) {
    const directory = join('src', appDirectory(app), 'variants', variant);
    if (!existsSync(join(checkout, directory))) throw new QueueError(`Variant ${variant} not found.`, 409);
    const path = join(checkout, directory, 'edits.css');
    const created = !existsSync(path);
    const root = postcss.parse(created ? header : readFileSync(path, 'utf8'));
    const prefix = prefixOf(join(checkout, directory), variant);
    for (const style of styles.filter(entry => entry.variant === variant)) {
      const container = style.media ? mediaIn(root, style.media) : root;
      const rule = ruleIn(container, `${prefix} ${style.rule}${pseudo[style.interaction]}`);
      const declaration = rule.nodes.find(node => node.type === 'decl' && node.prop === style.property);
      if (declaration?.type === 'decl') declaration.value = style.value;
      else rule.append({ prop: style.property, value: style.value });
    }
    writeFileSync(path, root.toString().trimEnd() + '\n');
    files.push(join(directory, 'edits.css'));
    if (created) files.push(importEdits(checkout, directory)!);
  }
  return files.filter(Boolean);
}
