// Icon-first inspector controls. Each control shows its function with an icon, names it for assistive
// technology with aria-label, and shows the same name in a tooltip. Values come from the selection's
// computed styles and the recorded changes. Edits send PropertyChanged or StylesChanged.
import type { View } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { NumberField, ToggleGroup, Tooltip } from 'effect/ui/kit';
import { Minus, Plus, RotateCcw, type IconNode } from 'lucide';
import { icon } from '../../../ui/icon';
import { findChange, sourceValue, targetsOf, valuesFor, type Board, type Selected } from '../board-state';
import { Message } from '../board-message';
import { normalize, positions, type Position, type Style } from './css';
import { colorValue, resolveColor } from './named-colors';
import { ThemeColorSelect, sharedColors } from './theme-colors';

export interface Ctx { h: Html.H<Message>; model: Board; selected: Selected }
type ControlCtx = Pick<Ctx, 'h' | 'model'>;
export type Child = View.Input<Message>;
type TipParts = Parameters<Parameters<typeof Tooltip<Message>>[1]['view']>[0];

/**
 * A property of one selected variant. `value` is the draft or the measured value, for number fields. `keyword` is the
 * draft or the source's computed value, which keeps `auto` and `fit-content`, for control states. `mixed` is true
 * when its instances differ.
 */
function readTarget(model: Board, target: Selected, property: string) {
  const change = findChange(model, target, model.scope, property);
  const values = valuesFor(target, model.scope);
  const before = values.before[property] ?? '';
  return {
    before,
    value: change?.style?.after ?? before,
    keyword: change?.style?.after ?? sourceValue(values, property),
    changed: Boolean(change),
    mixed: !change && model.scope.instances !== 'one' && (model.scope.instances === 'all' ? values.mixed : values.classMixed).includes(property),
  };
}

/**
 * The value of a property in the first selected variant, and `values`, `keywords` and `befores` with one entry for each
 * variant. It is mixed when the variants or the instances in scope differ, and changed when any variant has a draft.
 */
export function read({ model }: Pick<Ctx, 'model'>, property: string) {
  const targets = targetsOf(model).map(target => readTarget(model, target, property));
  const { before, value, keyword } = targets[0];
  return {
    before,
    value,
    keyword,
    values: targets.map(target => target.value),
    keywords: targets.map(target => target.keyword),
    befores: targets.map(target => target.before),
    changed: targets.some(target => target.changed),
    instancesMixed: targets.some(target => target.mixed),
    mixed: targets.some(target => target.mixed || normalize(target.value) !== normalize(value) || target.keyword !== keyword),
  };
}

export const set = (styles: Style[]) => styles.length === 1 && styles[0].variant === undefined
  ? Message.PropertyChanged({ property: styles[0].property, value: styles[0].value })
  : Message.StylesChanged({ styles });

/** Wraps a trigger with a tooltip whose open state is the board's `hint`. */
export function tip(c: ControlCtx, id: string, label: string, draw: (tooltip: TipParts) => Child, nativeTitle = false) {
  const { h, model } = c;
  return Tooltip(h, {
    key: id,
    props: { open: model.hint === id, sideOffset: 6, delay: 400 },
    onEmit: { RequestedOpen: () => Message.HintOpened({ id }), RequestedClose: () => Message.HintClosed({ id }) },
    view: tooltip => h.span.class('tip').attr('title', nativeTitle ? label : undefined).children(
      draw(tooltip),
      tooltip.positioner(h.div.class('tip-positioner')).children(tooltip.popup(h.div.class('tip-popup')).children(label)),
    ),
  });
}

/** `selection` marks a pressed choice that covers only part of its value, for example some variants of All variants. */
export interface Choice { value: string; label: string; icon: IconNode; selection?: 'this' | 'some' | 'all'; disabled?: boolean; disabledReason?: string }

/**
 * A row of icon buttons with one pressed value. `choose` returns the message for a chosen value.
 * With `reselect`, a click on the pressed button chooses its value again.
 */
