import { Mount, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Effect, Queue, Schema, Stream } from 'effect';
import { ForcedStateSchema, Identity, Interaction, Source, State, Theme, Viewport, forceAttribute } from './change-set';
import { availableStates, ensureStateTwins, setState } from './state-twins';
import { pendingStep, startStep, stateOf } from './state-steps';
import { ownTextNode, showTexts, sourceText } from './text-drafts';
import { StateAction, StateSteps } from '../manifest';
import { NamedColor, namedColors } from './controls/named-colors';
import { editableProperties, keywordProperties } from './properties';
import { flowOf, selfAxes, type Parent } from './controls/css';
import { readReviewCommit } from './queue/client';
import { Commit } from './queue/protocol';
import { ancestry, describe, identify, ruleFor, selectorFor } from './selection';
import type {} from '../bridge.dev';

const frameStyle = `
.dev-switcher, iframe[data-effect-ui-devtools] { display: none !important; }
[data-review-hover] { outline: 2px dashed #e4572e !important; outline-offset: 2px; }
#review-pick { position: fixed; inset: 0; z-index: 2147483647; cursor: crosshair; width: auto; height: auto; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; overflow: visible; background: transparent; }
#review-pick[data-mode="add"] { cursor: copy; }
#review-pick[data-mode="remove"] { cursor: pointer; }
#review-pick[data-mode="none"] { cursor: not-allowed; }
[data-review-selected]:not([data-review-force-focus]) { outline: 3px solid #e4572e !important; outline-offset: 2px; }
[data-review-selected="additional"]:not([data-review-force-focus]) { outline-color: #2563a6 !important; }
`;
export const pathOf = (win: Window) => win.location.hash.slice(1) || '/';

/**
 * The parent's layout, as the preview shows it with drafts. `room` is how far, in px, the element can move on each
 * axis: with its self alignment in a flex or grid parent, or with automatic side margins in a block parent (x only).
 * Null for an axis that the element cannot set. `hug` is true when centering in a block parent also needs a
 * content-sized width. `alignItems` and `justifyItems` decide whether a child with an automatic size stretches.
 */
export const ParentLayout = Schema.Struct({
  display: Schema.String, direction: Schema.String, alignItems: Schema.String, justifyItems: Schema.String,
  room: Schema.Struct({ x: Schema.NullOr(Schema.Number), y: Schema.NullOr(Schema.Number) }),
  hug: Schema.Boolean,
});
/** The element's width and height as the preview shows them, with drafts (`getComputedStyle`). */
export const LiveSize = Schema.Struct({ width: Schema.String, height: Schema.String });

export const Selection = Schema.Struct({
  identity: Identity,
  /** Class selectors for source CSS: this element, and every instance (selection.ts, ruleFor). */
  rules: Schema.Struct({ one: Schema.String, all: Schema.String, class: Schema.String }),
  matchingCount: Schema.Int,
  /** How many elements on the page have the element's tag and classes (identity `classed`). 1 without a class. */
  classCount: Schema.Int,
  routeId: Schema.NullOr(Schema.String),
  path: Schema.String,
  url: Schema.String,
  scenario: Schema.NullOr(Schema.String),
  viewport: Viewport,
  theme: Theme,
  sourceCommit: Schema.NullOr(Commit),
  text: Schema.String,
  source: Schema.NullOr(Source),
  state: Schema.NullOr(State),
  /** The measured value of each editable property (`getComputedStyle`). Number fields show it. */
  before: Schema.Record(Schema.String, Schema.String),
  /**
   * The computed value of each keyword property (properties.ts), which keeps `auto`, `fit-content`, and percentages.
   * Control states and the "before" of a change use it.
   */
  computed: Schema.Record(Schema.String, Schema.String),
  /** Properties whose value differs between the elements that the all-instances scope matches. */
  mixed: Schema.Array(Schema.String),
  /** Properties whose value differs between the elements of the class scope. */
  classMixed: Schema.Array(Schema.String),
  /** The same values in each state that authored rules style on the element itself. */
  states: Schema.Array(Schema.Struct({
    interaction: ForcedStateSchema, before: Schema.Record(Schema.String, Schema.String), computed: Schema.Record(Schema.String, Schema.String),
    mixed: Schema.Array(Schema.String), classMixed: Schema.Array(Schema.String),
  })),
  /** True when the element has its own text, not only text in child elements. */
  textual: Schema.Boolean,
  /** The element has child elements that a layout can arrange. */
  hasChildren: Schema.Boolean,
  /** The element's own text without drafts, when it has exactly one text node. The Text field edits it. */
  ownText: Schema.NullOr(Schema.String),
  /** The parent's layout with drafts. Null for an absolute or fixed element. The frame measures it again after a draft. */
  parent: Schema.NullOr(ParentLayout),
  /** The size with drafts. A Hug or Fill draft's number field shows it. The frame measures it again after a draft. */
  live: LiveSize,
  /** The named colors that apply to the element (controls/theme-colors.ts). */
  colors: Schema.Array(NamedColor),
  crumbs: Schema.Array(Schema.Struct({ selector: Schema.String, label: Schema.String })),
  /** The steps of the component state that shows the element, found through accessible roles, or null. */
  context: Schema.NullOr(StateSteps),
});
/** A style draft in the form that Save writes (queue/edit-source.ts): the variant, its recorded rule, and the value. */
export const SaveDraft = Schema.Struct({
  id: Schema.String, variant: Schema.String, path: Schema.String, selector: Schema.String, rule: Schema.String,
  media: Schema.String, interaction: Interaction, property: Schema.String, value: Schema.String,
});
export type SaveDraft = typeof SaveDraft.Type;
const Request = Schema.Struct({
  selector: Schema.String, token: Schema.Int, scroll: Schema.Boolean,
  /** The other elements of a multi-selection. The request finishes only when every element is on the page. */
  more: Schema.Array(Schema.String),
  /** The component state to open before the element is selected. */
  action: Schema.NullOr(StateAction),
});
/** A note's element on a closed Map tile (private plans: product/note-pins.md). */
const Pin = Schema.Struct({
  key: Schema.String,
  /** The recorded instance: `selectorFor(element, 'one')`. */
  selector: Schema.String,
  /** The recorded component state. The frame checks it, but never opens it. */
  steps: Schema.NullOr(StateSteps),
});
/**
 * Where a pin's element is: its top right corner in the frame's viewport pixels, or why it does not show. `state`:
 * the recorded state is not open, or the element is not visible. `missing`: the page has no such element.
 */
