import { Command, Component, Head, Mount, Subscription } from 'effect/ui';
import { BrowserHost, Html, HtmlCommand, HtmlSubscription } from 'effect/ui/html';
import { Effect, Layer, Queue, Schema, Stream } from 'effect';
import { Columns2, ExternalLink, Map as MapIcon, Maximize, Monitor, MousePointer2, Play, Smartphone, Tablet, X, ZoomIn, ZoomOut, type IconNode } from 'lucide';
import { icon } from '../../ui/icon';
import { applicationRoot, launchApplication } from '../../ui/mount';
import { Message } from './board-message';
import {
  Board, Width, activeGroups, appFor, apps, clearSelection, currentAction, defaultScope, findChange, focusFor, frameUrl,
  addLinked, initialGroupIds, keepFocused, locationFields, navigate, readBoard, restyled, select, targetsOf, toggleLinked, valuesFor,
  type Selected,
} from './board-state';
import {
  Change, changeKey, loadChanges, saveChanges, textGroups, textScope, upsertChange,
} from './change-set';
import { changesView } from './changes-view';
import { comparePanes, variantFrames } from './compare-view';
import { editInput } from './edits';
import { iconChoices, tip } from './controls/controls';
import { inspector } from './inspector';
import { designFor, inspectorDesigns, type InspectorId } from './inspectors';
import { layeredInspector } from './inspectors/layered/inspector';
import { neighbor, reveal, zoomAt } from './map/layout';
import { closedMap, fitted, fittedAll, layouts, scaleOf, tileOf } from './map/map-state';
import { mapView, tileButton } from './map/map-view';
import { closePage, openPage, openTile, tileFor } from './map/pages';
import { selectorFor } from './selection';
import { closedBatchStatuses, currentRequest, editBatchOf, QueueCommand, reopenRequest, retireClosed, snapshot, unsubmitted } from './queue/board-command';
import { readReviewCommit, sendQueueOperation } from './queue/client';
import { BatchRecord, CandidateView, Commit, Reference, TextOption, changeKind, queueChangedEvent, type QueueView } from './queue/protocol';
import './board.css';

const widthDevices = {
  390: { name: 'Phone', icon: Smartphone },
  768: { name: 'Tablet', icon: Tablet },
  1280: { name: 'Desktop', icon: Monitor },
};
const widthChoices = Width.literals.map(width => {
  const { name, icon } = widthDevices[width];
  return { width, value: String(width), label: `${name} (${width} px)`, icon };
});

const viewChoices = [
  { value: 'map', label: 'Map', icon: MapIcon },
  { value: 'compare', label: 'Compare variants', icon: Columns2 },
] as const;
const modeChoices = [
  { value: 'select', label: 'Select elements (⌘⇧C)', icon: MousePointer2 },
  { value: 'play', label: 'Play: use the page (⌘⇧C)', icon: Play },
] as const;

const shareUrl = Command.make('ShareBoardState', { args: locationFields }, location => Effect.sync(() => {
  const { view, app, variants, width, path, scenario, inspector, layer, preview, camera } = location;
  const query = new URLSearchParams({ app, width: String(width) });
  if (view === 'compare') {
    query.set('variants', variants.join(','));
    query.set('path', path);
    if (scenario) query.set('scenario', scenario);
  } else {
    if (preview) query.set('preview', preview);
    if (camera) query.set('camera', [Math.round(camera.x), Math.round(camera.y), camera.zoom.toFixed(4)].join(','));
  }
  if (inspector !== 'fields') query.set('inspector', inspector);
  if (designFor(inspector).layers.length) query.set('layer', String(layer));
  history.replaceState(null, '', '?' + query);
  return Component.noop;
}));

const pageTools = Html.ref('OpenPageTools', 'div');
const focusTools = () => HtmlCommand.focus(pageTools, () => Component.noop, { preventScroll: true });
const focusTile = (key: string) => HtmlCommand.focus(tileButton.at(key), () => Component.noop, { preventScroll: true });

const persist = Command.make('SaveReviewChanges', {
  args: { changes: Schema.Array(Change), status: Schema.optionalKey(Schema.String) },
}, ({ changes, status }) => Effect.sync(() => {
  saveChanges(changes);
  return status ? Message.Status({ status }) : Component.noop;
}));

const recordChanges = Command.make('RecordReviewChanges', { args: { changes: Schema.Array(Change), request: Schema.Boolean } }, ({ changes, request }) =>
  Effect.sync(() => {
    const updatedAt = new Date().toISOString();
    return Message.ChangesCommitted({ changes: changes.map(change => ({ ...change, id: crypto.randomUUID(), updatedAt })), request });
  }),
);

/** The queue sets for unsubmitted changes: one set per variant, or a status that explains why none can go. */
function submissionOf(model: Board, entries: readonly Change[]) {
  const queue = model.queue!;
  const changes = entries.map(snapshot);
  if (changes.some(change => !change)) return { status: 'A change has no source commit. Select its element again, then submit.', sets: [] };
  const drafts = changes.filter(change => change !== null);
  // One request per variant and kind (text, style, note), so that each request has one procedure and one write scope.
  const keys = [...new Set(drafts.map(change => JSON.stringify([change.variant, changeKind(change)])))];
  const sets = keys.map(key => {
    const set = drafts.filter(change => JSON.stringify([change.variant, changeKind(change)]) === key);
    return { changes: set, existing: currentRequest(queue.requests, set) };
  });
  return { status: sets.length > 1 ? 'Submitting requests…' : 'Submitting request…', sets };
}

/** The unsent notes to the selected elements, in any scope. Style and text drafts are edits: Save writes them. */
function elementDrafts(model: Board) {
  const targets = targetsOf(model);
  return unsubmitted(model.changes, model.queue).filter(change => changeKind(change) === 'note' && change.app === model.app && targets.some(({ variant, identity }) =>
    change.variant === variant && change.element.anchor === identity.anchor && change.element.path === identity.path
    && (change.scope.instances === 'all' || change.element.reviewKey === identity.reviewKey)));
}

