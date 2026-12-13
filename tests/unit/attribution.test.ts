import { describe, expect, it } from 'vitest';
import { attribute, lineOf, physical, referencedVariables, type CdpMatched, type CdpProperty, type CdpRuleMatch } from '../../src/workspace/review/attribution/cascade';

const written = (name: string, value: string, extra: Partial<CdpProperty> = {}): CdpProperty =>
  ({ name, value, text: `${name}: ${value};`, range: {}, ...extra });
const rule = (selector: string, properties: CdpProperty[], extra: Partial<CdpRuleMatch['rule']> = {}): CdpRuleMatch => ({
  matchingSelectors: [0],
  rule: { origin: 'regular', styleSheetId: 's1', selectorList: { text: selector, selectors: [{ text: selector, specificity: { a: 0, b: 1, c: 0 } }] }, style: { cssProperties: properties }, ...extra },
});
const longhands = (name: string) => ({
  'margin-inline': ['margin-inline-start', 'margin-inline-end'],
  background: ['background-color', 'background-image'],
} as Record<string, string[]>)[name] ?? [name];

describe('CSS source attribution', () => {
  it('takes the last declaration in cascade order, and lists the ones it overrides', () => {
    const matched: CdpMatched = { matchedCSSRules: [rule('.intro', [written('color', 'var(--muted)')]), rule('.field-quest .intro', [written('color', '#486552')])] };
    const result = attribute('color', matched);
    expect(result.kind).toBe('declared');
    if (result.kind !== 'declared') return;
    expect(result.winner.selector).toBe('.field-quest .intro');
    expect(result.winner.text).toBe('color: #486552');
    expect(result.overridden.map(item => item.text)).toEqual(['color: var(--muted)']);
  });

  it('prefers an important declaration, and an inline style over rules', () => {
    const important = attribute('color', { matchedCSSRules: [rule('.a', [written('color', 'red', { important: true })]), rule('.b', [written('color', 'blue')])] });
    expect(important.kind === 'declared' && important.winner.selector).toBe('.a');
    const inline = attribute('color', { matchedCSSRules: [rule('.a', [written('color', 'red')])], inlineStyle: { cssProperties: [written('color', 'green')] } });
    expect(inline.kind === 'declared' && inline.winner.origin).toBe('inline');
  });

  it('gives a shorthand or a logical property as written for its physical longhand', () => {
    const matched: CdpMatched = { matchedCSSRules: [
      rule('*', [written('margin', '0')], { layers: [{ text: 'base' }] }),
      rule('.tabs-list', [written('margin-inline', 'auto'), { name: 'margin-inline-start', value: 'auto' }]),
      rule('.button:hover', [written('background', 'var(--secondary)')]),
    ] };
    const margin = attribute('margin-left', matched, name => name === 'margin' ? ['margin-top', 'margin-left'] : longhands(name));
    expect(margin.kind === 'declared' && margin.winner.text).toBe('margin-inline: auto');
    expect(margin.kind === 'declared' && margin.overridden[0]?.at).toEqual(['@layer base']);
    const background = attribute('background-color', matched, longhands);
    expect(background.kind === 'declared' && background.winner.text).toBe('background: var(--secondary)');
    expect(physical('padding-inline-end')).toBe('padding-right');
    expect(physical('padding-inline-end', true)).toBe('padding-left');
    expect(physical('max-inline-size')).toBe('max-width');
  });

  it('follows inheritance only for inherited properties, and reports no declaration otherwise', () => {
    const matched: CdpMatched = { matchedCSSRules: [], inherited: [{ matchedCSSRules: [] }, { matchedCSSRules: [rule('body', [written('color', 'var(--foreground)'), written('padding', '1rem')])] }] };
    const color = attribute('color', matched);
    expect(color.kind).toBe('inherited');
    expect(color.kind === 'inherited' && color.ancestor).toBe(1);
    expect(attribute('padding', matched).kind).toBe('none');
    expect(referencedVariables('color-mix(in srgb, var(--a), var( --b-2, var(--a)))')).toEqual(['--a', '--b-2']);
  });

  it('says unknown for !important across cascade layers', () => {
    const result = attribute('color', { matchedCSSRules: [rule('.a', [written('color', 'red', { important: true })], { layers: [{ text: 'base' }] }), rule('.b', [written('color', 'blue', { important: true })])] });
    expect(result.kind).toBe('unknown');
  });

  it('finds the source line of a declaration in its rule, and gives null when it is not certain', () => {
    const source = ['.card {', '  color: red;', '}', '.field-quest .intro { color: #009933; font-style: italic; }', '.other { color: red; }'].join('\n');
    expect(lineOf(source, '.field-quest .intro', 'color: #009933')).toBe(4);
    expect(lineOf(source, '.field-quest .intro', 'font-style: italic')).toBe(4);
    expect(lineOf(source, '.card', 'color: red')).toBe(2);
    expect(lineOf(source, '.missing', 'color: red')).toBeNull();
    expect(lineOf(source, '*', 'margin: 0')).toBeNull();
  });
});