export const PinPlace = Schema.Union([
  Schema.Struct({ key: Schema.String, x: Schema.Finite, y: Schema.Finite }),
  Schema.Struct({ key: Schema.String, hidden: Schema.Literals(['state', 'missing']) }),
]);
export type PinPlace = typeof PinPlace.Type;

export const FrameConfig = Schema.Struct({
  path: Schema.NullOr(Schema.String),
  css: Schema.String,
  /** Text drafts. Each applies on its path only. */
  texts: Schema.Array(Schema.Struct({ selector: Schema.String, path: Schema.String, text: Schema.String })),
  picking: Schema.Boolean,
  /**
   * The element that matches the selection in another variant: the element at `selector` with the selection's own
   * `text`, else the one element with that text, else the element at `selector`. While it is set, a click anywhere
   * in the preview adds that element to the selection, or removes it when `linked` is true. A new `add` token adds
   * it without a click (All variants).
   */
  link: Schema.NullOr(Schema.Struct({
    selector: Schema.String, text: Schema.NullOr(Schema.String), linked: Schema.Boolean, add: Schema.NullOr(Schema.Int), token: Schema.Int,
  })),
  selected: Schema.NullOr(Schema.String),
  /** The selected element itself. When the drafts change, the frame measures it again and sends `Measured`. */
  element: Schema.NullOr(Schema.String),
  /** The other elements of a multi-selection in this frame. A source change reads their values again, as for `element`. */
  added: Schema.Array(Schema.String),
  selectedAdditional: Schema.Boolean,
  /** The page of the selected element. It differs from `path` when the variant redirects, for example to its contents. */
  selectedPath: Schema.NullOr(Schema.String),
  /** The elements to show in a forced state. In Focus, the selection outline gives way to the focus ring. */
  forced: Schema.NullOr(Schema.Struct({ selector: Schema.String, interaction: ForcedStateSchema })),
  request: Schema.NullOr(Request),
  /** This variant's style drafts. The frame checks that each shows in the form that Save writes (`SaveChecked`). */
  saves: Schema.Array(SaveDraft),
  /** The note elements to place. A frame without pins measures nothing. */
  pins: Schema.Array(Pin),
});
/** A page to look at: no drafts, selection, or navigation. */
export const viewConfig: typeof FrameConfig.Type = {
  path: null, css: '', texts: [], picking: false, link: null, selected: null, element: null, added: [], selectedAdditional: false, selectedPath: null, forced: null, request: null, saves: [], pins: [],
};
export const FrameEvent = UiSchema.TaggedEnum({
  Navigated: { path: Schema.String },
  MissingChanged: { missing: Schema.Boolean },
  /** `more`: the other elements of a request. `add`: a Shift-click, which adds the element to the selection or removes it. */
  Selected: { selection: Selection, more: Schema.Array(Selection), add: Schema.Boolean, requestToken: Schema.NullOr(Schema.Int) },
  SelectionMissing: { requestToken: Schema.Int },
  ActionMissing: { requestToken: Schema.Int, label: Schema.String },
  /** A click in a preview that links to the selection. `selection` is the matching element, or null when there is none. */
  LinkClicked: { selection: Schema.NullOr(Selection) },
  /** The matching element for an `add` token of the link, or null when there is none. */
  Linked: { selection: Schema.NullOr(Selection), token: Schema.Int },
  /** Whether the preview has an element that matches the selection. Sent when it changes while a link is set. */
  LinkAvailable: { available: Schema.Boolean, token: Schema.Int },
  /** Board keys pressed inside the preview: Cmd/Ctrl+Shift+C toggles picking. Escape ends picking or the selection. */
  PickingKey: { cancel: Schema.Boolean },
  /** The source styles changed (a hot update, for example after Save): the selected element's values, read again. */
  Restyled: { selection: Selection },
  /** The drafts changed: the size and the parent layout of the element at `selector` (FrameConfig `element`), measured again. */
  Measured: { selector: Schema.String, live: LiveSize, parent: Schema.NullOr(ParentLayout) },
  /** The drafts that the frame checked on its page (FrameConfig `saves`), and those that would not show after Save. */
  SaveChecked: { checked: Schema.Array(Schema.String), failing: Schema.Array(Schema.String) },
  /** The places of the config's pins. Sent after a change, and once after the frame connects. */
  PinsPlaced: { pins: Schema.Array(PinPlace) },
});

