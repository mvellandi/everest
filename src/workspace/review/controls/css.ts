// Maps the inspector's design controls to CSS longhand values and back. The controls use editor terms
// (flow, alignment cell, Hug, Fill); a review change always records CSS properties.

/** A CSS value to record. With `variant`, it applies to that selected variant only. */
export interface Style { property: string; value: string; variant?: string }
export type Flow = 'block' | 'vertical' | 'horizontal' | 'grid';
export type SizeMode = 'fixed' | 'hug' | 'fill';
/** The parent's layout. `alignItems` and `justifyItems` decide whether an automatic size stretches across it. */
export interface Parent { display: string; direction: string; alignItems?: string; justifyItems?: string }
export const positions = ['start', 'center', 'end'] as const;
export type Position = typeof positions[number];

const keyword: Record<string, string> = {
  'flex-start': 'start', 'flex-end': 'end', left: 'start', right: 'end', 'self-start': 'start', 'self-end': 'end',
  'inline-flex': 'flex', 'inline-grid': 'grid', 'inline-block': 'block', inline: 'block',
};
export const normalize = (value: string) => keyword[value] ?? value;

/** The first length in a computed value as a number, or null when the value has none (`normal`, `auto`). */
export function pixels(value: string) {
  const number = Number.parseFloat(value);
  return Number.isFinite(number) ? number : null;
}

/**
 * Each length of a value with one or more parts, such as `16px 24px` for a gap or `8px 8px 0px 0px / 4px` for a
 * radius. `normal` is 0. Null when a part is not a px length, such as `50%`.
 */
export function lengths(value: string): number[] | null {
  const parts = value.trim().split(/[\s/]+/).filter(Boolean)
    .map(part => part === 'normal' || part === '0' ? 0 : part.endsWith('px') ? Number.parseFloat(part) : Number.NaN);
  return parts.length > 0 && parts.every(Number.isFinite) ? parts : null;
}

export const px = (value: number) => `${Math.round(value * 100) / 100}px`;

export function flowOf(display: string, direction: string): Flow {
  const kind = normalize(display);
  if (kind === 'grid') return 'grid';
  if (kind === 'flex') return direction.startsWith('column') ? 'vertical' : 'horizontal';
  return 'block';
}

export function flowStyles(flow: Flow): Style[] {
  switch (flow) {
    case 'block': return [{ property: 'display', value: 'block' }];
    case 'grid': return [{ property: 'display', value: 'grid' }];
    case 'vertical': return [{ property: 'display', value: 'flex' }, { property: 'flex-direction', value: 'column' }];
    case 'horizontal': return [{ property: 'display', value: 'flex' }, { property: 'flex-direction', value: 'row' }];
  }
}

// The alignment matrix has a horizontal and a vertical position. Which CSS property each axis sets
// depends on the flow: a horizontal flex row justifies along x, a vertical one along y, and a grid
// aligns its items in both axes.
function axes(flow: Flow) {
  switch (flow) {
    case 'horizontal': return { x: 'justify-content', y: 'align-items' };
    case 'vertical': return { x: 'align-items', y: 'justify-content' };
    case 'grid': return { x: 'justify-items', y: 'align-items' };
    case 'block': return null;
  }
}

export function alignmentOf(flow: Flow, values: Record<string, string>) {
  const axis = axes(flow);
  if (!axis) return null;
  // `normal` acts as start for justify-content and as stretch for align-items and justify-items.
  const read = (property: string) => {
    const value = normalize(values[property] ?? '');
    return value === 'normal' ? (property === 'justify-content' ? 'start' : 'stretch') : value;
  };
  const x = read(axis.x);
  const y = read(axis.y);
  const isPosition = (value: string): value is Position => (positions as readonly string[]).includes(value);
  return isPosition(x) && isPosition(y) ? { x, y } : null;
}

export function alignmentStyles(flow: Flow, x: Position, y: Position): Style[] {
  const axis = axes(flow);
  return axis ? [{ property: axis.x, value: x }, { property: axis.y, value: y }] : [];
}

/** The properties that align one child in its parent: across a flex row or column, and on both axes of a grid. */
export function selfAxes(parent: Parent | null): { x?: string; y?: string } {
  switch (parent ? flowOf(parent.display, parent.direction) : 'block') {
    case 'horizontal': return { y: 'align-self' };
    case 'vertical': return { x: 'align-self' };
    case 'grid': return { x: 'justify-self', y: 'align-self' };
    case 'block': return {};
  }
}

/** Automatic margins place a block in its parent: the automatic side takes the free space. */
const blockSides = { start: ['0px', 'auto'], center: ['auto', 'auto'], end: ['auto', '0px'] } as const;

export const blockMargins = (position: Position): Style[] => [
  { property: 'margin-left', value: blockSides[position][0] }, { property: 'margin-right', value: blockSides[position][1] },
];

/**
 * The position that the left and right margins set, with one entry for each selected element. Only automatic
 * margins set a position, so two lengths set none. Elements that differ set none.
 */
