// CSS source attribution for agents (phase 5 of the architecture review of 2026-12-13). Chrome DevTools Protocol
// matches the rules; this module only picks the declaration that wins from what CSS.getMatchedStylesForNode returns,
// and finds its line in the source file. It is not a cascade evaluator: when it cannot tell, it says so (`unknown`).
// The review board does not use it. `npm run review:source` (scripts/review-source.ts) runs it for agents.

/** The subset of the Chrome DevTools Protocol CSS types that attribution reads. */
export type CdpProperty = {
  name: string; value: string; important?: boolean; implicit?: boolean; text?: string; parsedOk?: boolean;
  disabled?: boolean; range?: unknown; longhandProperties?: ReadonlyArray<{ name: string; value: string }>;
};
export type CdpStyle = { styleSheetId?: string; cssProperties: ReadonlyArray<CdpProperty> };
export type CdpRule = {
  styleSheetId?: string; origin: string;
  selectorList: { text: string; selectors: ReadonlyArray<{ text: string; specificity?: { a: number; b: number; c: number } }> };
  style: CdpStyle; media?: ReadonlyArray<{ text: string }>; layers?: ReadonlyArray<{ text: string }>;
  containerQueries?: ReadonlyArray<{ text: string }>; supports?: ReadonlyArray<{ text: string }>;
};
export type CdpRuleMatch = { rule: CdpRule; matchingSelectors: ReadonlyArray<number> };
export type CdpMatched = {
  inlineStyle?: CdpStyle; attributesStyle?: CdpStyle; matchedCSSRules?: ReadonlyArray<CdpRuleMatch>;
  inherited?: ReadonlyArray<{ inlineStyle?: CdpStyle; matchedCSSRules?: ReadonlyArray<CdpRuleMatch> }>;
};

/** One declaration that applies to the element or to an ancestor. */
export type Declaration = {
  origin: 'inline' | 'attribute' | 'author' | 'user-agent' | 'other';
  /** The selector that matched, or `style=""` for the inline style. */
  selector: string;
  specificity: string | null;
  /** The declaration as written in the source, for example `color: var(--muted)`. */
  text: string;
  value: string;
  important: boolean;
  styleSheetId: string | null;
  at: ReadonlyArray<string>;
};
export type Attribution =
  | { kind: 'declared'; winner: Declaration; overridden: ReadonlyArray<Declaration> }
  | { kind: 'inherited'; winner: Declaration; ancestor: number; overridden: ReadonlyArray<Declaration> }
  | { kind: 'none' }
  | { kind: 'unknown'; reason: string; candidates: ReadonlyArray<Declaration> };

/** Properties that inherit by default, plus custom properties. Others take their initial value without a declaration. */
const inheritedProperties = new Set([
  'color', 'font', 'font-family', 'font-size', 'font-style', 'font-variant', 'font-weight', 'font-stretch',
  'font-feature-settings', 'font-variation-settings', 'font-kerning', 'font-optical-sizing', 'line-height',
  'letter-spacing', 'word-spacing', 'text-align', 'text-align-last', 'text-indent', 'text-transform', 'text-shadow',
  'text-wrap', 'text-wrap-mode', 'text-wrap-style', 'white-space', 'white-space-collapse', 'word-break',
  'overflow-wrap', 'hyphens', 'tab-size', 'direction', 'writing-mode', 'visibility', 'cursor', 'quotes',
  'list-style', 'list-style-type', 'list-style-position', 'list-style-image', 'border-collapse', 'border-spacing',
  'caption-side', 'empty-cells', 'orphans', 'widows', 'caret-color', 'accent-color', 'color-scheme',
  'text-underline-position', 'text-decoration-skip-ink', 'text-rendering', 'pointer-events', 'paint-order',
  '-webkit-text-fill-color', '-webkit-text-stroke', 'fill', 'stroke',
]);
export const inherits = (property: string) => property.startsWith('--') || inheritedProperties.has(property);