function upsertStyle(doc: Document, id: string, css: string) {
  let style = doc.getElementById(id) as HTMLStyleElement | null;
  if (!css) {
    style?.remove();
    return;
  }
  if (!style) {
    style = doc.createElement('style');
    style.id = id;
    doc.head.append(style);
  }
  if (style.textContent !== css) style.textContent = css;
}

/** The probe goes where the variant's edits.css loads: after it, or after the variant's last own stylesheet. */
function placeProbe(doc: Document, probe: HTMLStyleElement, variant: string) {
  const own = [...doc.head.querySelectorAll('style[data-vite-dev-id]')]
    .filter(style => (style.getAttribute('data-vite-dev-id') ?? '').includes(`/variants/${variant}/`));
  const after = own.find(style => style.getAttribute('data-vite-dev-id')!.endsWith('/edits.css')) ?? own.at(-1);
  if (after) after.after(probe);
  else doc.head.append(probe);
}

/**
 * The drafts on this page that would not show after Save. A draft uses `!important`, so it shows even where a stronger
 * source rule wins. Save writes the recorded rule after the variant's prefix, without `!important`, in edits.css
 * (queue/edit-source.ts). The check turns the drafts off, puts that form where edits.css loads, and compares each
 * element's value with the draft's. Drafts in another state or on another page stay unchecked.
 */
function checkSaves(doc: Document, saves: readonly SaveDraft[]) {
  const win = doc.defaultView!;
  const page = pathOf(win);
  const targets = saves.filter(save => save.interaction === 'base' && save.path === page).flatMap(save => {
    try {
      const nodes = [...doc.querySelectorAll(save.selector)];
      return nodes.length ? [{ save, nodes }] : [];
    } catch {
      return [];
    }
  });
  if (!targets.length) return { checked: [], failing: [] };
  return still(doc.documentElement, () => {
    const read = () => targets.map(({ save, nodes }) => nodes.map(node => win.getComputedStyle(node).getPropertyValue(save.property)));
    const shown = read();
    const sheet = (doc.getElementById('review-draft') as HTMLStyleElement | null)?.sheet;
    const wasDisabled = sheet?.disabled ?? false;
    const probes = [...new Set(targets.map(({ save }) => save.variant))].map(variant => {
      const probe = doc.createElement('style');
      probe.id = 'review-save-probe';
      probe.textContent = targets.filter(({ save }) => save.variant === variant).map(({ save }) => {
        const prefix = `:is(.${CSS.escape(variant)}, [data-variant="${CSS.escape(variant)}"])`;
        const rule = `${prefix} ${save.rule} { ${save.property}: ${save.value}; }`;
        return save.media ? `@media ${save.media} { ${rule} }` : rule;
      }).join('\n');
      placeProbe(doc, probe, variant);
      return probe;
    });
    try {
      if (sheet) sheet.disabled = true;
      const saved = read();
      return {
        checked: targets.map(({ save }) => save.id),
        failing: targets.filter((_, index) => saved[index].some((value, node) => value !== shown[index][node])).map(({ save }) => save.id),
      };
    } finally {
      probes.forEach(probe => probe.remove());
      if (sheet) sheet.disabled = wasDisabled;
    }
  });
}

/** The element that a click selects: an icon as a whole, not one of its shapes. */
const pickable = (node: Element) => node.closest('svg') ?? node;

function clearMarks(doc: Document, attribute: string) {
  doc.querySelectorAll(`[${attribute}]`).forEach(node => node.removeAttribute(attribute));
}

/** The computed values of the keyword properties, as CSS Typed OM serializes them: `auto`, `fit-content`, `50%`, `16px`. */
const keywordsOf = (element: Element) => {
  const map = element.computedStyleMap();
  return Object.fromEntries(keywordProperties.map(property => [property, map.get(property)?.toString() ?? '']));
};

/**
 * The measured values (`before`) and, for the keyword properties, the computed values (`computed`). A property is
 * mixed when the elements in scope differ in either value.
 */
