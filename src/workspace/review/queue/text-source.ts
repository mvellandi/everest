// The board's one allowed source edit (product/architecture-principles.md in the plans repository): replace an
// element's text where it is exactly one string literal in the source that a variant sees. A variant sees its own
// directory and the shared source outside every variant directory. Its own directory wins.
// `planText` tells the board where the text is and how a Save can change it. The first option is the default:
//   own       the text is in each selected variant's own files.
//   shared    one edit to the shared file. It also changes every other variant that shows the shared text.
//   override  the shared text has a copy key: each selected variant gets the key in its copy.ts.
//   data      the text is shared data (a file under src/data/, for example fixture JSON): one edit replaces each
//             exact occurrence in that file, and every variant changes. Data is content, not a variant's design,
//             so it has no per-variant option (user decision of 2026-12-13).
//   request   no exact edit fits; an agent must do it (Request change).
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, join, relative, sep } from 'node:path';
import { QueueError, appDirectory, type TextEdit, type TextOption } from './protocol.ts';
import type { AppId } from '../../apps.ts';

const extensions = ['.ts', '.json'];

function sourceFiles(directory: string, found: string[] = []) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'workspace') sourceFiles(path, found);
    } else if (extensions.some(extension => entry.name.endsWith(extension))) {
      found.push(path);
    }
  }
  return found;
}

/** The ways a string literal can spell the text: single quotes, double quotes, or a template without expressions. */
function spellings(text: string) {
  const escape = (quote: string) => quote + text.replace(/\\/g, '\\\\').replace(new RegExp(quote, 'g'), '\\' + quote).replace(/\n/g, '\\n') + quote;
  return [
    { quote: "'", literal: escape("'") },
    { quote: '"', literal: JSON.stringify(text) },
    ...(text.includes('${') ? [] : [{ quote: '`', literal: escape('`') }]),
  ];
}

function spell(text: string, quote: string) {
  return spellings(text).find(entry => entry.quote === quote)!.literal;
}

const count = (source: string, part: string) => source.split(part).length - 1;

type Match = { file: string; source: string; quote: string; literal: string };
type Location = { variant: string; match: Match; own: boolean };
type Write = { file: string; path: string; content: string };

/** The variants of an app: the directories under src/<app>/variants. */
function appVariants(root: string, app: AppId) {
  const directory = join(root, 'src', appDirectory(app), 'variants');
  return existsSync(directory) ? readdirSync(directory, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name).sort() : [];
}

/** Every literal of the text that the variant sees: in its own directory, and in the shared source. */
function visible(root: string, app: AppId, variant: string, before: string) {
  const src = join(root, 'src');
  const own = join(src, appDirectory(app), 'variants', variant) + sep;
  const matches = sourceFiles(src)
    .filter(file => file.startsWith(own) || !file.includes(`${sep}variants${sep}`))
    .flatMap(file => {
      const source = readFileSync(file, 'utf8');
      return spellings(before).flatMap(({ quote, literal }) =>
        Array.from({ length: count(source, literal) }, () => ({ file, source, quote, literal })));
    });
  return { own: matches.filter(match => match.file.startsWith(own)), shared: matches.filter(match => !match.file.startsWith(own)) };
}

/** The one literal of the text that the variant sees. Throws with a reason when there is none or more than one. */
function locate(root: string, app: AppId, variant: string, before: string): Location {
  const { own: mine, shared } = visible(root, app, variant, before);
  const chosen = mine.length ? mine : shared;
  if (chosen.length === 0) throw new QueueError(`"${before}" is not a string literal in src/.`, 409);
  if (chosen.length > 1) {
    const files = [...new Set(chosen.map(match => relative(root, match.file)))].join(', ');
    throw new QueueError(`"${before}" occurs ${chosen.length} times (${files}).`, 409);
  }
  return { variant, match: chosen[0], own: mine.length > 0 };
}

const dataDirectory = join('src', 'data') + sep;

/** The shared data file of the text, with the number of its occurrences, when no selected variant has its own copy. */
function dataOf(root: string, edit: Pick<TextEdit, 'app' | 'variants' | 'before'>) {
  const seen = edit.variants.map(variant => visible(root, edit.app, variant, edit.before));
  if (seen.some(entry => entry.own.length > 0 || entry.shared.length === 0)) return null;
  const files = [...new Set(seen.flatMap(entry => entry.shared.map(match => relative(root, match.file))))];
  if (files.length !== 1 || !files[0]!.startsWith(dataDirectory)) return null;
  return { path: files[0]!, file: join(root, files[0]!), places: seen[0]!.shared.length };
}

const overridesStart = 'export const copy: CopyOverrides = {\n';

/** The key of a shared copy text, for example `liveArchiveTitle` in src/pages/copy.ts, or null. */
function copyKey(match: Match) {
  if (basename(match.file) !== 'copy.ts') return null;
  return /(\w+):\s*$/.exec(match.source.slice(0, match.source.indexOf(match.literal)))?.[1] ?? null;
}

const variantCopy = (root: string, app: AppId, variant: string) => join(root, 'src', appDirectory(app), 'variants', variant, 'copy.ts');
const overrides = (root: string, app: AppId, variant: string, key: string) => {
  const file = variantCopy(root, app, variant);
  return existsSync(file) && new RegExp(`\\b${key}:`).test(readFileSync(file, 'utf8'));
};

