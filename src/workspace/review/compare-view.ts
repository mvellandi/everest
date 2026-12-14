// The board's Compare view: one route, its variants side by side, or the two panes of an agent batch.
import type { Html } from 'effect/ui/html';
import { ExternalLink, X } from 'lucide';
import { icon } from '../../ui/icon';
import { Message } from './board-message';
import { activeGroups, appFor, focusFor, frameUrl, routeFocus, targetsOf, type Board } from './board-state';
import { changesCss, textDrafts } from './change-set';
import { tip } from './controls/controls';
import { heightOf } from './map/map-state';
import { PreviewFrame, viewConfig, type FrameConfig } from './preview-frame';
import { selectorFor } from './selection';

function openInTab(h: Html.H<Message>, href: string, name: string) {
  return h.a.attrs({ href, target: '_blank', rel: 'noreferrer', 'aria-label': `Open in tab: ${name}`, title: `Open ${name} in a new tab` })
    .children(icon(h, ExternalLink, { size: 15 }));
}

function sizeOf(model: Board, columns: number) {
  const { width, columnWidth } = model;
  const available = columnWidth ? (columnWidth - (columns - 1) * 16) / columns : width;
  return { height: heightOf(width), scale: Math.min(1, Math.max(0, available / width)) };
}

/** The configuration of a live preview of one of the app's variants, with its drafts, selection, and links. */
export function variantConfig(model: Board, id: string, options: { path: string | null; focused: boolean; picking: boolean }): typeof FrameConfig.Type {
  const { app, selected, request, scope } = model;
  // A multi-selection has several targets in one variant. The outline shows all of them in the scope.
  const targets = targetsOf(model).filter(entry => entry.variant === id);
  const target = targets[0];
  const targetSelector = target ? [...new Set(targets.map(entry => selectorFor(entry.identity, scope.instances)))].join(', ') : null;
  return {
    path: options.path,
    // Submitted drafts stay visible until their request closes: the frames show the intended design.
    css: model.showChanges ? changesCss(model.changes.filter(change => change.app === app && change.variant === id)) : '',
    texts: model.showChanges ? textDrafts(model.changes, app, id) : [],
    picking: options.picking && options.focused,
    link: options.focused && selected !== null && selected.variant !== id && !model.added.length ? {
      selector: targetSelector ?? selectorFor(selected.identity, scope.instances), text: selected.ownText,
      linked: Boolean(target), add: model.linkAll ? model.linkToken : null, token: model.linkToken,
    } : null,
    selected: targetSelector,
    element: target ? selectorFor(target.identity, 'one') : null,
    added: targets.slice(1).map(entry => selectorFor(entry.identity, 'one')),
    selectedAdditional: Boolean(target && target.variant !== selected?.variant),
    selectedPath: target?.path ?? null,
    forced: targetSelector && scope.interaction !== 'base' ? { selector: targetSelector, interaction: scope.interaction } : null,
    request: request?.variant === id ? request : null,
    // Only a variant with its own folder can save styles (manifest `source`).
    saves: !appFor(app).groups.find(group => group.id === id)?.source ? [] : model.changes.filter(change =>
      change.app === app && change.variant === id && change.style && change.element.rule).map(change => ({
      id: change.id, variant: id, path: change.path, selector: change.element.selector, rule: change.element.rule,
      media: change.scope.media, interaction: change.scope.interaction, property: change.style!.property, value: change.style!.after,
    })),
    // Note pins show only on closed Map tiles.
    pins: [],
  };
}