export function iconChoices(c: ControlCtx, options: {
  id: string; label: string; value: string | null; choices: Choice[]; choose: (value: string) => Message | undefined; disabled?: boolean;
  reselect?: boolean;
}) {
  const { h } = c;
  const { id, label, value, choices, choose, disabled, reselect } = options;
  return ToggleGroup(h, {
    key: id,
    props: { value: value && choices.some(choice => choice.value === value) ? [value] : [], items: choices.map(choice => ({ value: choice.value, disabled: Boolean(choice.disabled) })), disabled },
    onEmit: ({ value: next }) => next[0] !== undefined ? choose(next[0]) : reselect && value ? choose(value) : undefined,
    view: group => group.root(h.div.class('choices').attr('aria-label', label)).children(
      choices.map(choice => tip(c, `${id}:${choice.value}`, choice.disabledReason ?? choice.label, tooltip => {
        const item = group.item({
          element: tooltip.trigger(h.button.attrs({ 'aria-label': choice.label, 'aria-description': choice.disabledReason, 'data-selection': choice.selection })),
          value: choice.value,
        });
        return (choice.selection === 'some' ? item.attr('aria-pressed', 'mixed') : item)
          .children(icon(h, choice.icon, { size: 16 }));
      }, Boolean(choice.disabledReason))),
    ),
  });
}

/** A single icon toggle, such as wrap or bold. `message` is sent on a click. */
export function iconToggle(c: Ctx, options: { id: string; label: string; icon: IconNode; pressed: boolean | 'mixed'; message: Message }) {
  const { h } = c;
  return tip(c, options.id, options.label, tooltip => tooltip.trigger(h.button.class('icon-button').attrs({
    type: 'button', 'aria-label': options.label, 'aria-pressed': options.pressed === 'mixed' ? 'mixed' : options.pressed ? 'true' : 'false',
  })).on('click', options.message).children(icon(h, options.icon, { size: 16 })));
}

/**
 * An icon button that sends a message, such as add or remove a section. With `disabledReason`, the button is disabled
 * and its tooltip gives the reason.
 */
export function iconAction(c: Ctx, options: { id: string; label: string; icon: IconNode; message: Message; disabledReason?: string | undefined }) {
  const { h } = c;
  const { disabledReason } = options;
  return tip(c, options.id, disabledReason ? `${options.label}: ${disabledReason}` : options.label, tooltip => tooltip.trigger(h.button.class('icon-button').attrs({
    type: 'button', 'aria-label': options.label, 'aria-description': disabledReason,
  }).disabled(Boolean(disabledReason))).on('click', options.message).children(icon(h, options.icon, { size: 16 })), Boolean(disabledReason));
}

export function resetAction(c: Ctx, properties: string[], label: string) {
  const changed = properties.filter(property => read(c, property).changed);
  return changed.length
    ? iconAction(c, { id: `reset:${properties.join('+')}`, label: `Reset ${label}`, icon: RotateCcw, message: Message.StylesReset({ properties: changed }) })
    : null;
}

/** The 3×3 alignment matrix. A cell sets the horizontal and the vertical position together. */
export function alignmentMatrix(c: Ctx, options: {
  value: { x: Position; y: Position } | null; styles: (x: Position, y: Position) => Style[];
}) {
  const { h } = c;
  const cells = positions.flatMap(y => positions.map(x => ({ value: `${x} ${y}`, x, y })));
  const name = (x: Position, y: Position) => `Align ${y === 'center' && x === 'center' ? 'center' : `${{ start: 'top', center: 'middle', end: 'bottom' }[y]} ${{ start: 'left', center: 'center', end: 'right' }[x]}`}`;
  return ToggleGroup(h, {
    key: 'alignment',
    props: {
      value: options.value ? [`${options.value.x} ${options.value.y}`] : [],
      items: cells.map(cell => ({ value: cell.value })),
      loopFocus: true,
    },
    onEmit: ({ value }) => {
      const cell = cells.find(entry => entry.value === value[0]);
      return cell ? set(options.styles(cell.x, cell.y)) : undefined;
    },
    view: group => group.root(h.div.class('matrix').attr('aria-label', 'Alignment')).children(
      cells.map(cell => tip(c, `alignment:${cell.value}`, name(cell.x, cell.y), tooltip => group.item({
        element: tooltip.trigger(h.button.attr('aria-label', name(cell.x, cell.y))),
        value: cell.value,
      }).children(h.span.class('dot')))),
    ),
  });
}