function valuesOf(win: Window, element: Element, matches: readonly Element[], classMatches: readonly Element[]) {
  const resolved = win.getComputedStyle(element);
  const before = Object.fromEntries(editableProperties.map(property => [property, resolved.getPropertyValue(property)]));
  const computed = keywordsOf(element);
  const differing = (nodes: readonly Element[]) => {
    const others = nodes.filter(node => node !== element).map(node => ({ resolved: win.getComputedStyle(node), computed: keywordsOf(node) }));
    return editableProperties.filter(property => others.some(other =>
      other.resolved.getPropertyValue(property) !== before[property] || (property in computed && other.computed[property] !== computed[property])));
  };
  return { before, computed, mixed: differing(matches), classMixed: differing(classMatches) };
}

const ownSourceText = (element: Element) => {
  const node = ownTextNode(element);
  return node ? sourceText(node) : null;
};

/** The element that matches a selection in another variant (see FrameConfig `link`). */
function matching(doc: Document, link: { selector: string; text: string | null }) {
  let structural: Element | null = null;
  try {
    structural = doc.querySelector(link.selector);
  } catch {
    structural = null;
  }
  if (link.text === null || (structural && ownSourceText(structural) === link.text)) return structural;
  const same = [...doc.body.querySelectorAll('*')].filter(element => ownSourceText(element) === link.text);
  return same.length === 1 ? same[0] : structural;
}

const tenths = (value: number) => Math.round(Math.max(0, value) * 10) / 10;

/**
 * Measures where the element can go in its parent. It sets the alignment styles inline for a moment, reads the
 * element's box, and restores the inline styles. Transitions must be off.
 */
function placement(win: Window, element: HTMLElement, parent: Omit<Parent, 'room' | 'hug'>) {
  // The probe puts back the exact style attribute, also when a read fails.
  const probe = (styles: Record<string, string>) => {
    const saved = element.getAttribute('style');
    try {
      Object.entries(styles).forEach(([property, value]) => element.style.setProperty(property, value, 'important'));
      return element.getBoundingClientRect();
    } finally {
      // Chrome writes a changed inline style to the attribute late. A read writes it now, so the removal stays.
      element.getAttribute('style');
      if (saved === null) element.removeAttribute('style');
      else element.setAttribute('style', saved);
    }
  };
  if (flowOf(parent.display, parent.direction) !== 'block') {
    const axes = selfAxes(parent);
    const span = (axis: 'x' | 'y') => {
      const property = axes[axis];
      if (!property) return null;
      const [start, end] = property === 'justify-self' ? ['start', 'end'] : ['flex-start', 'flex-end'];
      const first = probe({ [property]: start });
      const last = probe({ [property]: end });
      return tenths(Math.abs(axis === 'x' ? last.left - first.left : last.top - first.top));
    };
    return { room: { x: span('x'), y: span('y') }, hug: false };
  }
  const box = element.parentElement!;
  const boxStyle = win.getComputedStyle(box);
  const content = box.clientWidth - Number.parseFloat(boxStyle.paddingLeft) - Number.parseFloat(boxStyle.paddingRight);
  const display = win.getComputedStyle(element).display;
  const centered: Record<string, string> = {
    ...(display.startsWith('inline-') ? { display: display.slice('inline-'.length) } : {}),
    'margin-left': 'auto', 'margin-right': 'auto',
  };
  // An inline box becomes as wide as its parent when it becomes a block. So does a block with an automatic width.
  const hug = display.startsWith('inline-') || probe(centered).width >= content - 0.5;
  const width = probe(hug ? { ...centered, width: 'fit-content' } : centered).width;
  return { room: { x: tenths(content - width), y: null }, hug };
}

/**
 * Runs `read` with transitions off, so each value is final at once. Then it applies the restored styles while
 * transitions are still off, so the preview does not animate back.
 */
function still<T>(element: Element, read: () => T): T {
  const doc = element.ownerDocument;
  upsertStyle(doc, 'review-still', '*, *::before, *::after { transition: none !important; }');
  try {
    return read();
  } finally {
    doc.defaultView!.getComputedStyle(element).getPropertyValue('color');
    upsertStyle(doc, 'review-still', '');
  }
}

/** The element's size and its parent's layout as the preview shows them, with drafts. Transitions must be off. */
function measure(win: Window, element: Element) {
  const style = win.getComputedStyle(element);
  const live = { width: style.width, height: style.height };
  // An absolute or fixed element is not placed by its parent's layout.
  const placed = !/^(absolute|fixed)$/.test(style.position);
  const parentStyle = element.parentElement && placed ? win.getComputedStyle(element.parentElement) : null;
  const layout = parentStyle && {
    display: parentStyle.display, direction: parentStyle.flexDirection, alignItems: parentStyle.alignItems, justifyItems: parentStyle.justifyItems,
  };
  return { live, parent: layout ? { ...layout, ...placement(win, element as HTMLElement, layout) } : null };
}

