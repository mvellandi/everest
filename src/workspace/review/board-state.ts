import { Schema } from 'effect';
import { AppId, appIdOf } from '../apps';
import { experiences } from '../experiences.dev';
import { StateAction, sameSteps, type PreviewGroup, type StateSteps } from '../manifest';
import { LocalDraft, Scope, changeKind, textScope } from './change-set';
import { Selection } from './preview-frame';
import { sameElement, selectorFor } from './selection';
import { QueueView, Reference, TextOption } from './queue/protocol';
import { CameraSchema } from './map/gestures';
import { MapState } from './map/map-state';

export const Width = Schema.Literals([390, 768, 1280]);
const widths = Width.literals;
type FrameGroup = PreviewGroup & { id: string; entry: string };
export const apps = experiences
  .map(app => ({ id: app.id, name: app.name, groups: app.previews.filter((group): group is FrameGroup => Boolean(group.id && group.entry)) }))
  .filter(app => app.groups.length);

export const defaultScope: Scope = { instances: 'one', media: '', interaction: 'base' };
export const initialGroupIds = (app: typeof apps[number]) => app.groups.slice(0, 2).map(group => group.id);
/** The app for an app ID. A board URL from before 2026-12-13 names the app (`?app=Club Web`); that works too. */
/** The app with the ID, or the first app. */
export const appFor = (app: string | null) => apps.find(entry => entry.id === app) ?? apps[0];
/** With `variants`, the URL opens Compare. Without it, the Map. */
export function readBoard(url: URL) {
  const query = url.searchParams;
  const [x, y, zoom] = (query.get('camera') ?? '').split(',').map(Number);
  const camera = { x, y, zoom };
  // A board URL from before 2026-12-13 names the app: read it as the app's ID, as stored records are.
  const app = appFor(appIdOf(query.get('app') ?? ''));
  const ids = query.get('variants')?.split(',').filter(id => app.groups.some(group => group.id === id));
  const width = Number(query.get('width'));
  return {
    view: query.has('variants') ? 'compare' as const : 'map' as const,
    preview: query.get('preview'),
    camera: Schema.is(CameraSchema)(camera) && camera.zoom > 0 ? camera : null,
    app: app.id,
    variants: ids?.length ? ids : initialGroupIds(app),
    width: widths.find(value => value === width) ?? 390 as const,
    path: query.get('path') || '/',
    scenario: query.get('scenario') || '',
  };
}

export const Space = Schema.Literals(['padding', 'margin']);
export const ViewId = Schema.Literals(['map', 'compare']);
const boardFields = {
  view: ViewId,
  app: AppId,
  variants: Schema.Array(Schema.String),
  width: Width,
  path: Schema.String,
  scenario: Schema.String,
};
/** What the URL keeps. `preview` is the open page of the Map. */
export const locationFields = { ...boardFields, preview: Schema.NullOr(Schema.String), camera: Schema.NullOr(CameraSchema) };
const SelectionRequest = Schema.Struct({
  variant: Schema.String,
  selector: Schema.String,
  token: Schema.Int,
  scroll: Schema.Boolean,
  scope: Schema.NullOr(Scope),
  action: Schema.NullOr(StateAction),
  /** After the selection, every focused variant adds its matching element (All variants from the Map). */
  linkAll: Schema.Boolean,
  /** The other elements of a multi-selection in the same variant (`Board.added`), selected together with `selector`. */
  more: Schema.Array(Schema.String),
});
/** A selected element in one variant, with the declared state that shows it. */
const Target = Schema.Struct({ ...Selection.fields, variant: Schema.String, action: Schema.NullOr(StateAction) });
export const Board = Schema.Struct({
  ...boardFields,
  map: MapState,
  lead: Schema.NullOr(Schema.String),
  lastShared: Schema.String,
  missing: Schema.Array(Schema.String),
  picking: Schema.Boolean,
  /** `action` is the declared state that matches the selection's context, or null. */
  selected: Schema.NullOr(Target),
  /**
   * The elements that Shift-click added in the selected element's variant. While there are any, the selection stays in
   * that variant: `linked` is empty, and All variants is off.
   */
  added: Schema.Array(Target),
  /** Style drafts that a preview checked and that would not show after Save (FrameEvent `SaveChecked`). */
  unsaved: Schema.Array(Schema.String),
  /** The matching elements in other variants that the selection also includes. Each edit applies to them too. */
  linked: Schema.Array(Target),
  scope: Scope,
  /** True after All variants: each focused variant adds its matching element to the selection once per `linkToken`. */
  linkAll: Schema.Boolean,
  linkToken: Schema.Int,
  /** Focused variants with no element that matches the selection. */
  unlinkable: Schema.Array(Schema.String),
  /** The queue's ways to save each text group (change-set.ts `planKey`). `options` is null while the queue answers. */
  textPlans: Schema.Record(Schema.String, Schema.Struct({
    options: Schema.NullOr(Schema.Array(TextOption)), error: Schema.NullOr(Schema.String), choice: Schema.NullOr(Schema.String),
  })),
  changes: Schema.Array(LocalDraft),
  showChanges: Schema.Boolean,
  note: Schema.String,
  status: Schema.Union([Schema.String, Schema.Struct({ tone: Schema.Literals(['success', 'error', 'info']), text: Schema.String })]),
  storageFailed: Schema.Boolean,
  syncError: Schema.String,
  queue: Schema.NullOr(QueueView),
  queueBusy: Schema.Boolean,
  /** Save on the Edits row runs: the queue writes and checks the edits. */
  saving: Schema.Boolean,
  /** Rows that show their done state for a moment before they go: `edits` or an agent batch ID. */
  finished: Schema.Array(Schema.String),
  /** Agent batches whose accept runs: the queue writes and checks the commit. */
  accepting: Schema.Array(Schema.String),
  /** The agent row of the pin that opened the page. Changes marks it until the page closes. */
  pinned: Schema.NullOr(Schema.String),
  /**
   * The batch whose candidate the frames show next to the accepted base, in one variant, with drafts off.
   * `path` is where the board's server serves the candidate. It is null while the candidate preview starts.
   * `candidate` is null while an agent works: then the candidate pane shows the agent's worktree.
   */
  compare: Schema.NullOr(Schema.Struct({
    ref: Reference, candidate: Schema.NullOr(Schema.String), variant: Schema.String, path: Schema.NullOr(Schema.String), error: Schema.NullOr(Schema.String),
  })),
  /** The checkout commit that the previews show. It follows the queue's commit after a merge. */
  viewedCommit: Schema.NullOr(Schema.String),
  columnWidth: Schema.Finite,
  request: Schema.NullOr(SelectionRequest),
  requestToken: Schema.Int,
  /** The spaces whose four sides the inspector shows, each with its own field. */
  sides: Schema.Array(Space),
  /** The open tooltip of an icon-only control. */
  hint: Schema.NullOr(Schema.String),
});
export type Board = typeof Board.Type;
export type Selected = NonNullable<Board['selected']>;

