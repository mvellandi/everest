// The layered inspector is a design exercise. It starts from an empty panel and adds one section per
// layer. Select a layer with the board URL parameter `layer`. The sections use icon-first controls
// from ../../controls/controls.ts and show only the sections that apply to the selected element.
import { Html } from 'effect/ui/html';
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, ALargeSmall, ArrowDown, ArrowRight, ArrowUpDown,
  BetweenHorizontalStart, BetweenVerticalStart, Bold, Boxes, Droplet, FoldHorizontal, FoldVertical, Italic, LayoutGrid,
  LetterText, Maximize, Monitor, MousePointer2, MousePointer2Off, MousePointerClick, MoveHorizontal, ScanLine, PanelLeftRightDashed, PanelTopBottomDashed, Ruler, Smartphone, Square,
  SquareDashed, SquareMousePointer, SquareRoundCorner, Strikethrough, Tablet, Underline, UnfoldHorizontal, UnfoldVertical, Weight, WrapText, AlignHorizontalSpaceBetween,
} from 'lucide';
import { icon } from '../../../../ui/icon';
import { interactionsOf, type Board } from '../../board-state';
import { Message } from '../../board-message';
import { Interaction, interactionLabel, mediaOptions } from '../../change-set';
import { selectorFor } from '../../selection';
import { textField } from '../../text-field';
import { variantChoice } from '../../variant-choice';
import {
  alignmentMatrix, colorInput, iconChoices, set, iconToggle, numberInput, optionalSection, read, resetAction, tip,
  type Ctx,
} from '../../controls/controls';
import {
  alignmentOf, alignmentStyles, colorOf, distributeProperty, flowOf, flowStyles, hasLine, isBold, isItalic, normalize, pixels, px,
  sizeModeOf, sizeStyles, toggleBold, toggleLine, transparent, type Flow, type SizeMode,
} from '../../controls/css';
import './layered.css';

const widthIcons = [MoveHorizontal, Smartphone, Tablet, Monitor];
const stateIcons = { base: MousePointer2Off, hover: MousePointer2, focus: ScanLine, pressed: MousePointerClick };

function targetLayer(c: Ctx, variantName: string) {
  const { h, model, selected } = c;
  const { identity } = selected;
  const { scope } = model;
  const count = scope.instances === 'all' ? selected.matchingCount : 1;
  const selectedSelector = selectorFor(identity, 'one');
  return h.section.class('group target').attr('aria-label', 'Target').children(
    h.p.class('summary').children(
      h.strong(identity.label),
      tip(c, 'target:count', `${count} ${count === 1 ? 'element' : 'elements'} in ${variantName}`, tooltip =>
        tooltip.trigger(h.button.class('count').attrs({ type: 'button', 'aria-label': `${count} ${count === 1 ? 'element' : 'elements'} in ${variantName}` }))
          .children(String(count))),
    ),
    h.nav.class('crumbs').attr('aria-label', 'Element path').children(
      selected.crumbs.map(crumb => h.button.key(crumb.selector).attrs({
        type: 'button', 'aria-current': crumb.selector === selectedSelector ? 'true' : undefined,
      }).on('click', Message.ChoseAncestor({ selector: crumb.selector })).children(crumb.label)),
    ),
    componentState(c),
    textField(c),
    h.div.class('row').children(
      variantChoice(c),
      identity.reviewKey && iconChoices(c, {
        id: 'instances', label: 'Elements', value: scope.instances,
        choices: [
          { value: 'one', label: 'This element only', icon: Square },
          { value: 'all', label: `Every ${identity.reviewId}`, icon: Boxes },
        ],
        choose: value => Message.ScopeChanged({ scope: { ...scope, instances: value === 'all' ? 'all' : 'one' } }),
      }),
      iconChoices(c, {
        id: 'widths', label: 'Widths', value: scope.media,
        choices: mediaOptions.map((option, index) => ({ value: option.value, label: option.label, icon: widthIcons[index] })),
        choose: value => Message.ScopeChanged({ scope: { ...scope, media: value } }),
      }),
      selected.states.length > 0 && iconChoices(c, {
        id: 'interaction', label: 'State', value: scope.interaction,
        choices: interactionsOf(selected).map(state => ({ value: state, label: interactionLabel(state), icon: stateIcons[state] })),
        choose: value => Message.ScopeChanged({ scope: { ...scope, interaction: Interaction.literals.find(state => state === value) ?? 'base' } }),
      }),
    ),
  );
}