/** The text changes for the selected elements: one per selected variant. */
function textChanges(model: Board, text: string) {
  return targetsOf(model).flatMap(target => target.ownText === null ? [] : [newChange(model, target, {
    text: { before: target.ownText, after: text },
  })]);
}

/** The selection's text draft for each newly linked variant, so that the Text field value applies to every selected variant. */
function linkedText(before: Board, next: Board) {
  const draft = next.selected && findChange(next, next.selected, next.scope, '#text');
  if (!draft?.text) return [];
  return next.linked.filter(target => !before.linked.some(entry => entry.variant === target.variant) && target.ownText !== null)
    .map(target => newChange(next, target, { text: { before: target.ownText!, after: draft.text!.after } }));
}

const failure = (error: { cause?: unknown }) => error.cause instanceof Error ? error.cause.message : 'The local queue is unavailable.';

const planText = Command.make('PlanReviewText', {
  args: { key: Schema.String, app: Schema.String, variants: Schema.NonEmptyArray(Schema.String), before: Schema.String },
}, ({ key, app, variants, before }) =>
  Effect.tryPromise(async () => Schema.decodeUnknownSync(Schema.Array(TextOption))(
    await sendQueueOperation(window.location.origin, { type: 'planText', app, variants, before }),
  )).pipe(Effect.match({
    onSuccess: options => Message.TextPlanned({ key, options, error: null }),
    onFailure: error => Message.TextPlanned({ key, options: [], error: failure(error) }),
  })));

/** Starts the batch's candidate preview. The queue answers when the preview serves pages. */
const openCandidate = Command.make('OpenReviewCandidate', { args: { ref: Reference } }, ({ ref }) =>
  Effect.tryPromise(async () => Schema.decodeUnknownSync(CandidateView)(
    await sendQueueOperation(window.location.origin, { type: 'openCandidate', ref }),
  )).pipe(Effect.match({
    onSuccess: view => Message.CompareOpened({ ref, candidate: view.candidate, path: view.path }),
    onFailure: error => Message.CompareFailed({ ref, error: failure(error) }),
  })));

/** Stops the candidate preview. A failure leaves it to stop with the next one or with the dev server. */
/** Shows a row's done state for two seconds, then removes the row. */
const finishRow = Command.make('FinishReviewRow', { args: { key: Schema.String } }, ({ key }) =>
  Effect.sleep('2 seconds').pipe(Effect.as(Message.RowFinished({ key }))));

/** Rows whose work was committed since the previous queue view: the Edits row, and agent batches. */
function newlyCommitted(app: string, before: QueueView | null, after: QueueView) {
  if (!before) return [];
  const wasOpen = (batch: BatchRecord) => !before.batches.some(old => old.id === batch.id && old.status === 'integrated');
  const edits = editBatchOf(after, app);
  return [
    ...(edits?.status === 'integrated' && wasOpen(edits) ? ['edits'] : []),
    ...after.batches.filter(batch => batch.kind === 'agent' && batch.input.app === app && batch.status === 'integrated'
      && before.batches.some(old => old.id === batch.id && old.status !== 'integrated')).map(batch => batch.id),
  ];
}

/** An agent batch that became ready since the previous queue view. */
const newlyReady = (app: string, before: QueueView | null, after: QueueView) => before ? after.batches.find(batch =>
  batch.kind === 'agent' && batch.input.app === app && batch.status === 'candidate'
  && before.batches.some(old => old.id === batch.id && old.status !== 'candidate')) ?? null : null;

const closeCandidate = Command.make('CloseReviewCandidate', {}, () =>
  Effect.tryPromise(() => sendQueueOperation(window.location.origin, { type: 'closeCandidate' })).pipe(Effect.match({
    onSuccess: () => Component.noop,
    onFailure: () => Component.noop,
  })));

/**
 * Ends the comparison when its batch closes, or gets a new revision or candidate. A comparison of an agent's
 * worktree (no candidate yet) switches to the frozen candidate when the agent reports.
 */
function keepCompare(model: Board) {
  const { compare } = model;
  if (!compare || !model.queue) return { model, commands: [] };
  const batch = model.queue.batches.find(batch => batch.id === compare.ref.id);
  if (batch && batch.revision === compare.ref.revision && !closedBatchStatuses.includes(batch.status)) {
    if (compare.candidate === null ? batch.status === 'claimed' : batch.candidate === compare.candidate) return { model, commands: [] };
    if (compare.candidate === null && batch.candidate !== null && batch.status !== 'queued') {
      return { model: { ...model, compare: { ...compare, candidate: batch.candidate, path: null, error: null } }, commands: [openCandidate.make({ ref: compare.ref })] };
    }
  }
  return { model: { ...model, compare: null }, commands: [closeCandidate.make({})] };
}

/** Asks the queue for the plan of each text group that has none yet. Returns the model with those plans pending. */
function withPlans(model: Board) {
  const groups = textGroups(unsubmitted(model.changes, model.queue), model.app).filter(group => !(group.plan in model.textPlans));
  if (!groups.length) return { model, commands: [] };
  const textPlans = { ...model.textPlans };
  for (const group of groups) textPlans[group.plan] = { options: null, error: null, choice: null };
  const commands = groups.map(group => planText.make({
    key: group.plan, app: model.app, variants: group.variants as [string, ...string[]], before: group.before,
  }));
  return { model: { ...model, textPlans }, commands };
}

const measure = Mount.makeStream('MeasureReviewFrames', {}, (node: HTMLDivElement) =>
  Stream.callback<number>(queue => Effect.acquireRelease(
    Effect.sync(() => {
      const observer = new ResizeObserver(([entry]) => Queue.offerUnsafe(queue, entry.contentRect.width));
      observer.observe(node);
      return observer;
    }),
    observer => Effect.sync(() => observer.disconnect()),
  )),
);

const waitingStatuses = new Set(['queued', 'claimed', 'accepting', 'prepared']);
const waiting = (model: Board) => model.queue?.batches.some(batch => waitingStatuses.has(batch.status)) ?? false;

