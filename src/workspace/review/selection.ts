// Stable element identity for review changes. An element is identified by its nearest review anchor
// (an element with data-review-id) and a child path from that anchor. Without an anchor, `main` or `body` is used.

export interface ElementIdentity {
  reviewId: string | null;
  reviewKey: string | null;
  /** Anchor selector without the instance key: a data-review-id selector, `main`, or `body`. */
  anchor: string;
  /** Child path from the anchor, for example `div.card-header > h3 > a`. Empty when the anchor is selected. */
  path: string;
  /**
   * The path that also matches the element at the same place in each similar sibling: `path` without the
   * `:nth-of-type()` of the nearest step whose parent has more siblings like it. Null when no step repeats.
   */
  similar: string | null;
  /**
   * The selector of every element on the page with the element's tag and classes, for example `main p.intro`. The
   * page is `main`, or `body` outside it. Null when the element has no class.
   */
  classed: string | null;
  label: string;
}

/** The elements of a change: this one, every instance or similar element (`all`), or every element of its class. */
export type Instances = 'one' | 'all' | 'class';

const attribute = (name: string, value: string) => `[${name}="${CSS.escape(value)}"]`;
const plainClass = /^[a-z][\w-]*$/i;

function anchorOf(element: Element) {
  return element.closest('[data-review-id]') ?? element.closest('main') ?? element.ownerDocument.body;
}

function baseStep(node: Element) {
  const classes = [...node.classList].filter(name => plainClass.test(name) && !name.startsWith('data-review')).slice(0, 2);
  return node.localName + classes.map(name => '.' + CSS.escape(name)).join('');
}

function step(node: Element) {
  const siblings = node.parentElement ? [...node.parentElement.children].filter(child => child.localName === node.localName) : [];
  return siblings.length > 1 ? `${baseStep(node)}:nth-of-type(${siblings.indexOf(node) + 1})` : baseStep(node);
}

/** Whether the parent has another child with the same tag and classes, for example the next card of a list. */
function repeats(node: Element) {
  const base = baseStep(node);
  return [...node.parentElement?.children ?? []].some(child => child !== node && baseStep(child) === base);
}

export function describe(node: Element) {
  const reviewId = node.getAttribute('data-review-id');
  if (reviewId) {
    const key = node.getAttribute('data-review-key');
    return key ? `${reviewId} (${key})` : reviewId;
  }
  const name = [...node.classList].find(entry => plainClass.test(entry));
  return node.localName + (name ? '.' + name : '');
}

export function identify(element: Element): ElementIdentity {
  const anchor = anchorOf(element);
  const nodes: Element[] = [];
  for (let node: Element | null = element; node && node !== anchor; node = node.parentElement) nodes.unshift(node);
  const steps = nodes.map(step);
  const repeated = nodes.findLastIndex(repeats);
  const reviewId = anchor.getAttribute('data-review-id');
  const own = baseStep(element);
  return {
    reviewId,
    reviewKey: anchor.getAttribute('data-review-key'),
    anchor: reviewId ? attribute('data-review-id', reviewId) : anchor.localName,
    path: steps.join(' > '),
    similar: repeated < 0 ? null : steps.map((entry, index) => index === repeated ? baseStep(nodes[index]) : entry).join(' > '),
    classed: own.includes('.') ? `${element.closest('main') ? 'main' : 'body'} ${own}` : null,
    label: element === anchor ? describe(anchor) : `${describe(anchor)} › ${describe(element)}`,
  };
}

/**
 * `all` matches every instance of a keyed component (the anchor without its key). Without a key, it matches every
 * similar element (`similar`). `class` matches every element of the element's tag and classes on the page.
 */
export function selectorFor(identity: ElementIdentity, instances: Instances): string {
  if (instances === 'class') return identity.classed ?? selectorFor(identity, 'one');
  const key = instances === 'one' && identity.reviewKey ? attribute('data-review-key', identity.reviewKey) : '';
  const base = identity.anchor + key;
  const path = instances === 'all' && !identity.reviewKey ? identity.similar ?? identity.path : identity.path;
  return path ? `${base} > ${path}` : base;
}