function selectionOf(element: Element): typeof Selection.Type {
  const doc = element.ownerDocument;
  const win = doc.defaultView!;
  const identity = identify(element);
  const matches = identity.reviewKey || identity.similar ? [...doc.querySelectorAll(selectorFor(identity, 'all'))] : [element];
  const classMatches = identity.classed ? [...doc.querySelectorAll(identity.classed)] : [element];
  const forced = [...new Set([...matches, ...classMatches])];
  // Read the source values: drafts off, no forced state, no review outlines, and no transitions. Then measure the
  // element as the preview shows it, with its drafts. Each step puts the page back, also when a read fails.
  const readSource = () => {
    const sheet = (doc.getElementById('review-draft') as HTMLStyleElement | null)?.sheet;
    const wasDisabled = sheet?.disabled ?? false;
    const marks = [...Object.values(forceAttribute), 'data-review-selected', 'data-review-hover'];
    const marked = marks.map(mark => ({ mark, nodes: [...doc.querySelectorAll(`[${mark}]`)].map(node => ({ node, value: node.getAttribute(mark) ?? '' })) }));
    try {
      if (sheet) sheet.disabled = true;
      marked.forEach(({ mark, nodes }) => nodes.forEach(({ node }) => node.removeAttribute(mark)));
      const base = valuesOf(win, element, matches, classMatches);
      const states = availableStates(element).map(interaction => {
        try {
          setState(forced, interaction);
          return { interaction, ...valuesOf(win, element, matches, classMatches) };
        } finally {
          setState(forced, null);
        }
      });
      return { base, states };
    } finally {
      marked.forEach(({ mark, nodes }) => nodes.forEach(({ node, value }) => node.setAttribute(mark, value)));
      if (sheet) sheet.disabled = wasDisabled;
    }
  };
  const { base, states, live, parent } = still(element, () => ({ ...readSource(), ...measure(win, element) }));

  const frame = win.workspaceBridge;
  const owner = frame?.ownerAt(frame.root, element);
  const ownNode = ownTextNode(element);
  return {
    identity,
    rules: { one: ruleFor(element, [element]), all: ruleFor(element, matches), class: ruleFor(element, classMatches) },
    matchingCount: matches.length,
    classCount: classMatches.length,
    routeId: doc.querySelector('main[data-route-id]')?.getAttribute('data-route-id') ?? null,
    path: pathOf(win),
    url: win.location.href,
    scenario: new URLSearchParams(win.location.search).get('scenario'),
    viewport: { width: win.innerWidth, height: win.innerHeight },
    theme: doc.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
    sourceCommit: readReviewCommit(doc),
    text: (element.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80),
    source: owner ? { component: owner.component, instancePath: owner.path, file: null, line: null } : null,
    state: owner && frame ? frame.stateOf(owner.instance) as typeof State.Type | null : null,
    before: base.before,
    computed: base.computed,
    live,
    mixed: base.mixed,
    classMixed: base.classMixed,
    states,
    textual: [...element.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()),
    hasChildren: element.childElementCount > 0,
    ownText: ownNode ? sourceText(ownNode) : null,
    parent,
    colors: namedColors(element),
    crumbs: ancestry(element).map(node => ({ selector: selectorFor(identify(node), 'one'), label: describe(node) })),
    context: stateOf(element),
  };
}

