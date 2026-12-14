import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { planText, saveText, textWrites } from '../../src/workspace/review/queue/text-source.ts';
import { clubWebApp } from '../../src/workspace/apps.ts';

const roots: string[] = [];
afterEach(() => roots.splice(0).forEach(root => rmSync(root, { recursive: true, force: true })));

const overrides = "import type { CopyOverrides } from '../../../pages/copy';\n\nexport const copy: CopyOverrides = {\n};\n";
const variants = ['field-quest', 'pocket-atlas', 'reading-room'];

function checkout(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'text-source-'));
  roots.push(root);
  for (const variant of variants) files[`src/club-web/variants/${variant}/variant.ts`] ??= 'export {};\n';
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}
const read = (root: string, path: string) => readFileSync(join(root, path), 'utf8');
const edit = (selected: string[], before: string, handling: 'own' | 'shared' | 'override' | 'data', after = 'New') =>
  ({ app: clubWebApp.id, variants: selected as [string, ...string[]], before, after, handling });

test('text in each variant own file: one edit per variant, and the own file wins over a shared one', () => {
  const root = checkout({
    'src/club-web/variants/field-quest/home.ts': "h.h1('Field notes')",
    'src/club-web/variants/pocket-atlas/home.ts': "h.h1('Field notes')",
    'src/pages/home.ts': "h.h1('Field notes')",
  });
  expect(planText(root, edit(['field-quest', 'pocket-atlas'], 'Field notes', 'own'))).toEqual([{
    handling: 'own', files: ['src/club-web/variants/field-quest/home.ts', 'src/club-web/variants/pocket-atlas/home.ts'],
    variants: ['field-quest', 'pocket-atlas'], reason: null,
  }]);
  expect(textWrites(root, edit(['field-quest', 'pocket-atlas'], 'Field notes', 'own')).scope)
    .toBe('variant/club-web/field-quest+variant/club-web/pocket-atlas');
  saveText(root, edit(['field-quest', 'pocket-atlas'], 'Field notes', 'own', "Trail's $& notes"));
  expect(read(root, 'src/club-web/variants/pocket-atlas/home.ts')).toBe("h.h1('Trail\\'s $& notes')");
  expect(read(root, 'src/pages/home.ts')).toBe("h.h1('Field notes')");
});

test('shared data: one option that edits every occurrence in the data file and changes every variant', () => {
  const root = checkout({ 'src/data/fixtures/book.json': '{ "description": "Follow one assistant." }', 'src/workspace/note.ts': "'Follow one assistant.'" });
  const reason = 'The text is shared data in src/data/fixtures/book.json, so it changes in every variant.';
  expect(planText(root, edit(['field-quest'], 'Follow one assistant.', 'data')))
    .toEqual([{ handling: 'data', files: ['src/data/fixtures/book.json'], variants, reason }]);
  expect(() => textWrites(root, edit(['field-quest'], 'Follow one assistant.', 'override'))).toThrow(/cannot be saved this way/);
  expect(textWrites(root, edit(['field-quest'], 'Follow one assistant.', 'data')).scope).toBe('shared');
  expect(saveText(root, edit(['field-quest'], 'Follow one assistant.', 'data', 'Follow "a" helper.'))).toEqual(['src/data/fixtures/book.json']);
  expect(read(root, 'src/data/fixtures/book.json')).toBe('{ "description": "Follow \\"a\\" helper." }');
});

test('shared data with the text in several places: every place changes; a text that is also elsewhere is not data', () => {
  const root = checkout({ 'src/data/fixtures/program.json': '{ "live": { "title": "Show your work?" }, "archive": [{ "title": "Show your work?" }] }' });
  const [plan] = planText(root, edit(['field-quest'], 'Show your work?', 'data'));
  expect(plan).toMatchObject({ handling: 'data', reason: expect.stringContaining('(2 places)') });
  saveText(root, edit(['field-quest'], 'Show your work?', 'data', 'Show the steps?'));
  expect(read(root, 'src/data/fixtures/program.json')).toBe('{ "live": { "title": "Show the steps?" }, "archive": [{ "title": "Show the steps?" }] }');
  const mixed = checkout({ 'src/data/fixtures/book.json': '{ "title": "Atlas" }', 'src/pages/book.ts': "h.h1('Atlas')" });
  expect(planText(mixed, edit(['field-quest'], 'Atlas', 'data'))[0]).toMatchObject({ handling: 'request' });
  const own = checkout({ 'src/data/fixtures/book.json': '{ "title": "Atlas" }', 'src/club-web/variants/field-quest/home.ts': "h.h1('Atlas')" });
  expect(planText(own, edit(['field-quest'], 'Atlas', 'own'))[0]).toMatchObject({ handling: 'own' });
});

test('shared copy text in some variants: overrides in their copy.ts; a variant that overrides the key is not affected', () => {
  const root = checkout({
    'src/pages/copy.ts': "export const defaultCopy = {\n  liveArchiveTitle: 'Session archive',\n};\n",
    'src/club-web/variants/field-quest/copy.ts': overrides,
    'src/club-web/variants/pocket-atlas/copy.ts': "import type { CopyOverrides } from '../../../pages/copy';\n\nexport const copy: CopyOverrides = {\n  liveArchiveTitle: 'Archive',\n};\n",
  });
  const [first, second] = planText(root, edit(['field-quest'], 'Session archive', 'override'));
  expect(first).toEqual({ handling: 'override', files: ['src/club-web/variants/field-quest/copy.ts'], variants: ['field-quest'], reason: null });
  expect(second).toMatchObject({ handling: 'shared', variants: ['field-quest', 'reading-room'] });
  // Reading Room has no copy.ts, so only an agent or the shared edit can change it alone.
  expect(planText(root, edit(['reading-room'], 'Session archive', 'override'))[0])
    .toMatchObject({ handling: 'request', reason: expect.stringContaining('has no copy.ts') });
  expect(textWrites(root, edit(['field-quest'], 'Session archive', 'override')).scope).toBe('variant/club-web/field-quest');
  saveText(root, edit(['field-quest'], 'Session archive', 'override', 'Session Archive'));
  expect(read(root, 'src/club-web/variants/field-quest/copy.ts')).toContain("  liveArchiveTitle: 'Session Archive',\n};");
  expect(read(root, 'src/pages/copy.ts')).toContain("'Session archive'");
  // Field Quest now overrides the key, so Reading Room alone is every variant that shows the shared text.
  expect(planText(root, edit(['reading-room'], 'Session archive', 'shared'))).toMatchObject([{ handling: 'shared', variants: ['reading-room'] }]);
});

test('a missing or repeated literal can only be requested', () => {
  const root = checkout({ 'src/pages/program.ts': "h.p('Live'); h.p(\"Live\")" });
  expect(planText(root, edit(['field-quest'], 'Live', 'shared'))).toEqual([
    { handling: 'request', files: [], variants: ['field-quest'], reason: expect.stringContaining('occurs 2 times') },
  ]);
  expect(planText(root, edit(['field-quest'], 'Missing', 'shared'))[0].reason).toMatch(/not a string literal/);
});