function updateLocation(model: Board) {
  const { view, app, variants, width, path, scenario, inspector, layer, map } = model;
  return shareUrl.make({ view, app, variants, width, path, scenario, inspector, layer, preview: map.open, camera: map.camera });
}

/** Text in the Note box is never lost: when the selection goes away, the note becomes a draft. */
function keepNote(before: Board, next: Board) {
  const note = before.note.trim();
  return note && before.selected && !next.note
    ? [recordChanges.make({ changes: targetsOf(before).map(target => newChange(before, target, { note })), request: false })] : [];
}

/** The commands after a move to another page, variant, width, or app. The text plans belong to the app. */
function moved(before: Board, next: Board) {
  const planned = withPlans(next);
  return { model: planned.model, commands: [updateLocation(planned.model), ...keepNote(before, next), ...planned.commands] as const };
}

/** A request to select the element again in the page that the board shows next. */
const reselect = (model: Board, target: Selected | null) => target && {
  variant: target.variant, selector: selectorFor(target.identity, model.scope.instances), token: model.requestToken + 1,
  scroll: true, scope: model.scope, action: target.action,
};

/** The open page in every variant that has its route, or the app's first variants. */
function toCompare(model: Board): Board {
  if (model.view === 'compare') return model;
  const open = openTile(model);
  const { groups } = appFor(model.app);
  const closed = { ...closePage(model), view: 'compare' as const, picking: false };
  if (!open?.id) return { ...closed, variants: initialGroupIds(appFor(model.app)) };
  const request = reselect(model, model.selected);
  const variants = groups.filter(group => group.id === open.id || !group.routeAt || group.routeAt(model.path) !== undefined).map(group => group.id);
  return navigate({ ...closed, variants, missing: [], request, requestToken: request?.token ?? model.requestToken }, model.path, open.id);
}

function chooseApp(model: Board, app: string): Board {
  if (model.view === 'map') {
    const frame = layouts[model.width].frames.find(frame => frame.name === app);
    const closed = closePage(model);
    const known = apps.some(entry => entry.name === app) ? app : model.app;
    return { ...closed, app: known, map: { ...closed.map, camera: frame ? fitted(closed.map, model.width, frame) : closed.map.camera } };
  }
  return {
    ...clearSelection(model), app, variants: initialGroupIds(appFor(app)), path: '/', lastShared: '/', scenario: '', lead: null, missing: [],
  };
}

function zoomed(model: Board, zoom: (current: number) => number): Board {
  const { camera, size } = model.map;
  if (!camera || !size) return model;
  return { ...model, map: { ...model.map, camera: zoomAt(camera, { x: size.width / 2, y: size.height / 2 }, zoom(camera.zoom)) } };
}

/** Escape clears the selection first. Without one, it closes the open page. */
const escaped = (model: Board) => model.selected || model.request || model.view === 'compare' ? clearSelection(model) : closePage(model);
const played = (model: Board, play: boolean): Board => ({ ...model, map: { ...model.map, play, used: model.map.used || play } });

function newChange(model: Board, target: Selected, change: Partial<Pick<Change, 'style' | 'text' | 'note'>>): Change {
  const { identity, rules, routeId, path, url, scenario, viewport, theme, sourceCommit, text, source, state, variant, action } = target;
  return {
    id: '', updatedAt: '', app: model.app, variant,
    variantName: appFor(model.app).groups.find(group => group.id === variant)?.name ?? variant,
    routeId, path, url, scenario, viewport, theme,
    ...(sourceCommit ? { sourceCommit } : {}),
    element: { ...identity, selector: selectorFor(identity, model.scope.instances), rule: rules[model.scope.instances], text, source, state },
    scope: change.text ? textScope(model.scope) : model.scope,
    action,
    style: null, text: null, note: null,
    ...change,
  };
}

// Development chrome for the inspector design exercise. It is not part of any inspector design.
function designSwitch(h: Html.H<Message>, model: Board) {
  const design = designFor(model.inspector);
  const lastLayer = (id: InspectorId) => Math.max(designFor(id).layers.length - 1, 0);
  return h.div.class('design-switch').children(
    h.label('Panel design', h.select.attr('aria-label', 'Panel design').value(model.inspector).on('change', ({ value }) => {
      const id = inspectorDesigns.find(entry => entry.id === value)?.id ?? 'fields';
      return Message.InspectorChanged({ inspector: id, layer: lastLayer(id) });
    }).children(inspectorDesigns.map(entry => h.option.attr('value', entry.id).children(entry.name)))),
    design.layers.length > 0 && [
      h.label('Layer', h.select.attr('aria-label', 'Layer').value(String(model.layer)).on('change', ({ value }) =>
        Message.InspectorChanged({ inspector: model.inspector, layer: Number(value) }),
      ).children(design.layers.map((layer, index) => h.option.attrs({ value: String(index), title: layer.question }).children(`${index} · ${layer.name}`)))),
    ],
  );
}