function connect(frame: HTMLIFrameElement, initial: typeof FrameConfig.Type, emit: (event: typeof FrameEvent.Type) => void) {
  let config = initial;
  let apply = () => {};
  let detach = () => {};
  let finishedRequest: number | undefined;
  let handledAdd: number | null = null;

  function attach() {
    const win = frame.contentWindow;
    const doc = frame.contentDocument;
    if (!win || !doc?.body || doc.URL === 'about:blank') return;
    detach();
    const listeners = new AbortController();
    const { signal } = listeners;
    let lastInput = -Infinity;
    let sentPath: string | null = null;
    let missing: boolean | undefined;
    let observedRequest: number | undefined;
    let startedStep: string | undefined;
    let deadline = 0;
    let timer: number | undefined;
    upsertStyle(doc, 'review-board', frameStyle);

    function follow() {
      const path = pathOf(win!);
      if (performance.now() - lastInput < 1500 && path !== config.path && path !== sentPath) {
        emit(FrameEvent.Navigated({ path }));
      }
    }

    const restore = (['pushState', 'replaceState'] as const).map(method => {
      const original = win.history[method];
      win.history[method] = (...args: Parameters<History['pushState']>) => {
        original.apply(win.history, args);
        follow();
      };
      return () => { win.history[method] = original; };
    });

    const check = () => {
      const absent = Boolean(doc.querySelector('[data-review-id="not-found"]'));
      if (absent !== missing) {
        missing = absent;
        emit(FrameEvent.MissingChanged({ missing: absent }));
      }
    };

    const requestSelection = () => {
      window.clearTimeout(timer);
      const request = config.request;
      if (!request || request.token === finishedRequest) return;
      if (observedRequest !== request.token) {
        observedRequest = request.token;
        deadline = performance.now() + 5000;
      }
      const onPath = pathOf(win) === config.path;
      // Open the recorded component state first, one step at a time: a step's control can show only after the step
      // before it. A hidden panel can hold a matching element. Each step is pressed once per request, because a second
      // press can close what the first opened.
      const action = request.action;
      const pending = action && onPath ? pendingStep(doc, action.steps) : -1;
      const step = `${request.token}:${pending}`;
      if (action && pending >= 0 && startedStep !== step && startStep(doc, action.steps[pending]!)) startedStep = step;
      const ready = !action || (onPath && pending < 0);
      const node = onPath && ready ? doc.querySelector(request.selector) : null;
      const more = request.more.map(selector => doc.querySelector(selector));
      if (node && more.every(entry => entry !== null)) {
        finishedRequest = request.token;
        if (request.scroll) node.scrollIntoView({ block: 'center' });
        emit(FrameEvent.Selected({
          selection: selectionOf(node), more: more.map(entry => selectionOf(entry!)), add: false, requestToken: request.token,
        }));
      } else if (performance.now() < deadline) {
        timer = window.setTimeout(requestSelection, 100);
      } else {
        finishedRequest = request.token;
        emit(action && !ready
          ? FrameEvent.ActionMissing({ requestToken: request.token, label: action.label })
          : FrameEvent.SelectionMissing({ requestToken: request.token }));
      }
    };

    const showDrafts = () => showTexts(doc, config.texts.filter(draft => draft.path === pathOf(win)));

    let available: boolean | undefined;
    let previousLink: string | undefined;
    const checkLink = () => {
      const link = config.link;
      if (!link) {
        available = undefined;
        previousLink = undefined;
        return;
      }
      const linkIdentity = JSON.stringify([link.selector, link.text, link.token]);
      if (previousLink !== linkIdentity) {
        previousLink = linkIdentity;
        available = undefined;
      }
      const node = linkTarget();
      if (link.add !== null && link.add !== handledAdd && !link.linked) {
        handledAdd = link.add;
        emit(FrameEvent.Linked({ selection: node ? selectionOf(node) : null, token: link.add }));
      }
      if (Boolean(node) !== available) {
        available = Boolean(node);
        emit(FrameEvent.LinkAvailable({ available, token: link.token }));
      }
      if (layer.isConnected && !config.picking) showLayer(link.linked ? 'remove' : available ? 'add' : 'none');
    };

    // A render can replace the selected nodes while the selector stays the same.
    const showSelection = () => {
      const targets = new Set(config.selected && pathOf(win) === config.selectedPath
        ? doc.querySelectorAll(config.selected) : []);
      const mark = 'data-review-selected';
      for (const node of doc.querySelectorAll(`[${mark}]`)) {
        if (!targets.has(node)) node.removeAttribute(mark);
      }
      const value = config.selectedAdditional ? 'additional' : '';
      for (const node of targets) {
        if (node.getAttribute(mark) !== value) node.setAttribute(mark, value);
      }
    };
    // A new draft can change the selected element's size and its free space in the parent. A new selection already
    // carries both, so only a draft change on the same element measures again.
    let measuredElement: string | null = null;
    let measuredDrafts = '';
    const remeasure = () => {
      const drafts = JSON.stringify([config.css, config.texts, config.forced]);
      const { element } = config;
      if (element !== measuredElement) {
        measuredElement = element;
        measuredDrafts = drafts;
        return;
      }
      if (drafts === measuredDrafts || !element || pathOf(win) !== config.selectedPath) return;
      measuredDrafts = drafts;
      const node = doc.querySelector(element);
      if (node) emit(FrameEvent.Measured({ selector: element, ...still(node, () => measure(win, node)) }));
    };
    // Check the drafts in their saved form after the drafts or the page change. Send only a new result.
    let saveTimer: number | undefined;
    let sentSaves = '';
    const scheduleSaveCheck = () => {
      window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => {
        const result = checkSaves(doc, config.saves);
        const key = JSON.stringify(result);
        if (key === sentSaves) return;
        sentSaves = key;
        emit(FrameEvent.SaveChecked(result));
      }, 150);
    };
    // One measurement per burst of changes, in frames with pins only. A frame with 23 neighbors must stay cheap.
    let pinTimer: number | undefined;
    let sentPins: string | undefined;
    const placePins = () => {
      pinTimer = undefined;
      const places = config.pins.map((pin): PinPlace => {
        if (pin.steps && pendingStep(doc, pin.steps) >= 0) return { key: pin.key, hidden: 'state' };
        const node = doc.querySelector(pin.selector);
        if (!node) return { key: pin.key, hidden: 'missing' };
        const box = node.getBoundingClientRect();
        if (!box.width && !box.height || !node.checkVisibility()) return { key: pin.key, hidden: 'state' };
        return { key: pin.key, x: Math.round(box.right), y: Math.round(box.top) };
      });
      const key = JSON.stringify(places);
      if (key === sentPins) return;
      sentPins = key;
      emit(FrameEvent.PinsPlaced({ pins: places }));
    };
    const schedulePins = () => {
      if (!config.pins.length && (sentPins === undefined || sentPins === '[]')) return;
      if (pinTimer === undefined) pinTimer = window.setTimeout(placePins, 50);
    };
    let previousForced: string | undefined;
    apply = () => {
      ensureStateTwins(doc);
      upsertStyle(doc, 'review-draft', config.css);
      showDrafts();
      showLayer(config.path === null ? null : config.picking ? 'pick' : config.link ? (config.link.linked ? 'remove' : 'add') : null);
      if (!config.picking && !config.link) clearMarks(doc, 'data-review-hover');
      showSelection();
      const forced = config.forced && pathOf(win) === config.selectedPath ? config.forced : null;
      if (previousForced !== JSON.stringify(forced)) {
        previousForced = JSON.stringify(forced);
        setState(doc.querySelectorAll(Object.values(forceAttribute).map(attribute => `[${attribute}]`).join(', ')), null);
        if (forced) setState(doc.querySelectorAll(forced.selector), forced.interaction);
      }
      remeasure();
      scheduleSaveCheck();
      if (config.path !== sentPath) {
        // A frame that becomes active reports its state again: the board drops the events of an inactive frame.
        if (sentPath === null) {
          missing = undefined;
          check();
        }
        sentPath = config.path;
        if (config.path !== null && pathOf(win) !== config.path) {
          lastInput = -Infinity;
          win.location.hash = config.path;
        }
      }
      requestSelection();
      checkLink();
      schedulePins();
    };

    doc.addEventListener('keydown', event => {
      if (event.key === 'Escape' && (config.picking || config.link)) {
        event.preventDefault();
        emit(FrameEvent.PickingKey({ cancel: true }));
      } else if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 'c') {
        event.preventDefault();
        emit(FrameEvent.PickingKey({ cancel: false }));
      }
    }, { capture: true, signal });
    for (const type of ['pointerdown', 'keydown']) {
      doc.addEventListener(type, () => { lastInput = performance.now(); }, { capture: true, signal });
    }
    // A pinch, or Cmd or Ctrl with the wheel, belongs to the map around the page. The map cancels the event that it uses.
    doc.addEventListener('wheel', event => {
      if (!event.ctrlKey && !event.metaKey) return;
      const box = frame.getBoundingClientRect();
      const scale = box.width / frame.offsetWidth;
      const { deltaX, deltaY, deltaMode, ctrlKey, metaKey } = event;
      const unused = frame.dispatchEvent(new WheelEvent('wheel', {
        deltaX, deltaY, deltaMode, ctrlKey, metaKey, bubbles: true, cancelable: true,
        clientX: box.left + event.clientX * scale, clientY: box.top + event.clientY * scale,
      }));
      if (!unused) event.preventDefault();
    }, { capture: true, passive: false, signal });
    win.addEventListener('popstate', follow, { signal });
    win.addEventListener('hashchange', follow, { signal });
    // While picking, a transparent layer takes the pointer. The page never sees hover, active or focus,
    // so the inspector reads the element's normal state. elementFromPoint finds the element under the layer.
    // The layer is a manual popover, so it also covers a Kit Dialog, which shows in the top layer. Kit treats a press
    // in another popover as a press in another layer, so picking in an open dialog does not close the dialog.
    const layer = doc.createElement('div');
    layer.id = 'review-pick';
    layer.popover = 'manual';
    /** Shows the layer in the top layer, above every popover that opened before it. */
    const raise = () => {
      const open = layer.matches(':popover-open');
      if (open && ![...doc.querySelectorAll(':popover-open')].some(node => node !== layer && !layer.contains(node))) return;
      if (open) layer.hidePopover();
      layer.showPopover();
    };
    const under = (event: MouseEvent) => {
      layer.style.pointerEvents = 'none';
      const node = doc.elementFromPoint(event.clientX, event.clientY);
      layer.style.pointerEvents = '';
      return !node || node === doc.documentElement || node === doc.body ? null : pickable(node);
    };
    const linkTarget = () => config.link ? matching(doc, config.link) : null;
    layer.addEventListener('pointermove', event => {
      const node = config.picking ? under(event) : linkTarget();
      if (node?.hasAttribute('data-review-hover')) return;
      clearMarks(doc, 'data-review-hover');
      node?.setAttribute('data-review-hover', '');
    }, { signal });
    layer.addEventListener('pointerleave', () => clearMarks(doc, 'data-review-hover'), { signal });
    // The page never sees a press on the layer, so an open Select or menu does not close as after a press outside it.
    // The window's capture listeners run before the page's document listeners. The layer's own click still runs.
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup'] as const) {
      win.addEventListener(type, event => {
        if (event.target !== layer) return;
        event.stopPropagation();
        if (type === 'mousedown') event.preventDefault();
      }, { capture: true, signal });
    }
    layer.addEventListener('click', event => {
      if (!config.picking) {
        const node = linkTarget();
        emit(FrameEvent.LinkClicked({ selection: node ? selectionOf(node) : null }));
        return;
      }
      const node = under(event);
      if (node) emit(FrameEvent.Selected({ selection: selectionOf(node), more: [], add: event.shiftKey, requestToken: null }));
    }, { signal });
    // Compare ends picking after a selection. Shift-click in the preview of the selected element still adds an element.
    doc.addEventListener('click', event => {
      // The node is from the preview's window, so `instanceof Element` of the board's window does not apply.
      const node = event.target as Node | null;
      if (config.picking || !event.shiftKey || !config.selected || config.selectedAdditional || node?.nodeType !== Node.ELEMENT_NODE) return;
      event.preventDefault();
      event.stopPropagation();
      emit(FrameEvent.Selected({ selection: selectionOf(pickable(node as Element)), more: [], add: true, requestToken: null }));
    }, { capture: true, signal });
    const layerTitles = {
      pick: '', add: 'Click to add this variant to the selection', remove: 'Click to remove this variant from the selection',
      none: 'This variant has no matching element',
    };
    const showLayer = (mode: keyof typeof layerTitles | null) => {
      if (!mode) return layer.remove();
      layer.dataset.mode = mode;
      layer.title = layerTitles[mode];
      if (!layer.isConnected) doc.documentElement.append(layer);
      raise();
    };

    const observer = new MutationObserver(() => {
      check();
      showSelection();
      showDrafts();
      checkLink();
      scheduleSaveCheck();
      schedulePins();
    });
    observer.observe(doc.body, { childList: true, subtree: true, characterData: true });
    // A pin also moves after a change of class, style, or an open state, after an image or a font loads, and after a scroll.
    const pinObserver = new MutationObserver(schedulePins);
    pinObserver.observe(doc.body, { attributes: true, subtree: true, attributeFilter: ['class', 'style', 'hidden', 'open', 'aria-selected', 'aria-expanded'] });
    // An image load can move the elements below it. A load event does not bubble, so listen in the capture phase.
    doc.addEventListener('load', schedulePins, { capture: true, signal });
    win.addEventListener('scroll', schedulePins, { signal, passive: true });
    void doc.fonts.ready.then(schedulePins);
    // A Vite hot update replaces a style sheet and drops its twin rules. It can also change the selected element's
    // source values, so the inspector reads them again. The board's own style elements (id `review-…`) do not count.
    let restyleTimer: number | undefined;
    const boardStyle = (node: Node) => ((node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement)?.id ?? '').startsWith('review-');
    const fromSource = (record: MutationRecord) => record.target === doc.head
      ? [...record.addedNodes, ...record.removedNodes].some(node => !boardStyle(node))
      : !boardStyle(record.target);
    // The same hot update can render the page again, so the element can be missing for a moment: try for 2 s.
    const restyle = (tries: number) => {
      if (!config.element || pathOf(win) !== config.selectedPath) return;
      const nodes = [config.element, ...config.added].map(selector => doc.querySelector(selector));
      if (nodes.every(node => node)) nodes.forEach(node => emit(FrameEvent.Restyled({ selection: selectionOf(node!) })));
      else if (tries > 0) restyleTimer = window.setTimeout(() => restyle(tries - 1), 100);
    };
    const styles = new MutationObserver(records => {
      ensureStateTwins(doc);
      schedulePins();
      if (!records.some(fromSource)) return;
      window.clearTimeout(restyleTimer);
      restyleTimer = window.setTimeout(() => restyle(20), 50);
    });
    styles.observe(doc.head, { childList: true, subtree: true, characterData: true });
    detach = () => {
      listeners.abort();
      layer.remove();
      observer.disconnect();
      pinObserver.disconnect();
      styles.disconnect();
      window.clearTimeout(pinTimer);
      window.clearTimeout(timer);
      window.clearTimeout(restyleTimer);
      window.clearTimeout(saveTimer);
      restore.forEach(reset => reset());
    };
    apply();
    check();
  }

  frame.addEventListener('load', attach);
  if (frame.contentDocument?.readyState === 'complete') attach();
  return {
    update(next: typeof FrameConfig.Type) {
      config = next;
      apply();
    },
    close() {
      frame.removeEventListener('load', attach);
      detach();
    },
  };
}