/**
 * A number with an icon that drags the value, stepper keys, and a unit. Mixed shows an empty field. `placeholder`
 * shows a value that is not one number, such as `None`. `clear` is the result of an emptied field; without it, the value stays.
 */
export function numberInput(c: Ctx, options: {
  id: string; label: string; icon: IconNode; value: number | null; mixed?: boolean; unit?: string;
  min?: number | undefined; max?: number; step?: number; styles: (value: number) => Style[]; disabled?: boolean;
  placeholder?: string | undefined; clear?: Style[];
}) {
  const { h } = c;
  const field = `inspect-${options.id}`;
  // The board's tooltip names the field. Its trigger is the scrub icon, a button that only the pointer reaches:
  // the input carries the same name for the keyboard and assistive technology.
  return tip(c, `number:${options.id}`, options.label, tooltip => NumberField(h, {
    key: options.id,
    props: {
      value: options.mixed ? null : options.value, min: options.min, max: options.max, step: options.step ?? 1,
      largeStep: (options.step ?? 1) * 10, locale: 'en-US', disabled: options.disabled,
      format: { maximumFractionDigits: 2, useGrouping: false },
    },
    onEmit: {
      Updated: ({ value }) => value !== null ? set(options.styles(value)) : options.clear && set(options.clear),
      Committed: () => undefined,
    },
    view: number => number.root(h.div.class('number')).children(
      number.scrubArea({ element: tooltip.trigger(h.button.class('scrub').attrs({ type: 'button', tabindex: '-1', 'aria-hidden': 'true' })) })
        .children(icon(h, options.icon, { size: 14 }), number.scrubAreaCursor(h.span.class('scrub-cursor'))?.children(icon(h, options.icon, { size: 14 }))),
      number.input(h.input.id(field).attrs({ 'aria-label': options.label, placeholder: options.placeholder ?? (options.mixed ? 'Mixed' : '') })),
      options.unit && !options.mixed && options.value !== null && h.span.class('unit').children(options.unit),
    ),
  }));
}

/** A section with a title and an add or remove action. Without a value it shows only the title and +. */
export function optionalSection(c: Ctx, options: {
  id: string; title: string; present: boolean; add: Style[]; remove: Style[]; children: () => Child;
}) {
  const { h } = c;
  return h.section.class(options.present ? 'group' : 'group unset').attr('aria-label', options.title).children(
    h.header(
      h.h3(options.title),
      options.present
        ? iconAction(c, { id: `${options.id}:remove`, label: `Remove ${options.title.toLowerCase()}`, icon: Minus, message: set(options.remove) })
        : iconAction(c, { id: `${options.id}:add`, label: `Add ${options.title.toLowerCase()}`, icon: Plus, message: set(options.add) }),
    ),
    options.present && options.children(),
  );
}

/** A color swatch that opens the system color picker, the hex value or theme color name, and the theme's colors. */
export function colorInput(c: Ctx, options: { id: string; label: string; property: string }) {
  const { h } = c;
  const { id, label, property } = options;
  const { value, mixed } = read(c, property);
  const colors = sharedColors(c.model);
  const { name, hex } = resolveColor(value, colors);
  return h.span.class('color-field').children(
    h.label.class('color').children(
      h.input.attrs({ type: 'color', 'aria-label': label }).value(hex ?? '#000000')
        .on('input', ({ value }) => set([{ property, value }])),
      h.code(mixed ? 'Mixed' : name ?? hex ?? '—'),
    ),
    colors.length > 0 && ThemeColorSelect(h, {
      key: `theme:${id}`, props: { label: `${label} from the theme`, value: mixed ? null : name, colors },
      onEmit: { Chosen: ({ name }) => set([{ property, value: colorValue(name) }]) },
    }),
  );
}
