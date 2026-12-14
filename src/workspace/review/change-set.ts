// A change set collects review changes for one variant. A coding agent applies the exported set to source.
// The handoff record shape was adapted from the Directory Studio trial (BuilderIO agent-native visual-edit handoff, MIT).
import { Effect, Schema } from 'effect';
import { StateAction } from '../manifest.ts';
import { AppRef } from '../apps.ts';

const NullableString = Schema.NullOr(Schema.String);

export const Identity = Schema.Struct({
  reviewId: NullableString,
  reviewKey: NullableString,
  anchor: Schema.String,
  path: Schema.String,
  /** The path of every similar element (selection.ts). A record from before it has none. */
  similar: NullableString.pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  /** The selector of every element of its class on the page (selection.ts). A record from before it has none. */
  classed: NullableString.pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  label: Schema.String,
});

/**
 * The interaction state that a change styles. `base`: no interaction. `hover`: the pointer is over the element.
 * `focus`: keyboard focus. `pressed`: the pointer presses the element, so it is also hovered.
 */
export const Interaction = Schema.Literals(['base', 'hover', 'focus', 'pressed']);
export type Interaction = typeof Interaction.Type;
export const ForcedStateSchema = Schema.Literals(['hover', 'focus', 'pressed']);
export type ForcedState = typeof ForcedStateSchema.Type;

/** The attribute that stands for each pseudo-class in the board's twin rules (see hover-twins.ts). */
export const forceAttribute = {
  hover: 'data-review-force-hover',
  focus: 'data-review-force-focus',
  active: 'data-review-force-active',
} as const;
/** The attributes that the board sets on an element to show each state. */
export const stateAttributes: Record<ForcedState, readonly string[]> = {
  hover: [forceAttribute.hover],
  focus: [forceAttribute.focus],
  pressed: [forceAttribute.hover, forceAttribute.active],
};
/** The pseudo-class that a change in each state styles in source CSS. */
const statePseudo: Record<ForcedState, string> = { hover: ':hover', focus: ':focus-visible', pressed: ':active' };
const stateTarget: Record<ForcedState, string> = { hover: forceAttribute.hover, focus: forceAttribute.focus, pressed: forceAttribute.active };

export const Scope = Schema.Struct({
  instances: Schema.Literals(['one', 'all', 'class']),
  media: Schema.String,
  /** Changes recorded before interaction states existed have no value. They style the base state. */
  interaction: Interaction.pipe(Schema.withDecodingDefaultKey(Effect.succeed('base' as const))),
});
export type Scope = typeof Scope.Type;

export const Source = Schema.Struct({
  component: NullableString,
  file: Schema.NullOr(Schema.String),
  line: Schema.NullOr(Schema.Int),
  instancePath: Schema.optionalKey(Schema.String),
});

export const Viewport = Schema.Struct({ width: Schema.Int, height: Schema.Int });

/**
 * The owning instance's recorded state at selection: its encoded Model and props, and its Wire log entries.
 * `Story.fromLog(Component, entries, { path })` replays the entries to that state. `entries` is null in a submitted
 * copy whose log was too large for the queue (queue/board-command.ts `snapshot`); the Model and props still show it.
 */
export const State = Schema.Struct({
  session: Schema.String,
  seq: Schema.Int,
  instance: Schema.Int,
  path: Schema.String,
  component: Schema.String,
  model: Schema.Json,
  props: Schema.Json,
  entries: Schema.NullOr(Schema.Array(Schema.Json)),
});
export type State = typeof State.Type;

export const Theme = Schema.Literals(['light', 'dark']);

/**
 * A change to the element's own text in the change's variant. It applies at every width and in every interaction state.
 * The board's Changes section decides how the text changes in source (queue/text-source.ts).
 */
export const TextChange = Schema.Struct({ before: Schema.String, after: Schema.String });

/**
 * The board's own record of one change: a style edit, a text edit, or a note, kept in localStorage until it is saved or
 * sent. Its submitted copy is a `SubmittedChange` (queue/protocol.ts): it has a theme and a source commit, a local path,
 * and a state record within the queue's budget.
 */
export const LocalDraft = Schema.Struct({
  id: Schema.String,
  /** The app ID. A draft from before 2026-12-13 has the app's name; loading gives its ID (`AppRef`). */
  app: AppRef,
  variant: Schema.String,
  variantName: Schema.String,
  routeId: NullableString,
  path: Schema.String,
  url: Schema.String,
  scenario: NullableString,
  viewport: Viewport,
  theme: Schema.optionalKey(Theme),
  sourceCommit: Schema.optionalKey(Schema.String),
  element: Schema.Struct({
    ...Identity.fields,
    selector: Schema.String,
    /**
     * The class selector that Save writes to source CSS (selection.ts, ruleFor). Empty in a record from before
     * Save: its request still loads, and its style draft must be selected again before Save.
     */
    rule: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(''))),
    text: Schema.String,
    source: Schema.NullOr(Source),
    state: Schema.NullOr(State),
  }),
  scope: Scope,
  /** The declared component state that shows the element, or null when the element shows without one. */
  action: Schema.NullOr(StateAction).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  style: Schema.NullOr(Schema.Struct({ property: Schema.String, before: Schema.String, after: Schema.String })),
  text: Schema.NullOr(TextChange).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  note: NullableString,
  /**
   * The notes that one action wrote to several elements share a group ID: they are one instruction. The Changes
   * section shows them as one row, and an agent applies the note once, to all their elements together.
   */
  group: NullableString.pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  updatedAt: Schema.String,
});
export type LocalDraft = typeof LocalDraft.Type;

