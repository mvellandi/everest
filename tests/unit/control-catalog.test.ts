// The inspector's control catalog (controls/catalog.ts) is the one description of the controls for the inspector, the
// review queue's property check, the guide, and agents.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { controlsTables, editableProperties, inspectorSections } from '../../src/workspace/review/controls/catalog.ts';
import { keywordProperties } from '../../src/workspace/review/properties.ts';

test('the editable properties are the sections\' properties, each in one section, in the order the selection reads them', () => {
  expect(editableProperties).toEqual([
    'display', 'flex-direction', 'flex-wrap', 'align-items', 'justify-content', 'justify-items', 'gap', 'align-self', 'justify-self',
    'width', 'max-width', 'height', 'flex-grow',
    'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
    'opacity', 'border-radius', 'background-color', 'border-style', 'border-width', 'border-color',
    'font-size', 'font-weight', 'font-style', 'text-decoration-line', 'line-height', 'letter-spacing', 'color', 'text-align',
    'outline-style', 'outline-width', 'outline-color', 'outline-offset',
  ]);
  expect(new Set(editableProperties).size).toBe(editableProperties.length);
  expect(keywordProperties.every(property => editableProperties.includes(property))).toBe(true);
});

test('every control writes only editable properties, and every editable property has a control that writes it', () => {
  const controls = inspectorSections.flatMap(section => section.controls);
  const writes = new Set(controls.flatMap(control => control.writes));
  expect([...writes].filter(property => !editableProperties.includes(property))).toEqual([]);
  expect(editableProperties.filter(property => !writes.has(property))).toEqual([]);
  const ids = controls.map(control => control.id);
  expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
});

test('the guide control tables are made from the catalog (npm run review:contract -- --guide)', () => {
  const guide = readFileSync('guides/review-board.md', 'utf8');
  const block = guide.match(/<!-- controls:start -->\n([\s\S]*?)\n<!-- controls:end -->/)?.[1];
  expect(block).toBe(controlsTables());
});