/** The selected element, the elements added to it in its variant, and the linked elements in other variants. The inspector shows the first. */
export const targetsOf = (model: Board): Selected[] => model.selected ? [model.selected, ...model.added, ...model.linked] : [];

/** The selector that identifies one selected element exactly. */
const exact = (target: Pick<Selected, 'identity'>) => selectorFor(target.identity, 'one');

export function activeGroups(model: Board) {
  return appFor(model.app).groups.filter(group => model.variants.includes(group.id));
}

export function routeFocus(groups: readonly FrameGroup[], path: string, lead: string | null) {
  const leader = groups.find(group => group.id === lead)
    ?? groups.find(group => group.routeAt?.(path) !== undefined)
    ?? groups[0];
  if (!leader) return [];
  const route = leader.routeAt?.(path);
  return groups.filter(group => group === leader || !group.routeAt || (route !== undefined && group.routeAt(path) === route))
    .map(group => group.id);
}

/** Clears the selection when its variant leaves the focus, and drops linked variants that leave it. */
export function keepFocused(model: Board, focus: readonly string[]): Board {
  if (model.selected && !focus.includes(model.selected.variant)) return clearSelection(model);
  return { ...model, linked: model.linked.filter(target => focus.includes(target.variant)) };
}

export function focusFor(model: Board, groups = activeGroups(model)) {
  const routed = routeFocus(groups, model.path, model.lead);
  const present = routed.filter(id => !model.missing.includes(id));
  return present.length ? present : routed;
}

export function clearSelection(model: Board): Board {
  return { ...model, selected: null, added: [], linked: [], linkAll: false, unlinkable: [], note: '', status: '', request: null };
}

export function navigate(model: Board, path: string, lead: string | null): Board {
  const groups = activeGroups(model);
  const nextFocus = routeFocus(groups, path, lead);
  const next = keepFocused(model, nextFocus);
  return {
    ...next,
    path,
    lead,
    lastShared: nextFocus.length === groups.length ? path : model.lastShared,
  };
}

/** The change of this kind to the target in the scope. `kind` is a CSS property, `#text`, or null for the note. */
export function findChange(model: Board, target: Selected, scope: Scope, kind: string) {
  const selector = selectorFor(target.identity, scope.instances);
  const { media, interaction } = kind === '#text' ? textScope(scope) : scope;
  return model.changes.find(change => change.app === model.app && change.variant === target.variant
    && change.element.selector === selector && change.scope.media === media
    && change.scope.interaction === interaction && changeKind(change) === kind
    // A text draft belongs to its page; a style draft applies on every page (changeKey).
    && (kind !== '#text' || change.path === target.path));
}

/** The selection's source values and mixed properties in the scope's interaction state. */
export function valuesFor(selected: Selected, scope: Scope) {
  return selected.states.find(state => state.interaction === scope.interaction) ?? selected;
}

/**
 * The source value of a property in the form that a draft has: the computed value, which keeps `auto` and
 * `fit-content`, else the measured value. A change records it as "before", and a draft equal to it is no change.
 */