/**
 * The element's place among similar elements, from the `:nth-of-type()` that `similar` removes from `path`. Null
 * when no step repeats. It counts siblings with the same tag, so it tells similar elements apart but can skip numbers.
 */
export function placeOf(identity: ElementIdentity) {
  if (!identity.similar) return null;
  const similar = identity.similar.split(' > ');
  const differs = identity.path.split(' > ').find((entry, index) => entry !== similar[index]);
  return Number(differs?.match(/:nth-of-type\((\d+)\)$/)?.[1]) || null;
}

/** Whether a recorded element is the identity's element, or covers it in the all-instances scope. */
export function sameElement(element: ElementIdentity, identity: ElementIdentity, instances: Instances) {
  // The class scope crosses component anchors: it covers every element of the class on the page.
  if (instances === 'class' && element.classed !== null && element.classed === identity.classed) return true;
  if (element.anchor !== identity.anchor) return false;
  if (element.path === identity.path) return instances !== 'one' || element.reviewKey === identity.reviewKey;
  return instances === 'all' && !element.reviewKey && element.similar !== null && element.similar === identity.similar;
}

/** Ancestors whose class names a page part. Their classes come first as the context of a rule. */
const sections = new Set(['section', 'article', 'aside', 'nav', 'dialog', 'form']);

/**
 * A short class selector for source CSS (edits.css) that matches exactly `targets` on this page. It uses no review
 * attributes. The order: the element's class in the nearest page part (`.book-hero .intro`), then in any classed
 * ancestor, then in two ancestors, then a structural path from the nearest classed ancestor.
 * Risk: a selector that fits this page can also match elements on other routes.
 */
export function ruleFor(element: Element, targets: readonly Element[]) {
  const doc = element.ownerDocument;
  const wanted = new Set(targets);
  const fits = (selector: string) => {
    const found = doc.querySelectorAll(selector);
    return found.length === wanted.size && [...found].every(node => wanted.has(node));
  };
  const classesOf = (node: Element) => [...node.classList].filter(name => plainClass.test(name) && !name.startsWith('review'))
    .map(name => '.' + CSS.escape(name));
  const own = classesOf(element);
  const leaves = own.length ? own : [element.localName];
  const near: string[] = [];
  const all: string[] = [];
  const root = doc.getElementById('root');
  for (let node = element.parentElement; node && node !== root && node.localName !== 'body'; node = node.parentElement) {
    if (sections.has(node.localName)) near.push(...classesOf(node));
    all.push(...classesOf(node));
  }
  for (const context of [...near, ...all]) {
    for (const leaf of leaves) if (fits(`${context} ${leaf}`)) return `${context} ${leaf}`;
  }
  for (const [index, outer] of all.entries()) {
    for (const inner of all.slice(0, index)) {
      for (const leaf of leaves) if (fits(`${outer} ${inner} ${leaf}`)) return `${outer} ${inner} ${leaf}`;
    }
  }
  const steps: string[] = [];
  for (let node: Element | null = element; node && node !== root; node = node.parentElement) {
    steps.unshift(step(node));
    const parent = node.parentElement;
    const context = parent && parent !== root ? classesOf(parent)[0] : undefined;
    if (context && fits(`${context} > ${steps.join(' > ')}`)) return `${context} > ${steps.join(' > ')}`;
  }
  return steps.join(' > ');
}

/** The element and its ancestors up to `main` (inclusive), outermost first. */
export function ancestry(element: Element) {
  const chain: Element[] = [];
  for (let node: Element | null = element; node && node.localName !== 'body' && node.localName !== 'html'; node = node.parentElement) {
    chain.unshift(node);
    if (node.localName === 'main') break;
  }
  return chain;
}