/** Adds the shared text's key, with the new text, to the variant's copy.ts. */
function copyOverride(root: string, app: AppId, variant: string, key: string, after: string): Write {
  const file = variantCopy(root, app, variant);
  const path = relative(root, file);
  if (!existsSync(file)) throw new QueueError(`The variant ${variant} has no copy.ts.`, 409);
  const source = readFileSync(file, 'utf8');
  if (overrides(root, app, variant, key) || !source.includes(overridesStart)) throw new QueueError(`${path} cannot take the key ${key}.`, 409);
  return { file, path, content: source.replace(overridesStart, () => `${overridesStart}  ${key}: ${spell(after, "'")},\n`) };
}

const replace = (root: string, match: Match, after: string): Write =>
  ({ file: match.file, path: relative(root, match.file), content: match.source.replace(match.literal, () => spell(after, match.quote)) });

const reasonOf = (error: unknown) => error instanceof Error ? error.message : String(error);

/** The ways a Save can change the text in the selected variants. The first is the default. */
export function planText(root: string, edit: Pick<TextEdit, 'app' | 'variants' | 'before'>): TextOption[] {
  const option = (handling: TextOption['handling'], files: string[], variants: readonly string[], reason: string | null = null) =>
    ({ handling, files, variants: [...variants], reason });
  const data = dataOf(root, edit);
  if (data) {
    // Every variant that has no own copy of the text shows the shared data.
    const changed = appVariants(root, edit.app).filter(variant => visible(root, edit.app, variant, edit.before).own.length === 0);
    const places = data.places > 1 ? ` (${data.places} places)` : '';
    return [option('data', [data.path], changed, `The text is shared data in ${data.path}${places}, so it changes in every variant.`)];
  }
  let locations: Location[];
  try {
    locations = edit.variants.map(variant => locate(root, edit.app, variant, edit.before));
  } catch (error) {
    return [option('request', [], edit.variants, reasonOf(error))];
  }
  const ownFiles = locations.filter(location => location.own).map(location => relative(root, location.match.file));
  const shared = locations.filter(location => !location.own);
  if (!shared.length) return [option('own', ownFiles, edit.variants)];

  // Every variant that sees the same shared literal and does not override its copy key shows the shared edit.
  const { match } = shared[0];
  const key = copyKey(match);
  const affected = appVariants(root, edit.app).filter(variant => {
    try {
      const location = locate(root, edit.app, variant, edit.before);
      return !location.own && location.match.file === match.file && !(key && overrides(root, edit.app, variant, key));
    } catch {
      return false;
    }
  });
  const changed = [...new Set([...locations.filter(location => location.own).map(location => location.variant), ...affected])].sort();
  const sharedOption = option('shared', [...ownFiles, relative(root, match.file)], changed);
  const others = affected.filter(variant => !edit.variants.includes(variant));
  if (!others.length) return [sharedOption];
  const path = relative(root, match.file);
  if (!key) return [option('request', [], edit.variants, `The text is in ${path}, which ${others.join(', ')} also show, and it has no copy key.`), sharedOption];
  try {
    const files = shared.map(location => copyOverride(root, edit.app, location.variant, key, 'x').path);
    return [option('override', [...ownFiles, ...files], edit.variants), sharedOption];
  } catch (error) {
    return [option('request', [], edit.variants, reasonOf(error)), sharedOption];
  }
}

/** The file writes of the edit's handling, and the job's write scope. Throws when the handling does not apply now. */
export function textWrites(root: string, edit: TextEdit): { writes: Write[]; scope: string } {
  const options = planText(root, edit);
  if (!options.some(option => option.handling === edit.handling)) {
    throw new QueueError(options.find(option => option.handling === 'request')?.reason ?? 'The text cannot be saved this way now.', 409);
  }
  if (edit.handling === 'data') {
    const data = dataOf(root, edit)!;
    let content = readFileSync(data.file, 'utf8');
    for (const { quote, literal } of spellings(edit.before)) content = content.split(literal).join(spell(edit.after, quote));
    return { writes: [{ file: data.file, path: data.path, content }], scope: 'shared' };
  }
  const locations = edit.variants.map(variant => locate(root, edit.app, variant, edit.before));
  const own = locations.filter(location => location.own);
  const shared = locations.filter(location => !location.own);
  const writes = own.map(location => replace(root, location.match, edit.after));
  const parts = own.map(location => `variant/${appDirectory(edit.app)}/${location.variant}`);
  if (shared.length && edit.handling === 'shared') {
    writes.push(replace(root, shared[0].match, edit.after));
    parts.push('shared');
  } else if (shared.length) {
    const key = copyKey(shared[0].match)!;
    writes.push(...shared.map(location => copyOverride(root, edit.app, location.variant, key, edit.after)));
    parts.push(...shared.map(location => `variant/${appDirectory(edit.app)}/${location.variant}`));
  }
  return { writes, scope: parts.join('+') };
}

function write(file: string, content: string) {
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, content);
  renameSync(temporary, file);
}

/** Writes the edit. Returns the changed files, relative to the root. */
export function saveText(root: string, edit: TextEdit) {
  const { writes } = textWrites(root, edit);
  writes.forEach(entry => write(entry.file, entry.content));
  return writes.map(entry => entry.path);
}