const specificityText = (rule: CdpRule, matching: ReadonlyArray<number>) => {
  const all = matching.map(index => rule.selectorList.selectors[index]?.specificity).filter(value => value !== undefined);
  if (!all.length) return null;
  const best = all.reduce((a, b) => (b.a - a.a || b.b - a.b || b.c - a.c) > 0 ? b : a);
  return `${best.a},${best.b},${best.c}`;
};

const conditions = (rule: CdpRule) => [
  ...(rule.layers ?? []).map(layer => `@layer ${layer.text}`),
  ...(rule.media ?? []).map(media => `@media ${media.text}`),
  ...(rule.containerQueries ?? []).map(query => `@container ${query.text}`),
  ...(rule.supports ?? []).map(supports => `@supports ${supports.text}`),
];

/**
 * The longhands that a declared name sets, in physical form, for example `margin-inline` → margin-left, margin-right.
 * The browser gives the longhands (scripts/review-source.ts); a longhand gives itself.
 */
export type Longhands = (name: string) => ReadonlyArray<string>;

/** The physical name of a logical longhand, for horizontal writing (the only writing mode of the apps). */
export function physical(name: string, rtl = false) {
  const [start, end] = rtl ? ['right', 'left'] : ['left', 'right'];
  return name
    .replace(/^inset-inline-start$/, start).replace(/^inset-inline-end$/, end)
    .replace(/^inset-block-start$/, 'top').replace(/^inset-block-end$/, 'bottom')
    .replace(/^border-start-start-radius$/, `border-top-${start}-radius`).replace(/^border-start-end-radius$/, `border-top-${end}-radius`)
    .replace(/^border-end-start-radius$/, `border-bottom-${start}-radius`).replace(/^border-end-end-radius$/, `border-bottom-${end}-radius`)
    .replace(/-inline-start(?=$|-)/, `-${start}`).replace(/-inline-end(?=$|-)/, `-${end}`)
    .replace(/-block-start(?=$|-)/, '-top').replace(/-block-end(?=$|-)/, '-bottom')
    .replace(/^(min-|max-)?inline-size$/, '$1width').replace(/^(min-|max-)?block-size$/, '$1height');
}

/** The declarations of one style that set the property, as written. A longhand written as a shorthand gives the shorthand. */
function declarationsIn(style: CdpStyle | undefined, property: string, longhands: Longhands) {
  if (!style) return [];
  const target = physical(property);
  const usable = style.cssProperties.filter(item => item.parsedOk !== false && !item.disabled);
  const found: Array<{ text: string; value: string; important: boolean }> = [];
  for (const item of usable) {
    // Expanded longhands of a shorthand have no text and no range: the shorthand stands for them.
    if (item.text === undefined && item.range === undefined) continue;
    const sets = item.name === property || [item.name, ...longhands(item.name)].map(name => physical(name)).includes(target);
    if (!sets) continue;
    const longhand = item.longhandProperties?.find(entry => physical(entry.name) === target);
    found.push({ text: clean(item.text ?? `${item.name}: ${item.value}`), value: longhand?.value || item.value, important: !!item.important });
  }
  return found;
}

const clean = (text: string) => text.trim().replace(/;$/, '').replace(/\s+/g, ' ');

/** Every declaration of the property for one element, in cascade order before !important (last wins). */
export function declarationsFor(property: string, matched: Pick<CdpMatched, 'inlineStyle' | 'attributesStyle' | 'matchedCSSRules'>, longhands: Longhands = () => []) {
  const list: Declaration[] = [];
  for (const found of declarationsIn(matched.attributesStyle, property, longhands)) {
    list.push({ origin: 'attribute', selector: 'HTML attribute', specificity: null, ...found, styleSheetId: null, at: [] });
  }
  for (const match of matched.matchedCSSRules ?? []) {
    const rule = match.rule;
    const origin = rule.origin === 'regular' ? 'author' : rule.origin === 'user-agent' ? 'user-agent' : 'other';
    const selector = match.matchingSelectors.map(index => rule.selectorList.selectors[index]?.text).filter(Boolean).join(', ')
      || rule.selectorList.text;
    for (const found of declarationsIn(rule.style, property, longhands)) {
      list.push({ origin, selector, specificity: specificityText(rule, match.matchingSelectors), ...found, styleSheetId: rule.styleSheetId ?? null, at: conditions(rule) });
    }
  }
  for (const found of declarationsIn(matched.inlineStyle, property, longhands)) {
    list.push({ origin: 'inline', selector: 'style=""', specificity: null, ...found, styleSheetId: null, at: [] });
  }
  return list;
}