const observe = Mount.makeStream('ReviewPreviewFrame', { args: FrameConfig },
  (frame: HTMLIFrameElement, initial, changes) => Stream.callback<typeof FrameEvent.Type>(queue =>
    Effect.gen(function* () {
      const connection = yield* Effect.acquireRelease(
        Effect.sync(() => connect(frame, initial, event => Queue.offerUnsafe(queue, event))),
        connection => Effect.sync(() => connection.close()),
      );
      yield* Stream.runForEach(changes, next => Effect.sync(() => connection.update(next)));
    }),
  ),
);

export const PreviewFrame = Html.component({
  name: 'PreviewFrame',
  props: Schema.Struct({
    title: Schema.String,
    src: Schema.String,
    width: Schema.Int,
    height: Schema.Int,
    scale: Schema.Finite,
    inert: Schema.Boolean,
    config: FrameConfig,
  }),
  model: Schema.String,
  message: FrameEvent,
  events: FrameEvent,
}).make({
  init: ({ props }) => props.src,
  update: ($, event) => $.emit(event),
  view: (h, src) => {
    const { title, width, height, scale, inert, config } = h.props;
    return h.iframe.attrs({ title, src, inert: inert ? '' : undefined })
      .style({ width: `${width}px`, height: `${height}px`, transform: `scale(${scale})` })
      .onMount(observe(config));
  },
});
