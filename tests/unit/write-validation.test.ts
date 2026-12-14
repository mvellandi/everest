// Every write path of the queue runs the same field checks before it makes a worktree (finding 8 of the
// architecture review of 2026-12-13): submit, Save on the Edits row, and Save text.
import { describe, expect, it } from 'vitest';
import { styleProblem, validateEdits, validateSubmission, validateTextEdit, type EditInput } from '../../src/workspace/review/queue/protocol.ts';
import { styleSubmission, variantOf } from '../support/queue-fixtures.ts';
import { clubWebApp, emailApp, twitterApp } from '../../src/workspace/apps.ts';

const style = { id: 'color', updatedAt: '2026-12-13T10:00:00Z', variant: 'field-quest', rule: '.book-hero .intro', media: '', interaction: 'base' as const, property: 'color', value: '#486552' };
const text = { app: clubWebApp.id, variants: ['field-quest'] as [string], before: 'Field notes', after: 'Trail notes', handling: 'own' as const };
const edits = (change: Partial<EditInput>): EditInput => ({ app: clubWebApp.id, variants: ['field-quest'], styles: [style], texts: [], ...change });

describe('write validation', () => {
  it('accepts a valid Save, Save text, and submission', () => {
    expect(() => validateEdits(edits({ texts: [text] }))).not.toThrow();
    expect(() => validateTextEdit(text)).not.toThrow();
    expect(() => validateSubmission(styleSubmission)).not.toThrow();
  });

  it('refuses a style value that is not one plain declaration', () => {
    expect(styleProblem({ property: 'color', value: 'red; } body { display: none', media: '' })).toMatch(/single CSS value/);
    expect(styleProblem({ property: 'color', value: 'red !important', media: '' })).toMatch(/single CSS value/);
    expect(styleProblem({ property: 'color', value: 'red /* x */', media: '' })).toMatch(/single CSS value/);
    expect(styleProblem({ property: 'content', value: '"x"', media: '' })).toMatch(/does not edit content/);
    expect(styleProblem({ property: 'color', value: 'red', media: '(max-width: 300px)' })).toMatch(/width range/);
    expect(styleProblem({ property: 'font-size', value: 'clamp(1rem, calc(0.5rem + 2vw), 2rem)', media: '(max-width: 480px)' })).toBeNull();
  });

  it('keeps every style and text of a Save inside its declared variants', () => {
    expect(() => validateEdits(edits({ styles: [{ ...style, variant: 'pocket-atlas' }] }))).toThrow(/pocket-atlas, which this save does not include/);
    expect(() => validateEdits(edits({ styles: [], texts: [{ ...text, variants: ['field-quest', 'pocket-atlas'] }] }))).toThrow(/pocket-atlas/);
    expect(() => validateEdits(edits({ styles: [], texts: [{ ...text, app: twitterApp.id }] }))).toThrow(/belongs to twitter, not club-web/);
    expect(() => validateEdits(edits({ styles: [style, style] }))).toThrow(/unique/);
    expect(() => validateEdits(edits({ styles: [{ ...style, rule: '.a } .b {' }] }))).toThrow(/single selector/);
    expect(() => validateEdits(edits({ styles: [], texts: [] }))).toThrow(/No edits/);
  });

  it('refuses variant IDs that could leave the variant folder, and apps without review support', () => {
    expect(() => validateEdits(edits({ variants: ['../../..'], styles: [] , texts: [{ ...text, variants: ['../../..'] }] }))).toThrow(/Invalid variant ID/);
    expect(() => validateTextEdit({ ...text, variants: ['field-quest', 'field-quest'] })).toThrow(/once/);
    expect(() => validateTextEdit({ ...text, app: emailApp.id })).toThrow(/does not support/);
    expect(() => validateSubmission(variantOf(styleSubmission, { key: 'bad', variant: '../x' }))).toThrow(/Invalid variant ID/);
  });
});