/** Picks the winner among one element's declarations: the last important one, else the last one. */
function pick(list: ReadonlyArray<Declaration>): Attribution | null {
  if (!list.length) return null;
  const important = list.filter(item => item.important);
  // !important reverses the order of cascade layers and of origins; the list is not ordered for that case.
  const layered = important.some(item => item.at.some(at => at.startsWith('@layer')));
  if (important.length && (layered || important.some(item => item.origin === 'user-agent'))) {
    return { kind: 'unknown', reason: 'Several !important declarations across layers or origins; the order is not certain.', candidates: [...list].reverse() };
  }
  const winner = important.at(-1) ?? list.at(-1)!;
  return { kind: 'declared', winner, overridden: [...list].reverse().filter(item => item !== winner) };
}

/** The declaration that gives the element its value of the property, on the element or inherited from an ancestor. */
export function attribute(property: string, matched: CdpMatched, longhands: Longhands = () => []): Attribution {
  const own = pick(declarationsFor(property, matched, longhands));
  if (own) return own;
  if (!inherits(property)) return { kind: 'none' };
  const ancestors = matched.inherited ?? [];
  for (const [index, ancestor] of ancestors.entries()) {
    const found = pick(declarationsFor(property, ancestor, longhands));
    if (found?.kind === 'declared') return { kind: 'inherited', winner: found.winner, ancestor: index, overridden: found.overridden };
    if (found) return found;
  }
  return { kind: 'none' };
}

/** Every property name that the matched styles declare, to ask the browser for their longhands. */
export function declaredNames(matched: CdpMatched) {
  const styles = [matched.inlineStyle, matched.attributesStyle, ...(matched.matchedCSSRules ?? []).map(match => match.rule.style),
    ...(matched.inherited ?? []).flatMap(entry => [entry.inlineStyle, ...(entry.matchedCSSRules ?? []).map(match => match.rule.style)])];
  return [...new Set(styles.flatMap(style => style?.cssProperties.map(item => item.name) ?? []))];
}

/** The custom properties that a value reads, for example `--muted` in `color-mix(in srgb, var(--muted), white)`. */
export const referencedVariables = (value: string) => [...new Set([...value.matchAll(/var\(\s*(--[\w-]+)/g)].map(match => match[1]!))];

/**
 * The 1-based line of a declaration in a source file, or null. The browser's copy of a file can differ from the source
 * (Tailwind, `@import`), so the line comes from the source text: the declaration as written, inside a rule whose
 * selector contains the matched selector. One match without the selector is accepted too.
 */
export function lineOf(source: string, selector: string, declaration: string): number | null {
  const normalize = (text: string) => text.replace(/\s+/g, ' ').replace(/\s*:\s*/, ': ').trim();
  const wanted = normalize(declaration);
  const lines = source.split('\n');
  const hits = lines.flatMap((line, index) =>
    line.split(';').some(part => normalize(part.slice(part.lastIndexOf('{') + 1).replace(/}/g, '')) === wanted) ? [index] : []);
  if (!hits.length) return null;
  const selectors = selector.split(',').map(text => text.trim()).filter(Boolean);
  const ruleOf = (index: number) => {
    // The text from the last closing brace before the line to the line itself holds the rule's selector.
    let start = index;
    while (start > 0 && !lines[start - 1]!.includes('}')) start -= 1;
    return lines.slice(start, index + 1).join(' ').replace(/\s+/g, ' ');
  };
  const near = hits.filter(index => selectors.some(text => ruleOf(index).includes(text) || ruleOf(index).includes(text.replace(/:where\((.*)\)/, '$1'))));
  if (near.length === 1) return near[0]! + 1;
  if (!near.length && hits.length === 1) return hits[0]! + 1;
  return null;
}
