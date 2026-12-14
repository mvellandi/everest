import { Schema } from 'effect';
import { expect, test } from 'vitest';
import { LocalDraft, changeKey, changesCss, textDrafts, textGroups, upsertChange } from '../../src/workspace/review/change-set.ts';
import { clubWebApp } from '../../src/workspace/apps.ts';

const change = (interaction: LocalDraft['scope']['interaction'], after: string): LocalDraft => ({
  id: interaction, updatedAt: '2026-12-02T10:00:00Z', app: clubWebApp.id, variant: 'pocket-atlas', variantName: 'Pocket Atlas',
  routeId: 'home', path: '/', url: '/club-web/#/', scenario: null, viewport: { width: 390, height: 844 },
  element: {
    reviewId: null, reviewKey: null, anchor: 'main', path: 'div > a.button', similar: null, classed: null, label: 'main › a.button',
    selector: 'main > div > a.button', rule: '.hero a.button', text: 'Explore the landscape', source: null, state: null,
  },
  scope: { instances: 'one', media: '', interaction }, action: null,
  style: { property: 'background-color', before: 'rgba(0, 0, 0, 0)', after }, text: null, note: null, group: null,
});

test('a change recorded before Save decodes with an empty rule', () => {
  const { element: { rule: _rule, ...element }, ...rest } = change('base', 'red');
  expect(Schema.decodeUnknownSync(LocalDraft)({ ...rest, element }).element.rule).toBe('');
});

test('a change recorded before interaction states decodes as a base change', () => {
  const { scope: { interaction: _interaction, ...scope }, ...rest } = change('base', 'red');
  expect(Schema.decodeUnknownSync(LocalDraft)({ ...rest, scope }).scope.interaction).toBe('base');
});

test('base and hover changes to one property are separate drafts', () => {
  const base = change('base', 'white');
  const hover = change('hover', 'red');
  expect(changeKey(base)).not.toBe(changeKey(hover));
  expect(upsertChange([base], hover)).toEqual([base, hover]);
});

test('a new value replaces a style draft, but each note on one element is its own draft', () => {
  const first = change('base', 'white');
  expect(upsertChange([first], { ...change('base', 'red'), id: 'other' })).toEqual([{ ...change('base', 'red'), id: 'base' }]);
  const note = (id: string, text: string): LocalDraft => ({ ...first, id, style: null, note: text });
  expect(upsertChange([note('a', 'Lighter.')], note('b', 'Bigger.'))).toEqual([note('a', 'Lighter.'), note('b', 'Bigger.')]);
});

test('a text draft belongs to its page; a style draft with the same selector on another page is the same draft', () => {
  const style = change('base', 'red');
  const elsewhere = { ...change('base', 'blue'), id: 'elsewhere', routeId: 'book', path: '/book', url: '/club-web/#/book' };
  expect(upsertChange([style], elsewhere)).toEqual([{ ...elsewhere, id: 'base' }]);
  const text = (id: string, path: string, after: string): LocalDraft =>
    ({ ...style, id, path, style: null, text: { before: 'Explore the landscape', after } });
  const home = text('home', '/', 'Explore');
  const book = text('book', '/book', 'Read');
  expect(changeKey(home)).not.toBe(changeKey(book));
  expect(upsertChange([home], book)).toEqual([home, book]);
  expect(upsertChange([home, book], text('again', '/', 'Explore more'))).toEqual([text('home', '/', 'Explore more'), book]);
});

test('a hover draft styles the real and the forced hover state', () => {
  expect(changesCss([change('base', 'white'), change('hover', 'red')]).split('\n')).toEqual([
    'main > div > a.button { background-color: white !important; }',
    'main > div > a.button:hover, main > div > a.button[data-review-force-hover] { background-color: red !important; }',
  ]);
});

test('focus and pressed drafts style keyboard focus and the active state', () => {
  expect(changesCss([change('focus', 'green'), change('pressed', 'blue')]).split('\n')).toEqual([
    'main > div > a.button:focus-visible, main > div > a.button[data-review-force-focus] { background-color: green !important; }',
    'main > div > a.button:active, main > div > a.button[data-review-force-active] { background-color: blue !important; }',
  ]);
});

test('a change recorded before component states decodes without an action', () => {
  const { action: _action, ...rest } = change('base', 'red');
  expect(Schema.decodeUnknownSync(LocalDraft)(rest).action).toBeNull();
});

test('a preview shows only its variant text drafts; equal texts group across variants', () => {
  const text = (variant: string, after: string): LocalDraft => ({
    ...change('base', 'red'), id: variant + after, variant, style: null, text: { before: 'Session archive', after },
  });
  const changes = [text('pocket-atlas', 'Archive'), text('field-quest', 'Archive'), text('reading-room', 'Old')];
  expect(textDrafts(changes, 'club-web', 'pocket-atlas').map(draft => draft.text)).toEqual(['Archive']);
  expect(textGroups(changes, 'club-web').map(group => [group.after, group.variants])).toEqual([
    ['Archive', ['field-quest', 'pocket-atlas']], ['Old', ['reading-room']],
  ]);
  expect(changeKey(changes[0])).toContain('#text');
});