/** The component state that shows the element: a declared state, or a warning when none is declared. */
function componentState(c: Ctx) {
  const { h, selected } = c;
  if (selected.action) return h.p.class('component-state').children('Shows in ', h.strong(selected.action.label));
  if (!selected.context) return null;
  return h.p.class('component-state missing').attr('role', 'note').children(
    `Shows in the ${selected.context.tab} tab of ${selected.context.list}. No declared state opens it, so an agent cannot reproduce a change here.`,
  );
}

function layoutLayer(c: Ctx) {
  const { h } = c;
  const display = read(c, 'display');
  const direction = read(c, 'flex-direction');
  const flow = flowOf(display.value, direction.value);
  const values = Object.fromEntries(['align-items', 'justify-content', 'justify-items'].map(property => [property, read(c, property).value]));
  const distribute = distributeProperty(flow);
  const spaced = distribute ? normalize(values[distribute]) === 'space-between' : false;
  const gap = read(c, 'gap');
  const wrap = read(c, 'flex-wrap');
  return h.section.class('group').attr('aria-label', 'Layout').children(
    h.header(h.h3('Layout'), resetAction(c, ['display', 'flex-direction', 'flex-wrap', 'align-items', 'justify-content', 'justify-items', 'gap', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left'], 'layout')),
    h.div.class('row').children(
      iconChoices(c, {
        id: 'flow', label: 'Flow', value: display.mixed || direction.mixed ? null : flow,
        choices: [
          { value: 'block', label: 'No layout', icon: SquareDashed },
          { value: 'vertical', label: 'Vertical', icon: ArrowDown },
          { value: 'horizontal', label: 'Horizontal', icon: ArrowRight },
          { value: 'grid', label: 'Grid', icon: LayoutGrid },
        ],
        choose: value => set(flowStyles(value as Flow)),
      }),
      iconToggle(c, {
        id: 'wrap', label: 'Wrap', icon: WrapText, pressed: wrap.value === 'wrap', disabled: flow !== 'horizontal' && flow !== 'vertical',
        styles: [{ property: 'flex-wrap', value: wrap.value === 'wrap' ? 'nowrap' : 'wrap' }],
      }),
    ),
    h.div.class('row align').children(
      alignmentMatrix(c, {
        value: alignmentOf(flow, values), disabled: flow === 'block',
        styles: (x, y) => alignmentStyles(flow, x, y),
      }),
      h.div.class('stack').children(
        h.div.class('row').children(
          numberInput(c, {
            id: 'gap', label: 'Gap', icon: flow === 'vertical' ? BetweenHorizontalStart : BetweenVerticalStart,
            value: pixels(gap.value) ?? 0, mixed: gap.mixed, min: 0, unit: 'px', disabled: flow === 'block',
            styles: value => [{ property: 'gap', value: px(value) }],
          }),
          distribute && iconToggle(c, {
            id: 'space-between', label: 'Space between', icon: AlignHorizontalSpaceBetween, pressed: spaced,
            styles: [{ property: distribute, value: spaced ? 'start' : 'space-between' }],
          }),
        ),
        paddingInputs(c),
      ),
    ),
  );
}

function paddingInputs(c: Ctx) {
  const { h } = c;
  const side = (property: string) => read(c, property);
  const top = side('padding-top'), bottom = side('padding-bottom'), left = side('padding-left'), right = side('padding-right');
  const pair = (id: string, label: string, iconNode: typeof PanelTopBottomDashed, a: ReturnType<typeof side>, b: ReturnType<typeof side>, properties: string[]) => numberInput(c, {
    id, label, icon: iconNode, value: pixels(a.value) ?? 0, mixed: a.mixed || b.mixed || a.value !== b.value, min: 0, unit: 'px',
    styles: value => properties.map(property => ({ property, value: px(value) })),
  });
  return h.div.class('row').children(
    pair('padding-y', 'Vertical padding', PanelTopBottomDashed, top, bottom, ['padding-top', 'padding-bottom']),
    pair('padding-x', 'Horizontal padding', PanelLeftRightDashed, left, right, ['padding-left', 'padding-right']),
  );
}

function sizeLayer(c: Ctx) {
  const { h, selected } = c;
  const grow = read(c, 'flex-grow');
  const axisRow = (axis: 'width' | 'height') => {
    const value = read(c, axis);
    const mode = sizeModeOf(value.value, grow.value, axis, selected.parent);
    const current = pixels(value.before) ?? 0;
    const horizontal = axis === 'width';
    return h.div.class('row').children(
      numberInput(c, {
        id: axis, label: horizontal ? 'Width' : 'Height', icon: horizontal ? MoveHorizontal : ArrowUpDown,
        value: pixels(value.value) ?? current, mixed: value.mixed, min: 0, unit: 'px', disabled: mode !== 'fixed',
        styles: next => sizeStyles(axis, 'fixed', next, selected.parent),
      }),
      iconChoices(c, {
        id: `${axis}-mode`, label: `${horizontal ? 'Width' : 'Height'} mode`, value: mode,
        choices: [
          { value: 'fixed', label: 'Fixed', icon: Ruler },
          { value: 'hug', label: 'Hug contents', icon: horizontal ? FoldHorizontal : FoldVertical },
          { value: 'fill', label: 'Fill container', icon: horizontal ? UnfoldHorizontal : UnfoldVertical },
        ],
        choose: next => set(sizeStyles(axis, next as SizeMode, current, selected.parent)),
      }),
    );
  };
  return h.section.class('group').attr('aria-label', 'Size').children(
    h.header(h.h3('Size'), resetAction(c, ['width', 'height', 'flex-grow'], 'size')),
    axisRow('width'),
    axisRow('height'),
  );
}

function appearanceLayer(c: Ctx) {
  const { h } = c;
  const opacity = read(c, 'opacity');
  const radius = read(c, 'border-radius');
  const fill = read(c, 'background-color');
  const borderStyle = read(c, 'border-style');
  const borderWidth = read(c, 'border-width');
  const borderColor = read(c, 'border-color');
  const hasFill = fill.mixed || !transparent(fill.value);
  const hasBorder = borderStyle.mixed || (normalize(borderStyle.value) !== 'none' && (pixels(borderWidth.value) ?? 0) > 0);
  return [
    h.section.class('group').attr('aria-label', 'Appearance').children(
      h.header(h.h3('Appearance'), resetAction(c, ['opacity', 'border-radius'], 'appearance')),
      h.div.class('row').children(
        numberInput(c, {
          id: 'opacity', label: 'Opacity', icon: Droplet, value: Math.round((Number.parseFloat(opacity.value) || 0) * 100),
          mixed: opacity.mixed, min: 0, max: 100, unit: '%', styles: value => [{ property: 'opacity', value: String(value / 100) }],
        }),
        numberInput(c, {
          id: 'radius', label: 'Corner radius', icon: SquareRoundCorner, value: pixels(radius.value) ?? 0,
          mixed: radius.mixed, min: 0, unit: 'px', styles: value => [{ property: 'border-radius', value: px(value) }],
        }),
      ),
    ),
    optionalSection(c, {
      id: 'fill', title: 'Fill', present: hasFill,
      add: [{ property: 'background-color', value: '#ffffff' }],
      remove: [{ property: 'background-color', value: 'transparent' }],
      children: () => colorInput(c, { id: 'fill', label: 'Fill color', property: 'background-color' }),
    }),
    optionalSection(c, {
      id: 'border', title: 'Border', present: hasBorder,
      add: [{ property: 'border-style', value: 'solid' }, { property: 'border-width', value: '1px' }],
      remove: [{ property: 'border-style', value: 'none' }],
      children: () => h.div.class('row').children(
        colorInput(c, { id: 'border', label: 'Border color', property: 'border-color' }),
        numberInput(c, {
          id: 'border-width', label: 'Border width', icon: Square, value: pixels(borderWidth.value) ?? 0,
          mixed: borderWidth.mixed, min: 0, unit: 'px', styles: value => [{ property: 'border-width', value: px(value) }],
        }),
      ),
    }),
    c.model.scope.interaction === 'focus' && outlineSection(c),
  ];
}

// The focus ring. It appears in the Focus state only, where an outline is the usual focus indicator.
function outlineSection(c: Ctx) {
  const { h } = c;
  const style = read(c, 'outline-style');
  const width = read(c, 'outline-width');
  const color = read(c, 'outline-color');
  const offset = read(c, 'outline-offset');
  const present = style.mixed || (normalize(style.value) !== 'none' && (pixels(width.value) ?? 0) > 0);
  return optionalSection(c, {
    id: 'outline', title: 'Focus ring', present,
    add: [{ property: 'outline-style', value: 'solid' }, { property: 'outline-width', value: '2px' }],
    remove: [{ property: 'outline-style', value: 'none' }],
    children: () => [
      h.div.class('row').children(
        colorInput(c, { id: 'outline', label: 'Focus ring color', property: 'outline-color' }),
        numberInput(c, {
          id: 'outline-width', label: 'Focus ring width', icon: Square, value: pixels(width.value) ?? 0,
          mixed: width.mixed, min: 0, unit: 'px', styles: value => [{ property: 'outline-width', value: px(value) }],
        }),
      ),
      h.div.class('row').children(
        numberInput(c, {
          id: 'outline-offset', label: 'Focus ring offset', icon: Maximize, value: pixels(offset.value) ?? 0,
          mixed: offset.mixed, unit: 'px', styles: value => [{ property: 'outline-offset', value: px(value) }],
        }),
      ),
    ],
  });
}

function textLayer(c: Ctx) {
  const { h } = c;
  const size = read(c, 'font-size');
  const weight = read(c, 'font-weight');
  const lineHeight = read(c, 'line-height');
  const spacing = read(c, 'letter-spacing');
  const color = read(c, 'color');
  const align = read(c, 'text-align');
  const style = read(c, 'font-style');
  const decoration = read(c, 'text-decoration-line');
  return h.section.class('group').attr('aria-label', 'Text').children(
    h.header(h.h3('Text'), resetAction(c, ['font-size', 'font-weight', 'font-style', 'text-decoration-line', 'line-height', 'letter-spacing', 'color', 'text-align'], 'text')),
    h.div.class('row').children(
      numberInput(c, {
        id: 'font-size', label: 'Font size', icon: ALargeSmall, value: pixels(size.value), mixed: size.mixed, min: 1, unit: 'px',
        styles: value => [{ property: 'font-size', value: px(value) }],
      }),
      numberInput(c, {
        id: 'font-weight', label: 'Font weight', icon: Weight, value: Number(weight.value) || 400, mixed: weight.mixed,
        min: 100, max: 900, step: 100, styles: value => [{ property: 'font-weight', value: String(value) }],
      }),
    ),
    h.div.class('row').children(
      numberInput(c, {
        id: 'line-height', label: 'Line height', icon: ArrowUpDown, value: pixels(lineHeight.value), mixed: lineHeight.mixed,
        min: 0, unit: 'px', styles: value => [{ property: 'line-height', value: px(value) }],
      }),
      numberInput(c, {
        id: 'letter-spacing', label: 'Letter spacing', icon: LetterText, value: pixels(spacing.value) ?? 0, mixed: spacing.mixed,
        step: 0.1, unit: 'px', styles: value => [{ property: 'letter-spacing', value: px(value) }],
      }),
    ),
    h.div.class('row').attrs({ role: 'group', 'aria-label': 'Text style' }).children(
      iconToggle(c, {
        id: 'bold', label: 'Bold', icon: Bold, pressed: weight.mixed ? 'mixed' : isBold(weight.value),
        styles: [{ property: 'font-weight', value: toggleBold(weight.value, weight.before) }],
      }),
      iconToggle(c, {
        id: 'italic', label: 'Italic', icon: Italic, pressed: style.mixed ? 'mixed' : isItalic(style.value),
        styles: [{ property: 'font-style', value: isItalic(style.value) ? 'normal' : 'italic' }],
      }),
      iconToggle(c, {
        id: 'underline', label: 'Underline', icon: Underline, pressed: decoration.mixed ? 'mixed' : hasLine(decoration.value, 'underline'),
        styles: [{ property: 'text-decoration-line', value: toggleLine(decoration.value, 'underline') }],
      }),
      iconToggle(c, {
        id: 'strikethrough', label: 'Strikethrough', icon: Strikethrough, pressed: decoration.mixed ? 'mixed' : hasLine(decoration.value, 'line-through'),
        styles: [{ property: 'text-decoration-line', value: toggleLine(decoration.value, 'line-through') }],
      }),
    ),
    h.div.class('row').children(
      colorInput(c, { id: 'color', label: 'Text color', property: 'color' }),
      iconChoices(c, {
        id: 'text-align', label: 'Text alignment', value: align.mixed ? null : normalize(align.value),
        choices: [
          { value: 'start', label: 'Align left', icon: AlignLeft },
          { value: 'center', label: 'Align center', icon: AlignCenter },
          { value: 'end', label: 'Align right', icon: AlignRight },
          { value: 'justify', label: 'Justify', icon: AlignJustify },
        ],
        choose: value => set([{ property: 'text-align', value }]),
      }),
    ),
  );
}

const detailProperties = [
  'display', 'flex-direction', 'flex-wrap', 'align-items', 'justify-content', 'justify-items', 'gap',
  'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'width', 'height', 'flex-grow',
  'opacity', 'border-radius', 'background-color', 'border-style', 'border-width', 'border-color',
  'font-size', 'font-weight', 'font-style', 'text-decoration-line', 'line-height', 'letter-spacing', 'color', 'text-align',
  'outline-style', 'outline-width', 'outline-color', 'outline-offset',
];

function detailsLayer(c: Ctx) {
  const { h, model, selected } = c;
  const { routeId, viewport, source, state } = selected;
  return h.section.class('group details').attr('aria-label', 'Note and details').children(
    h.textarea.attrs({ rows: '2', 'aria-label': 'Note', placeholder: 'Note' }).value(model.note)
      .on('input', ({ value }) => Message.NoteEdited({ note: value })),
    h.div.class('row').children(
      h.button.attr('type', 'button').disabled(!model.note.trim()).on('click', Message.NoteSaved()).children('Save note'),
      h.button.attr('type', 'button').disabled(model.queueBusy || !model.queue).on('click', Message.RequestChange()).children('Request change'),
      h.button.attr('type', 'button').on('click', Message.ClearedSelection()).children('Clear selection'),
    ),
    h.details(
      h.summary('CSS and runtime'),
      h.dl(
        detailProperties.filter(property => read(c, property).changed || property in selected.before).map(property => {
          const { before, value, changed } = read(c, property);
          return h.div.key(property).class(changed ? 'changed' : '').children(h.dt(h.code(property)), h.dd(changed ? `${before} → ${value}` : before));
        }),
        h.div(h.dt('Route'), h.dd(routeId ?? '—')),
        h.div(h.dt('Viewport'), h.dd(`${viewport.width} × ${viewport.height}`)),
        h.div(h.dt('Component'), h.dd(source?.component ?? '—', source?.instancePath && h.code(source.instancePath))),
        h.div(h.dt('Log entry'), h.dd(state ? `#${state.seq}` : '—')),
      ),
    ),
  );
}

export function layeredInspector(h: Html.H<Message>, model: Board, variantName: string) {
  const { selected, layer } = model;
  if (layer === 0) return h.section.class('layered-inspector').attrs({ 'aria-label': 'Inspector', 'data-layer': '0' });
  const c = selected ? { h, model, selected } : null;
  return h.section.class('layered-inspector').attrs({ 'aria-label': 'Inspector', 'data-layer': String(layer) }).children(
    c
      ? [
        targetLayer(c, variantName),
        layer >= 2 && layoutLayer(c),
        layer >= 3 && sizeLayer(c),
        ...(layer >= 4 ? appearanceLayer(c) : []),
        layer >= 5 && c.selected.textual && textLayer(c),
        layer >= 6 && detailsLayer(c),
      ]
      : h.p.class('placeholder').children(icon(h, SquareMousePointer, { size: 28, label: 'Select an element in a preview' })),
  );
}