const ReviewBoard = Html.component({
  name: 'ReviewBoard',
  props: Schema.Struct({
    base: Schema.String,
    initial: Schema.Struct(locationFields),
    changes: Schema.Array(Change),
    openedCommit: Schema.NullOr(Commit),
  }),
  model: Board,
  message: Message,
}).make({
  init: ($) => {
    const { preview, camera, ...location } = $.props.initial;
    const start: Board = {
      ...location, map: { ...closedMap, camera },
      lead: null, lastShared: $.props.initial.path, missing: [], picking: false, selected: null, linked: [],
      scope: defaultScope, linkAll: false, linkToken: 0, unlinkable: [], textPlans: {}, changes: $.props.changes, showChanges: true, note: '', status: '',
      columnWidth: 0, request: null, requestToken: 0, sides: [], hint: null, queue: null, queueBusy: true, saving: false, finished: [], accepting: [],
      compare: null, viewedCommit: $.props.openedCommit,
    };
    const opened = preview && start.view === 'map' ? openPage(start, preview) : start;
    const initial = { ...opened, map: { ...opened.map, camera, returnTo: null } };
    const planned = withPlans(initial);
    return $.set(planned.model).run(updateLocation(initial),
      QueueCommand.make({ action: { type: 'history' } }), ...planned.commands);
  },
  head: () => [Head.title('Review board · Big Tech Club')],
  subscriptions: ({ model }) => [
    HtmlSubscription.onCustomEvent(queueChangedEvent, () => Message.QueueChanged()),
    // The dev server's event needs a live hot-update connection. A preview tab can lose it, for example after a server
    // restart without a page reload. So while a batch waits for an agent or a check, the board also asks every 3 s.
    waiting(model) && Subscription.make('PollReviewQueue', Stream.tick('3 seconds').pipe(Stream.as(Message.QueueChanged()))),
    // Cmd+Shift+C (Ctrl+Shift+C) toggles Select element, as in browser developer tools. Escape ends it.
    HtmlSubscription.shortcuts([
      { key: 'c', mod: true, shift: true, whileTyping: true, message: Message.PickingToggled() },
      { key: 'C', mod: true, shift: true, whileTyping: true, message: Message.PickingToggled() },
      ...(openTile(model) ? [{ key: 'Escape', message: Message.PageEscaped() }]
        : model.picking ? [{ key: 'Escape', whileTyping: true, message: Message.PickingEnded() }]
        : model.selected ? [{ key: 'Escape', message: Message.ClearedSelection() }] : []),
      ...(model.view === 'map' && !model.compare ? [
        { key: '+', repeat: true, message: Message.Zoomed({ factor: 1.25 }) },
        { key: '=', repeat: true, message: Message.Zoomed({ factor: 1.25 }) },
        { key: '-', repeat: true, message: Message.Zoomed({ factor: 0.8 }) },
        { key: '0', message: Message.ZoomReset() },
        { key: '1', message: Message.FitAll() },
        // With an open page, the arrow keys belong to the inspector's controls.
        ...(model.map.open ? [] : (['left', 'right', 'up', 'down'] as const).map(direction => ({
          key: `Arrow${direction[0].toUpperCase()}${direction.slice(1)}`, repeat: true, message: Message.Arrow({ direction }),
        }))),
      ] : []),
    ]),
  ],
  update: {
    Resized: ($, { width }) => $.evolve({ columnWidth: width }),
    ViewChosen: ($, { view }) => {
      const { model } = $;
      const base = model.compare ? { ...model, compare: null } : model;
      const next = moved(model, view === 'compare' ? toCompare(model) : { ...clearSelection(base), view, picking: false });
      return $.set(next.model).run(...next.commands, ...(view === 'map' && model.compare ? [closeCandidate.make({})] : []));
    },
    MapResized: ($, { size }) => {
      const { model } = $;
      const map = { ...model.map, size };
      const open = openTile(model);
      // An open page stays whole in the view. The first measurement keeps a camera from the URL.
      const keep = map.camera !== null && (!open || model.map.size === null);
      return $.evolve({ map: { ...map, camera: keep ? map.camera : open ? fitted(map, model.width, open) : fittedAll(map, model.width) } });
    },
    CameraRested: ($, { camera }) => {
      const next = { ...$.model, map: { ...$.model.map, camera } };
      return $.set(next).run(updateLocation(next));
    },
    Zoomed: ($, { factor }) => {
      const next = zoomed($.model, zoom => zoom * factor);
      return $.set(next).run(updateLocation(next));
    },
    ZoomReset: ($) => {
      const next = zoomed($.model, () => 1 / scaleOf($.model.width));
      return $.set(next).run(updateLocation(next));
    },
    FitAll: ($) => {
      const next = { ...$.model, map: { ...$.model.map, camera: fittedAll($.model.map, $.model.width) } };
      return $.set(next).run(updateLocation(next));
    },
    FrameChosen: ($, { name }) => {
      const next = moved($.model, chooseApp($.model, name));
      return $.set(next.model).run(...next.commands);
    },
    Arrow: ($, { direction }) => {
      const { width, map } = $.model;
      const { tiles } = layouts[width];
      const current = tileOf(width, map.current);
      const target = current ? neighbor(tiles, current, direction) : tiles[0];
      return target ? $.run(focusTile(target.key)) : $.model;
    },
    // Moves the camera only when the tile is not in view.
    TileFocused: ($, { key }) => {
      const { map, width } = $.model;
      const tile = tileOf(width, key);
      if (!tile) return $.model;
      const next = { ...$.model, map: { ...map, current: key, camera: map.camera && map.size ? reveal(map.camera, tile, map.size) : map.camera } };
      return $.set(next).run(updateLocation(next));
    },
    TileOpened: ($, { key }) => {
      const next = moved($.model, openPage($.model, key));
      return $.set(next.model).run(...next.commands, focusTools());
    },
    PageEscaped: ($) => {
      const { open } = $.model.map;
      const next = moved($.model, escaped($.model));
      return $.set(next.model).run(...next.commands, ...(open && !next.model.map.open ? [focusTile(open)] : []));
    },
    TileClosed: ($) => {
      const { open } = $.model.map;
      const next = moved($.model, closePage($.model));
      return $.set(next.model).run(...next.commands, ...(open ? [focusTile(open)] : []));
    },
    PlayChosen: ($, { play }) => played($.model, play),
    AppChanged: ($, { app }) => {
      const next = moved($.model, chooseApp($.model, app));
      return $.set(next.model).run(...next.commands);
    },
    VariantToggled: ($, { id, enabled }) => {
      const variants = appFor($.model.app).groups.map(group => group.id)
        .filter(variant => variant === id ? enabled : $.model.variants.includes(variant));
      const next = { ...clearSelection($.model), variants, missing: $.model.missing.filter(variant => variants.includes(variant)) };
      return $.set(next).run(updateLocation(next), ...keepNote($.model, next));
    },
    // On the Map, the open page stays open and loads at the new width.
    WidthChanged: ($, { width }) => {
      const { map } = $.model;
      const open = tileOf(width, map.open);
      const all = fittedAll(map, width);
      const next = {
        ...clearSelection($.model), width, missing: [],
        map: { ...map, camera: open ? fitted(map, width, open) : all, returnTo: open ? all : null },
      };
      return $.set(next).run(updateLocation(next), ...keepNote($.model, next));
    },
    StartedPreview: ($, { url: href }) => {
      if (!href) return $.model;
      const url = new URL(href, $.props.base);
      const scenario = url.searchParams.get('scenario') ?? '';
      const next = navigate({ ...clearSelection($.model), scenario, missing: [] }, url.hash.slice(1) || '/', null);
      return $.set(next).run(updateLocation(next), ...keepNote($.model, next));
    },
    WentTo: ($, { path }) => {
      const next = navigate($.model, path, null);
      return $.set(next).run(updateLocation(next), ...keepNote($.model, next));
    },
    // On the Map, the same keys change between Select and Play.
    PickingToggled: ($) => $.model.view === 'compare' ? $.evolve({ picking: !$.model.picking })
      : openTile($.model)?.id ? played($.model, !$.model.map.play) : $.model,
    PickingEnded: ($) => $.evolve({ picking: false }),
    InspectorChanged: ($, { inspector, layer }) => {
      const next = { ...$.model, inspector, layer };
      return $.set(next).run(updateLocation(next));
    },
    Frame: ($, { tile, variant, event }) => {
      const model = $.model;
      if (tile !== (openTile(model)?.key ?? null) || !model.variants.includes(variant)) return model;
      switch (event._tag) {
        case 'Navigated': {
          if (!focusFor(model).includes(variant)) return model;
          // An open page has one variant, so only the board can tell that the selected element's page went away.
          const next = navigate(tile ? clearSelection(model) : model, event.path, variant);
          return $.set(next).run(updateLocation(next), ...keepNote(model, next));
        }
        case 'MissingChanged': {
          if (event.missing === model.missing.includes(variant)) return model;
          const next = { ...model, missing: event.missing ? [...model.missing, variant] : model.missing.filter(id => id !== variant) };
          return keepFocused(next, focusFor(next));
        }
        case 'Selected': {
          if (event.requestToken !== null && model.request?.token !== event.requestToken) return model;
          const next = select(model, variant, event.selection, model.request?.scope ?? undefined);
          // A breadcrumb choice keeps the text in the Note box. Another element gets an empty box.
          if (event.requestToken !== null) return { ...next, note: model.note };
          return $.set(next).run(...keepNote(model, next));
        }
        case 'SelectionMissing':
          return model.request?.token === event.requestToken
            ? $.evolve({ request: null, status: 'The element of this change is not on the page. The source may have changed.' })
            : model;
        case 'LinkClicked': {
          const next = toggleLinked(model, variant, event.selection);
          const changes = linkedText(model, next);
          return changes.length ? $.set(next).run(recordChanges.make({ changes, request: false })) : next;
        }
        case 'Linked': {
          if (!model.linkAll || event.token !== model.linkToken || !event.selection) return model;
          const next = addLinked(model, variant, event.selection);
          const changes = linkedText(model, next);
          return changes.length ? $.set(next).run(recordChanges.make({ changes, request: false })) : next;
        }
        case 'LinkAvailable': {
          if (event.token !== model.linkToken) return model;
          const unlinkable = model.unlinkable.filter(id => id !== variant);
          return $.evolve({ unlinkable: event.available ? unlinkable : [...unlinkable, variant] });
        }
        case 'PickingKey':
          if (tile) {
            if (!event.cancel) return played(model, !model.map.play);
            const next = moved(model, escaped(model));
            return $.set(next.model).run(...next.commands, ...(next.model.map.open ? [] : [focusTile(tile)]));
          }
          if (event.cancel && !model.picking) {
            const next = clearSelection(model);
            return $.set(next).run(...keepNote(model, next));
          }
          return $.evolve({ picking: event.cancel ? false : !model.picking });
        case 'Restyled':
          return restyled(model, variant, event.selection);
        case 'ActionMissing':
          return model.request?.token === event.requestToken
            ? $.evolve({ request: null, status: `The ${event.label} of this change could not be opened. The page may have changed.` })
            : model;
      }
    },
    ChoseAncestor: ($, { selector }) => {
      if (!$.model.selected) return $.model;
      const token = $.model.requestToken + 1;
      return $.evolve({ selected: null, linked: [], requestToken: token, request: {
        variant: $.model.selected.variant, selector, token, scroll: false, scope: null, action: null,
      } });
    },
    ClearedSelection: ($) => {
      const next = clearSelection($.model);
      return $.set(next).run(...keepNote($.model, next));
    },
    ScopeChanged: ($, { scope }) => $.evolve({ scope }),
    PropertyChanged: ($, { property, value }) => $.run(recordChanges.make({
      changes: targetsOf($.model).map(target => newChange($.model, target, {
        style: { property, before: valuesFor(target, $.model.scope).before[property], after: value.trim() },
      })),
      request: false,
    })),
    StylesChanged: ($, { styles }) => $.run(recordChanges.make({
      changes: targetsOf($.model).flatMap(target => {
        const { before } = valuesFor(target, $.model.scope);
        return styles.map(({ property, value }) => newChange($.model, target, { style: { property, before: before[property], after: value.trim() } }));
      }),
      request: false,
    })),
    StylesReset: ($, { properties }) => $.run(recordChanges.make({
      changes: targetsOf($.model).flatMap(target => {
        const { before } = valuesFor(target, $.model.scope);
        return properties.map(property => newChange($.model, target, { style: { property, before: before[property], after: before[property] } }));
      }),
      request: false,
    })),
    SidesToggled: ($, { space }) => $.evolve({
      sides: $.model.sides.includes(space) ? $.model.sides.filter(entry => entry !== space) : [...$.model.sides, space],
    }),
    HintOpened: ($, { id }) => $.evolve({ hint: id }),
    HintClosed: ($, { id }) => $.model.hint === id ? $.evolve({ hint: null }) : $.model,
    NoteEdited: ($, { note }) => $.evolve({ note }),
    // Each saved note is a new row. The box clears for the next note.
    NoteSaved: ($) => {
      const note = $.model.note.trim();
      if (!note) return $.model;
      const changes = targetsOf($.model).map(target => newChange($.model, target, { note }));
      return $.evolve({ note: '', status: '' }).run(recordChanges.make({ changes, request: false }));
    },
    RequestChange: ($) => {
      const { selected, queue, queueBusy } = $.model;
      if (!selected || !queue || queueBusy) return $.model;
      const note = $.model.note.trim();
      if (note) {
        const changes = targetsOf($.model).map(target => newChange($.model, target, { note }));
        return $.evolve({ note: '', status: '' }).run(recordChanges.make({ changes, request: true }));
      }
      const entries = elementDrafts($.model);
      if (!entries.length) return $.evolve({ status: 'Nothing to request yet. Write a note or change a value first.' });
      const { status, sets } = submissionOf($.model, entries);
      if (!sets.length) return $.evolve({ status });
      return $.evolve({ queueBusy: true, status }).run(QueueCommand.make({ action: { type: 'submit', baseCommit: queue.commit, sets } }));
    },
    ChangesCommitted: ($, { changes: committed, request }) => {
      const changes = committed.reduce((list, change) => {
        const remove = change.style ? !change.style.after || change.style.after === change.style.before
          : change.text ? change.text.after === change.text.before : !change.note;
        return remove ? list.filter(entry => changeKey(entry) !== changeKey(change)) : upsertChange(list, change);
      }, $.model.changes);
      const change = committed[0];
      if (!change) return $.model;
      const queue = $.model.queue;
      if (request && queue && !$.model.queueBusy) {
        const next = { ...$.model, changes };
        const { status, sets } = submissionOf(next, elementDrafts(next));
        if (!sets.length) return $.set({ ...next, status }).run(persist.make({ changes }));
        return $.set({ ...next, queueBusy: true, status }).run(
          persist.make({ changes }),
          QueueCommand.make({ action: { type: 'submit', baseCommit: queue.commit, sets } }),
        );
      }
      const status = change.style || change.text ? undefined : change.note ? 'Note saved.' : 'Note removed.';
      const planned = withPlans({ ...$.model, changes });
      return $.set(planned.model).run(persist.make(status ? { changes, status } : { changes }), ...planned.commands);
    },
    TextEdited: ($, { text }) => $.model.selected?.ownText == null ? $.model
      : $.run(recordChanges.make({ changes: textChanges($.model, text), request: false })),
    VariantsChosen: ($, { all }) => all
      ? $.evolve({ linkAll: true, linkToken: $.model.linkToken + 1 })
      : $.evolve({ linkAll: false, linked: [] }),
    TextPlanned: ($, { key, options, error }) => key in $.model.textPlans
      ? $.evolve({ textPlans: { ...$.model.textPlans, [key]: { options, error, choice: null } } })
      : $.model,
    TextHandlingChosen: ($, { key, handling }) => {
      const plan = $.model.textPlans[key];
      return plan ? $.evolve({ textPlans: { ...$.model.textPlans, [key]: { ...plan, choice: handling } } }) : $.model;
    },
    SaveEdits: ($) => {
      if ($.model.saving || !$.model.queue) return $.model;
      const input = editInput($.model);
      if (typeof input === 'string') return $.evolve({ status: input });
      return $.evolve({ saving: true, status: '' }).run(QueueCommand.make({ action: { type: 'saveEdits', input } }));
    },
    SendDrafts: ($, { ids }) => {
      if ($.model.queueBusy || !$.model.queue) return $.model;
      const entries = $.model.changes.filter(change => ids.includes(change.id));
      const { status, sets } = submissionOf($.model, entries);
      if (!sets.length) return $.evolve({ status });
      return $.evolve({ queueBusy: true, status })
        .run(QueueCommand.make({ action: { type: 'submit', baseCommit: $.model.queue.commit, sets } }));
    },
    RemoveMany: ($, { ids }) => {
      const planned = withPlans({ ...$.model, changes: $.model.changes.filter(change => !ids.includes(change.id)) });
      return $.set(planned.model).run(persist.make({ changes: planned.model.changes }), ...planned.commands);
    },
    CompareBatch: ($, { ref, candidate, variant }) => {
      const next = { ...closePage($.model), compare: { ref, candidate, variant, path: null, error: null }, picking: false };
      return $.set(next).run(openCandidate.make({ ref }), updateLocation(next), ...keepNote($.model, next));
    },
    CompareOpened: ($, { ref, candidate, path }) => {
      const { compare } = $.model;
      if (compare?.ref.id !== ref.id || compare.ref.revision !== ref.revision || compare.candidate !== candidate) return $.model;
      return $.evolve({ compare: { ...compare, path, error: null } });
    },
    CompareFailed: ($, { ref, error }) => {
      const { compare } = $.model;
      if (compare?.ref.id !== ref.id || compare.ref.revision !== ref.revision) return $.model;
      return $.evolve({ compare: { ...compare, error } });
    },
    // A compare pane only navigates: it has no selection, links, or drafts.
    CompareFrame: ($, { variant, event }) => {
      if (event._tag !== 'Navigated') return $.model;
      const next = navigate($.model, event.path, variant);
      return $.set(next).run(updateLocation(next));
    },
    CompareVariantChosen: ($, { variant }) => $.model.compare ? $.evolve({ compare: { ...$.model.compare, variant } }) : $.model,
    CompareClosed: ($) => $.evolve({ compare: null }).run(closeCandidate.make({})),
    BatchAction: ($, { action, ref, candidate }) => $.model.queueBusy ? $.model
      : $.evolve({ queueBusy: true, status: '', accepting: action === 'verify' ? [ref.id] : [] })
        .run(QueueCommand.make({ action: { type: `${action}Batch`, ref, candidate } })),
    ShowChanges: ($, { show }) => $.evolve({ showChanges: show }),
    Reveal: ($, { change }) => {
      const model = $.model;
      const token = model.requestToken + 1;
      const action = currentAction(model.app, change.variant, change.action);
      const request = { variant: change.variant, selector: change.element.selector, token, scroll: true, scope: change.scope, action };
      const width = Width.literals.find(width => width === change.viewport.width) ?? model.width;
      const tile = model.view === 'map' && !model.compare ? tileFor(model, change) : null;
      if (tile) {
        const opened = openPage({ ...model, width }, tile.key);
        // The declared step changes the page, so the page loads again when it closes.
        const next = { ...opened, requestToken: token, request, map: { ...opened.map, used: action !== null } };
        return $.set(next).run(updateLocation(next), ...keepNote(model, next));
      }
      // Compare can show any route. A change on a page without a tile opens there.
      const variants = appFor(model.app).groups.map(group => group.id)
        .filter(id => id === change.variant || (model.view === 'compare' && model.variants.includes(id)));
      const next = navigate({
        ...clearSelection(closePage(model)), view: 'compare', variants, width, scenario: change.scenario ?? '', requestToken: token, request,
      }, change.path, change.variant);
      return $.set(next).run(updateLocation(next), ...keepNote(model, next));
    },
    Remove: ($, { id }) => {
      const planned = withPlans({ ...$.model, changes: $.model.changes.filter(change => change.id !== id) });
      return $.set(planned.model).run(persist.make({ changes: planned.model.changes }), ...planned.commands);
    },
    AuthorizeProposal: ($, { request }) => $.model.queueBusy ? $.model : $.evolve({ queueBusy: true, status: '' })
      .run(QueueCommand.make({ action: { type: 'authorize', request } })),
    QueueChanged: ($) => $.run(QueueCommand.make({ action: { type: 'sync' } })),
    RequestSharedChange: ($, { ref }) => {
      const { queue } = $.model;
      const batch = queue?.batches.find(batch => batch.id === ref.id && batch.revision === ref.revision);
      const request = batch?.kind === 'agent' && queue?.requests.find(request =>
        request.id === batch.input.requests[0].id && request.revision === batch.input.requests[0].revision);
      if ($.model.queueBusy || !queue || !batch || !request) return $.model;
      return $.evolve({ queueBusy: true, status: '' }).run(QueueCommand.make({
        action: { type: 'shared', baseCommit: queue.commit, request, reason: batch.reason ?? 'The change needs a shared file.' },
      }));
    },
    QueueUpdated: ($, { queue, status, place }) => {
      // The dev server serves the checkout's current files, so reloaded previews show queue.commit.
      // A new commit can move a text, so the text plans are asked again.
      const textPlans = queue.commit === $.model.queue?.commit ? $.model.textPlans : {};
      // A committed row shows its done state for a moment. The Edits row keeps its drafts until then.
      const done = newlyCommitted($.model.app, $.model.queue, queue).filter(key => !$.model.finished.includes(key));
      const finished = [...$.model.finished, ...done];
      const changes = finished.includes('edits') ? $.model.changes : retireClosed($.model.changes, queue);
      const base = { ...$.model, queue, changes, viewedCommit: queue.commit, textPlans, finished };
      const next = place === 'sync' ? base : place === 'save' ? { ...base, saving: false, status } : { ...base, queueBusy: false, accepting: [], status };
      const planned = withPlans(next);
      const compared = keepCompare(planned.model);
      // When an agent is done, the board shows its result next to the accepted base at once. It does not interrupt an
      // open page of the Map: the result then waits in Changes.
      const ready = compared.model.compare || openTile(compared.model) ? null : newlyReady($.model.app, $.model.queue, queue);
      const shown = ready && ready.kind === 'agent' ? {
        model: { ...compared.model, picking: false, compare: {
          ref: { id: ready.id, revision: ready.revision }, candidate: ready.candidate, variant: ready.input.variants[0], path: null, error: null,
        } },
        commands: [openCandidate.make({ ref: { id: ready.id, revision: ready.revision } })],
      } : { model: compared.model, commands: [] };
      const commands = [...planned.commands, ...compared.commands, ...shown.commands, ...done.map(key => finishRow.make({ key }))];
      return commands.length ? $.set(shown.model).run(...commands) : $.set(shown.model);
    },
    RowFinished: ($, { key }) => {
      const finished = $.model.finished.filter(entry => entry !== key);
      const changes = key === 'edits' && $.model.queue ? retireClosed($.model.changes, $.model.queue) : $.model.changes;
      const model = { ...$.model, finished, changes };
      return changes === $.model.changes ? $.set(model) : $.set(model).run(persist.make({ changes }));
    },
    WithdrawRequest: ($, { ref }) => $.model.queueBusy ? $.model : $.evolve({ queueBusy: true, status: '' })
      .run(QueueCommand.make({ action: { type: 'withdraw', ref } })),
    EditRequest: ($, { request }) => $.run(reopenRequest.make({ request })),
    RequestReopened: ($, { changes: reopened }) => {
      const ids = new Set(reopened.map(change => change.id));
      const keys = new Set(reopened.map(changeKey));
      const changes = [...$.model.changes.filter(change => !ids.has(change.id) && !keys.has(changeKey(change))), ...reopened];
      const planned = withPlans({ ...$.model, changes });
      return $.set(planned.model).run(persist.make({ changes, status: 'The request is back in Changes. Edit it, then submit it again.' }), ...planned.commands);
    },
    QueueFailed: ($, { status, place }) => place === 'sync' ? $.evolve({ status })
      : place === 'save' ? $.evolve({ saving: false, status }) : $.evolve({ queueBusy: false, accepting: [], status }),
    Status: ($, { status }) => $.evolve({ status }),
  },
  view: (h, model) => {
    const { app, variants, width, path, scenario, picking, selected, compare } = model;
    const groups = activeGroups(model);
    const focus = focusFor(model, groups);
    const focusNames = groups.filter(group => focus.includes(group.id)).map(group => group.name);
    const targets = targetsOf(model);
    const variantName = new Intl.ListFormat('en').format(targets.map(target => groups.find(group => group.id === target.variant)?.name ?? target.variant));
    const startLinks = groups[0]?.links ?? [];
    const { map } = model;
    const onMap = model.view === 'map' && !compare;
    const open = openTile(model);
    const iconButton = (id: string, label: string, node: IconNode, message: Message) => tip({ h, model }, id, label, tooltip =>
      tooltip.trigger(h.button.class('icon-button').attrs({ type: 'button', 'aria-label': label })).on('click', message).children(icon(h, node, { size: 16 })));

    return h.div.class('board').attr('data-view', onMap ? 'map' : 'compare').children(
      h.header.class('board-bar').children(
        h.a.attr('href', '../').children('Workspace'), h.h1('Review board'),
        iconChoices({ h, model }, {
          id: 'view', label: 'View', value: onMap ? 'map' : 'compare', choices: [...viewChoices],
          choose: value => Message.ViewChosen({ view: value === 'map' ? 'map' : 'compare' }),
        }),
        apps.length > 1 && h.label('App', h.select.value(app).on('change', ({ value }) => Message.AppChanged({ app: value }))
          .children(apps.map(entry => h.option(entry.name)))),
        !onMap && h.fieldset.key('variants').children(
          h.legend('Variants'),
          appFor(app).groups.map(group => h.label.key(group.id).children(
            h.input.attr('type', 'checkbox').checked(variants.includes(group.id))
              .on('change', ({ checked }) => Message.VariantToggled({ id: group.id, enabled: checked })),
            group.name,
          )),
        ),
        iconChoices({ h, model }, {
          id: 'preview-width', label: 'Preview width', value: String(width), choices: widthChoices,
          choose: value => {
            const choice = widthChoices.find(choice => choice.value === value);
            return choice ? Message.WidthChanged({ width: choice.width }) : undefined;
          },
        }),
        !onMap && h.label.key('start').children('Start from', h.select.value('').on('change', ({ value }) => Message.StartedPreview({ url: value })).children(
          h.option.attr('value', '').children('Choose a preview…'),
          startLinks.map(link => h.option.attr('value', link.href).children(link.label)),
        )),
        !onMap && h.button.key('pick').attrs({
          type: 'button', 'aria-pressed': picking ? 'true' : 'false',
          'aria-keyshortcuts': 'Meta+Shift+C Control+Shift+C', title: 'Select element (⌘⇧C or Ctrl+Shift+C). Escape ends it.',
        }).disabled(compare !== null).on('click', Message.PickingToggled())
          .children(picking ? 'Selecting… click an element' : 'Select element'),
        onMap && h.div.key('zoom').class('choices').attrs({ role: 'group', 'aria-label': 'Zoom' }).children(
          iconButton('zoom:out', 'Zoom out (-)', ZoomOut, Message.Zoomed({ factor: 0.8 })),
          h.button.class('zoom').attrs({ type: 'button', title: 'Zoom to 100% (0)' }).on('click', Message.ZoomReset())
            .children(`${Math.round((map.camera?.zoom ?? 1) * scaleOf(width) * 100)}%`),
          iconButton('zoom:in', 'Zoom in (+)', ZoomIn, Message.Zoomed({ factor: 1.25 })),
          iconButton('zoom:all', 'Fit all (1)', Maximize, Message.FitAll()),
        ),
      ),
      h.div.class('board-line').children(
        open && h.div.key('page').ref(pageTools).class('page-tools').attrs({ role: 'group', tabindex: '-1', 'aria-label': `${open.app}, ${open.variant}: ${open.label}` }).children(
          h.strong(`${open.variant} · ${open.label}`),
          open.id !== null && iconChoices({ h, model }, {
            id: 'page-mode', label: 'Page mode', value: map.play ? 'play' : 'select', choices: [...modeChoices],
            choose: value => Message.PlayChosen({ play: value === 'play' }),
          }),
          h.div.class('choices').children(
            h.a.class('icon-button').attrs({
              href: open.id === null ? new URL(open.href, h.props.base).href
                : frameUrl(h.props.base, appFor(open.app).groups.find(group => group.id === open.id)!.entry, scenario, path),
              target: '_blank', rel: 'noreferrer', 'aria-label': 'Open in tab', title: 'Open in tab',
            }).children(icon(h, ExternalLink, { size: 16 })),
            iconButton('page:close', 'Close page (Escape)', X, Message.TileClosed()),
          ),
        ),
        h.p.class('board-state').attr('role', 'status').children(
          onMap && !open && 'Choose a page to open it.',
          onMap && open?.id === null && 'This page has no variant.',
          (!onMap || open?.id) && h.code(path), (!onMap || open?.id) && scenario && [' · scenario ', h.code(scenario)],
          !onMap && focus.length < groups.length && ` · focus: ${focusNames.join(', ')}`,
        ),
      ),
      h.div.class('board-body').children(
        onMap ? mapView(h, model, h.props.base) : h.div.key('frames').class('frames').onMount(measure().pipe(Mount.map(width => Message.Resized({ width })))).children(
          compare ? comparePanes(h, model, compare, h.props.base) : variantFrames(h, model, h.props.base),
        ),
        h.aside.class('panel').attr('aria-label', 'Review panel').children(
          designSwitch(h, model),
          model.inspector === 'layered' ? layeredInspector(h, model, variantName)
            : selected ? inspector(h, model, selected, variantName)
            : onMap ? h.p(!open ? 'Open a page on the map to edit it.' : open.id === null ? 'The board cannot edit this page.'
              : map.play ? 'Choose Select elements to edit this page.' : 'Click any element on the page. Use the breadcrumb to select a parent element.')
            : h.p('Choose ', h.strong('Select element'), ', then click any element in a preview. Use the breadcrumb to select a parent element.'),
          changesView(h, model),
        ),
      ),
    );
  },
});

const url = new URL(window.location.href);
void launchApplication(BrowserHost.mount(ReviewBoard, {
  base: url.origin + '/', initial: readBoard(url), changes: loadChanges(), openedCommit: readReviewCommit(document),
}, applicationRoot()).pipe(Layer.provide(QueueCommand.layer)), import.meta.hot);

if (import.meta.hot) {
  import.meta.hot.accept();
  // The dev server sends this event after each queue change. The board subscribes to the document event.
  import.meta.hot.on(queueChangedEvent, () => document.dispatchEvent(new CustomEvent(queueChangedEvent)));
}