export function blockPosition(lefts: readonly string[], rights: readonly string[]): Position | null {
  const left = lefts[0], right = rights[0];
  if (!lefts.every(value => value === left) || !rights.every(value => value === right) || (left !== 'auto' && right !== 'auto')) return null;
  return positions.find(position => blockSides[position][0] === left && blockSides[position][1] === right) ?? null;
}

/** The property that distributes free space along the flow, for "space between". */
export const distributeProperty = (flow: Flow) => flow === 'horizontal' || flow === 'vertical' ? 'justify-content' : null;

const mainAxis = (parent: Parent | null) => {
  const flow = parent ? flowOf(parent.display, parent.direction) : 'block';
  return flow === 'horizontal' ? 'width' : flow === 'vertical' ? 'height' : null;
};

/** The element values that decide a size mode. `value` is the source keyword or the draft of `width` or `height`. */
export interface Sizing { value: string; grow: string; display: string; alignSelf: string; justifySelf: string }

const stretches = (self: string, items: string | undefined) => {
  const value = self === 'auto' ? items ?? 'normal' : self;
  return value === 'normal' || value === 'stretch';
};

/**
 * The size mode a recorded value expresses. A length is Fixed. `auto` takes its meaning from the layout: it fills a
 * flex child's main axis only with flex-grow, it fills the cross axis or a grid cell when the child stretches, and it
 * fills the width of a block. Otherwise, it hugs the contents.
 */
export function sizeModeOf(size: Sizing, axis: 'width' | 'height', parent: Parent | null): SizeMode {
  const { value } = size;
  if (value === 'fit-content' || value === 'max-content' || value === 'min-content') return 'hug';
  if (value === 'stretch' || value === '-webkit-fill-available' || value === '100%') return 'fill';
  const main = mainAxis(parent) === axis;
  if (main && Number.parseFloat(size.grow) > 0) return 'fill';
  if (value !== 'auto') return 'fixed';
  if (size.display.startsWith('inline') || main || !parent) return 'hug';
  switch (flowOf(parent.display, parent.direction)) {
    case 'horizontal': case 'vertical': return stretches(size.alignSelf, parent.alignItems) ? 'fill' : 'hug';
    case 'grid': return axis === 'width'
      ? stretches(size.justifySelf, parent.justifyItems) ? 'fill' : 'hug'
      : stretches(size.alignSelf, parent.alignItems) ? 'fill' : 'hug';
    case 'block': return axis === 'width' ? 'fill' : 'hug';
  }
}

export function sizeStyles(axis: 'width' | 'height', mode: SizeMode, current: number, parent: Parent | null): Style[] {
  const main = mainAxis(parent) === axis;
  switch (mode) {
    case 'fixed': return [{ property: axis, value: px(current) }, ...(main ? [{ property: 'flex-grow', value: '0' }] : [])];
    case 'hug': return [{ property: axis, value: 'fit-content' }, ...(main ? [{ property: 'flex-grow', value: '0' }] : [])];
    case 'fill': return main
      ? [{ property: axis, value: 'auto' }, { property: 'flex-grow', value: '1' }]
      : [{ property: axis, value: 'stretch' }];
  }
}

/** A line height or letter spacing as a factor of the font size: from px, em, or a plain number. `normal` has none. */
export function relativeTo(value: string, fontSize: string) {
  const number = pixels(value);
  if (number === null) return null;
  return Math.round((value.endsWith('px') ? number / (pixels(fontSize) || 1) : number) * 10000) / 10000;
}

export const isBold = (weight: string) => Number(weight) >= 600;
export const isItalic = (style: string) => /^(italic|oblique)/.test(style);
export const hasLine = (decoration: string, line: DecorationLine) => decoration.split(' ').includes(line);
export type DecorationLine = 'underline' | 'line-through';

/** The weight for bold or not bold. It is the source weight when that weight already fits. */
export const boldWeight = (bold: boolean, source: string) => isBold(source) === bold ? source : bold ? '700' : '400';

/** Adds or removes one line and keeps the others, in the order of a computed value. */
export function setLine(decoration: string, line: DecorationLine, present: boolean) {
  const on = (name: string) => name === line ? present : decoration.split(' ').includes(name);
  return ['underline', 'overline', 'line-through'].filter(on).join(' ') || 'none';
}

/** `#rrggbb` and an alpha from 0 to 1 for a computed CSS color, or null for an unknown format. */
export function colorOf(value: string) {
  if (value === 'transparent') return { hex: '#000000', alpha: 0 };
  if (/^#[0-9a-f]{6}$/i.test(value)) return { hex: value.toLowerCase(), alpha: 1 };
  const match = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(value);
  if (!match) return null;
  const hex = '#' + match.slice(1, 4).map(part => Math.round(Number(part)).toString(16).padStart(2, '0')).join('');
  const alpha = match[4] === undefined ? 1 : match[4].endsWith('%') ? Number.parseFloat(match[4]) / 100 : Number(match[4]);
  return { hex, alpha };
}

export const transparent = (value: string) => (colorOf(value)?.alpha ?? 1) === 0;