export const mediaOptions = [
  { label: 'All widths', value: '' },
  { label: 'Phone (≤ 480 px)', value: '(max-width: 480px)' },
  { label: 'Tablet (481–1024 px)', value: '(min-width: 481px) and (max-width: 1024px)' },
  { label: 'Desktop (≥ 1025 px)', value: '(min-width: 1025px)' },
];

export const mediaLabel = (media: string) => mediaOptions.find(option => option.value === media)?.label ?? media;

export const interactionOptions: readonly { label: string; value: Interaction }[] = [
  { label: 'Base', value: 'base' },
  { label: 'Hover', value: 'hover' },
  { label: 'Focus', value: 'focus' },
  { label: 'Pressed', value: 'pressed' },
];
export const interactionLabel = (interaction: Interaction) =>
  interactionOptions.find(option => option.value === interaction)?.label ?? interaction;

/** What a change edits: a CSS property, `#text`, or `#note`. */
export const changeKind = (change: Pick<LocalDraft, 'style' | 'text'>) => change.style?.property ?? (change.text ? '#text' : '#note');

/** The scope of a text change. Text applies at every width and in every interaction state. */
export const textScope = (scope: Scope): Scope => ({ ...scope, media: '', interaction: 'base' });

/**
 * A draft's identity: what a new value replaces. Each field is either identity or reproduction context.
 * - Style: app, variant, selector, width range, state, property. Save writes one rule for the variant, which applies on
 *   every route, scenario, and component state where the selector matches; so the route, scenario, and action of
 *   the change only tell where the reviewer saw it.
 * - Text: the same, plus the page (`path`). A text draft shows on its own page only (`textDrafts`).
 * - Note: each note is its own draft.
 */
export const changeKey = (change: Pick<LocalDraft, 'id' | 'app' | 'variant' | 'element' | 'scope' | 'style' | 'text' | 'path'>) =>
  [change.app, change.variant, change.element.selector, change.scope.media, change.scope.interaction, changeKind(change),
    ...(changeKind(change) === '#text' ? [change.path] : []),
    ...(changeKind(change) === '#note' ? [change.id] : [])].join('|');

/** The text drafts that a variant's preview shows. */
export function textDrafts(changes: readonly LocalDraft[], app: string, variant: string) {
  return changes
    .filter(change => change.text && change.app === app && change.variant === variant)
    .map(change => ({ selector: change.element.selector, path: change.path, text: change.text!.after }));
}

/** Text drafts with the same text and new value, across variants. The Changes section saves each group as one edit. */
export function textGroups(changes: readonly LocalDraft[], app: string) {
  const groups = new Map<string, LocalDraft[]>();
  for (const change of changes) {
    if (!change.text || change.app !== app) continue;
    const key = JSON.stringify([change.text.before, change.text.after]);
    groups.set(key, [...groups.get(key) ?? [], change]);
  }
  return [...groups.values()].map(entries => {
    const variants = [...new Set(entries.map(change => change.variant))].sort();
    return { before: entries[0].text!.before, after: entries[0].text!.after, variants, entries, plan: planKey(app, variants, entries[0].text!.before) };
  });
}

/** The key of a text plan: the queue's answer depends on the app, the variants, and the text, not on the new value. */
export const planKey = (app: string, variants: readonly string[], before: string) => JSON.stringify([app, [...variants].sort(), before]);

/** Replaces the change with the same element, scope (including the interaction state), and property, or appends a new change. */
export function upsertChange(changes: readonly LocalDraft[], change: LocalDraft) {
  const key = changeKey(change);
  const index = changes.findIndex(entry => changeKey(entry) === key);
  if (index === -1) return [...changes, change];
  return changes.map((entry, position) => position === index ? { ...change, id: entry.id } : entry);
}

export function changesCss(changes: readonly LocalDraft[]) {
  return changes
    .filter(change => change.style)
    .map(change => {
      const { selector } = change.element;
      const state = change.scope.interaction;
      const target = state === 'base' ? selector : `${selector}${statePseudo[state]}, ${selector}[${stateTarget[state]}]`;
      const rule = `${target} { ${change.style!.property}: ${change.style!.after} !important; }`;
      return change.scope.media ? `@media ${change.scope.media} { ${rule} }` : rule;
    })
    .join('\n');
}

const storageKey = 'review-board:changes';

export function loadChanges(): readonly LocalDraft[] {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    const changes = Schema.decodeUnknownSync(Schema.Array(LocalDraft))(value);
    return changes.map(change => ({
      ...change,
      element: {
        ...change.element,
        source: change.element.source ? { ...change.element.source, file: null, line: null } : null,
      },
    }));
  } catch {
    return [];
  }
}

export function saveChanges(changes: readonly LocalDraft[]) {
  localStorage.setItem(storageKey, JSON.stringify(changes));
}