export const sourceValue = (values: Pick<Selected, 'before' | 'computed'>, property: string) =>
  values.computed[property] ?? values.before[property] ?? '';

/** The interaction states that the inspector offers for the selection: Base, then each styled state. */
export const interactionsOf = (selected: Selected) => ['base' as const, ...selected.states.map(state => state.interaction)];

/** The variant's declared state whose steps equal the context, or null. */
export function actionFor(app: string, variant: string, context: StateSteps | null) {
  if (!context) return null;
  const actions = appFor(app).groups.find(group => group.id === variant)?.actions ?? [];
  return actions.find(action => sameSteps(action.steps, context)) ?? null;
}

/** The variant's current declaration of a recorded action. A label edit renames the step but keeps the ID. */
export function currentAction(app: string, variant: string, action: StateAction | null) {
  if (!action) return null;
  return appFor(app).groups.find(group => group.id === variant)?.actions?.find(entry => entry.id === action.id) ?? action;
}

export function select(model: Board, variant: string, selection: typeof Selection.Type, scope?: Scope): Board {
  const { identity } = selection;
  const previous = model.changes.filter(change => change.app === model.app && change.variant === variant
    && sameElement(change.element, identity, change.scope.instances)).at(-1);
  const selected = { ...selection, variant, action: actionFor(model.app, variant, selection.context) };
  const chosen = scope ?? previous?.scope ?? defaultScope;
  // Keep the chosen state only when authored rules style it on this element.
  const nextScope = selection.states.some(state => state.interaction === chosen.interaction) ? chosen : { ...chosen, interaction: 'base' as const };
  return {
    ...model, selected, added: [], linked: [], linkAll: false, linkToken: model.linkToken + 1, unlinkable: [], scope: nextScope, picking: false, status: '', request: null,
    note: '',
  };
}

/**
 * Shift-click in the selected element's variant: adds the element to the selection, or removes it when it is selected.
 * The selection then stays in this variant. Removing the first element makes the next one first. The group has no
 * interaction state: the inspector shows only its note.
 */
export function togglePick(model: Board, selection: typeof Selection.Type): Board {
  if (!model.selected) return model;
  const variant = model.selected.variant;
  const own = [model.selected, ...model.added];
  const kept = own.filter(target => exact(target) !== exact(selection));
  if (kept.length < own.length) {
    if (!kept.length) return clearSelection(model);
    const [selected, ...added] = kept;
    return { ...model, selected, added };
  }
  return {
    ...model, added: [...model.added, { ...selection, variant, action: actionFor(model.app, variant, selection.context) }],
    linked: [], linkAll: false, linkToken: model.linkToken + 1, unlinkable: [], scope: { ...model.scope, interaction: 'base' }, status: '',
  };
}

/** Adds the variant's matching element to the selection, or removes the variant when it is already linked. */
export function toggleLinked(model: Board, variant: string, selection: typeof Selection.Type | null): Board {
  const name = appFor(model.app).groups.find(group => group.id === variant)?.name ?? variant;
  if (!model.selected || model.selected.variant === variant || model.added.length) return model;
  if (model.linked.some(target => target.variant === variant)) {
    return { ...model, linked: model.linked.filter(target => target.variant !== variant), linkAll: false, status: '' };
  }
  if (!selection) return { ...model, status: `${name} has no matching element on this page.` };
  return addLinked(model, variant, selection);
}

/** Adds the variant's matching element to the selection, once. */
/** The selected or linked element of the variant with values read again after its source styles changed. */
export function restyled(model: Board, variant: string, selection: typeof Selection.Type): Board {
  const same = (target: Selected) => target.variant === variant && exact(target) === exact(selection);
  const update = (target: Selected): Selected => same(target) ? { ...target, ...selection } : target;
  if (!model.selected || !targetsOf(model).some(same)) return model;
  return { ...model, selected: update(model.selected), added: model.added.map(update), linked: model.linked.map(update) };
}

/** The selected or linked element at `selector` with its size and parent layout measured again after a draft change. */
export function measured(model: Board, variant: string, { selector, live, parent }: { selector: string; live: Selected['live']; parent: Selected['parent'] }): Board {
  const same = (target: Selected) => target.variant === variant && exact(target) === selector;
  if (!model.selected || !targetsOf(model).some(same)) return model;
  const update = (target: Selected): Selected => same(target) ? { ...target, live, parent } : target;
  return { ...model, selected: update(model.selected), added: model.added.map(update), linked: model.linked.map(update) };
}

export function addLinked(model: Board, variant: string, selection: typeof Selection.Type): Board {
  if (!model.selected || model.added.length || model.selected.variant === variant || model.linked.some(target => target.variant === variant)) return model;
  return { ...model, linked: [...model.linked, { ...selection, variant, action: actionFor(model.app, variant, selection.context) }], status: '' };
}

export function frameUrl(base: string, entry: string, scenario: string, path: string) {
  const url = new URL(entry, base);
  if (scenario) url.searchParams.set('scenario', scenario);
  url.hash = path;
  return url.pathname + url.search + url.hash;
}