/** The current route in each chosen variant. A variant without the route or its record waits on standby. */
export function variantFrames(h: Html.H<Message>, model: Board, base: string) {
  const { width, path, scenario, lastShared, selected } = model;
  const groups = activeGroups(model);
  const routed = routeFocus(groups, path, model.lead);
  const focus = focusFor(model, groups);
  const focusNames = groups.filter(group => focus.includes(group.id)).map(group => group.name);
  const { height, scale } = sizeOf(model, Math.max(groups.length, 1));
  const targets = targetsOf(model);
  return groups.map(group => {
    const focused = focus.includes(group.id);
    const hasRoute = routed.includes(group.id);
    const src = frameUrl(base, group.entry, scenario, hasRoute ? path : lastShared);
    const returnPath = lastShared !== path ? lastShared : '/';
    const target = targets.find(entry => entry.variant === group.id);
    const linkable = focused && selected !== null && selected.variant !== group.id && !model.added.length;
    const tag = !focused ? ' · standby' : target ? (target.variant === selected?.variant ? ' · selected' : ' · selected · additional')
      : linkable ? (model.unlinkable.includes(group.id) ? ' · no matching element' : ' · click to select here too') : '';
    return h.figure.key(group.id).class('frame').children(
      h.figcaption(
        h.strong(group.name, tag && h.span.class('standby-tag').children(tag)),
        openInTab(h, src, group.name),
      ),
      h.div.class('frame-viewport').style({ width: `${width * scale}px`, height: `${height * scale}px` }).children(
        PreviewFrame(h, {
          // No commit in the key: a commit reaches the frame through hot updates, without a remount.
          key: `${group.id}:${width}:${scenario}`,
          props: {
            title: `${group.name} at ${width} px`, src, width, height, scale, inert: !focused,
            config: variantConfig(model, group.id, { path: hasRoute ? path : null, focused, picking: model.picking }),
          },
          onEmit: event => Message.Frame({ tile: null, variant: group.id, event }),
        }),
        !focused && h.div.class('standby').attrs({ role: 'note', 'aria-label': `${group.name} standby` }).children(
          h.strong(hasRoute ? `${group.name} has no record for this page.` : `${group.name} has no page for this route.`),
          h.p(h.code(path.split('?')[0]),
            ` ${hasRoute ? 'has content' : 'exists'} only in ${focusNames.join(' and ')}. Navigation, selection, and changes apply there until you return to a shared page.`,
          ),
          h.button.attr('type', 'button').on('click', Message.WentTo({ path: returnPath }))
            .children('Return all variants to ', h.code(returnPath)),
        ),
      ),
    );
  });
}

type Compare = NonNullable<Board['compare']>;

/**
 * The accepted base and the batch's candidate of one variant, side by side, both with the open edits. Each pane has its own
 * source: the board's dev server, and the candidate's dev server behind `compare.path`. Navigation in either pane
 * moves the board's path, so both panes show the same page.
 */
export function comparePanes(h: Html.H<Message>, model: Board, compare: Compare, origin: string) {
  const { width } = model;
  const { height, scale } = sizeOf(model, 2);
  const groups = appFor(model.app).groups;
  const group = groups.find(entry => entry.id === compare.variant) ?? groups[0];
  const path = !group.routeAt || group.routeAt(model.path) !== undefined ? model.path : '/';
  // Both panes show the open edits, so the only difference between them is the agent's change.
  const config = {
    ...viewConfig, path, css: changesCss(model.changes.filter(change => change.app === model.app && change.variant === group.id)),
    texts: textDrafts(model.changes, model.app, group.id),
  };
  const pane = (side: 'base' | 'candidate', label: string, base: string | null, commit: string | null) => {
    const src = base && frameUrl(base, group.entry, model.scenario, path);
    return h.figure.key(side).class('frame').children(
      h.figcaption(
        h.strong(group.name, h.span.class('standby-tag').children(' · ' + label)),
        src && openInTab(h, src, `${group.name} ${label}`),
      ),
      h.div.class('frame-viewport').style({ width: `${width * scale}px`, height: `${height * scale}px` }).children(
        src ? PreviewFrame(h, {
          key: `${side}:${group.id}:${width}:${model.scenario}:${commit ?? ''}`,
          props: { title: `${group.name} ${label} at ${width} px`, src, width, height, scale, inert: false, config },
          onEmit: event => Message.CompareFrame({ variant: group.id, event }),
        }) : h.p.class('compare-status').attr('role', 'status').children(compare.error ?? 'Starting the candidate preview…'),
      ),
    );
  };
  return [
    h.div.class('compare-bar').attrs({ role: 'group', 'aria-label': 'Compare' }).children(
      h.label('Variant', h.select.value(group.id).on('change', ({ value }) => Message.CompareVariantChosen({ variant: value }))
        .children(groups.map(entry => h.option.attr('value', entry.id).children(entry.name)))),
      tip({ h, model }, 'compare:close', 'Close comparison', tooltip => tooltip.trigger(h.button.class('icon-button').attrs({
        type: 'button', 'aria-label': 'Close comparison',
      })).on('click', Message.CompareClosed()).children(icon(h, X, { size: 16 }))),
    ),
    pane('base', 'previous', origin, model.viewedCommit),
    pane('candidate', 'current', compare.path && origin + compare.path.slice(1), compare.candidate),
  ];
}
