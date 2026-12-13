// The inspector: a compact, icon-first panel. It shows only the sections that apply to the selected element.
// Its controls are in controls/controls.ts.
import {
  AlignCenter, AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalSpaceAround, AlignHorizontalSpaceBetween, AlignJustify, AlignLeft, AlignRight, AlignStartHorizontal, AlignStartVertical,
  AlignVerticalSpaceAround, ALargeSmall,
  ArrowDown, ArrowDownToLine, ArrowLeftToLine, ArrowRight, ArrowRightToLine, ArrowUpDown, ArrowUpToLine,
  BetweenHorizontalStart, BetweenVerticalStart, Bold, Boxes, ChevronsRightLeft, CornerLeftUp, Droplet, FoldHorizontal, FoldVertical, Italic, LayoutGrid,
  LetterText, Maximize, Monitor, MousePointer2, MousePointer2Off, MousePointerClick, MoveHorizontal, ScanLine, PanelBottomDashed, PanelLeftDashed,
  PanelLeftRightDashed, PanelRightDashed, PanelTopBottomDashed, PanelTopDashed, RotateCcw, Ruler, Scan, Smartphone, Square,
  SquareDashed, SquareRoundCorner, Strikethrough, Tablet, Tags, Underline, UnfoldHorizontal, UnfoldVertical, Weight, WrapText, type IconNode,
} from 'lucide';
import { icon } from '../../ui/icon';
import { findChange, interactionsOf, sourceValue, targetsOf, valuesFor, type Selected } from './board-state';
import { Message } from './board-message';
import { Interaction, interactionLabel, mediaOptions } from './change-set';
import { editableProperties } from './properties';
import { placeOf, selectorFor, type Instances } from './selection';
import { textField } from './text-field';
import { variantChoice } from './variant-choice';
import {
  alignmentMatrix, colorInput, iconAction, iconChoices, set, iconToggle, numberInput, optionalSection, read, resetAction, tip,
  type Ctx,
} from './controls/controls';
import {
  alignmentOf, alignmentStyles, blockMargins, blockPosition, distributeProperty, flowOf, flowStyles, boldWeight, hasLine, isBold, isItalic, lengths, normalize, pixels, px,
  relativeTo, selfAxes, setLine, sizeModeOf, sizeStyles, transparent, type Flow, type Position, type SizeMode, type Style,
} from './controls/css';
import './inspector.css';

const widthIcons = [MoveHorizontal, Smartphone, Tablet, Monitor];
const stateIcons = { base: MousePointer2Off, hover: MousePointer2, focus: ScanLine, pressed: MousePointerClick };

function targetSection(c: Ctx, variantName: string) {
  const { h, model, selected } = c;
  const { identity } = selected;
  const { scope } = model;
  const count = reachOf(selected, scope.instances);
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
      // A keyed component offers its other instances. Another element offers the elements at its place in similar
      // siblings, and every element of its class on the page when the class reaches more elements.
      (identity.reviewKey || selected.matchingCount > 1 || offersClass(selected))
        && instancesChoice(c, {
          every: identity.reviewKey || selected.matchingCount > 1 ? identity.reviewKey ? `Every ${identity.reviewId}` : 'Every similar element' : null,
          classed: offersClass(selected) ? classLabel([selected]) : null,
        }),
      widthsChoice(c),
      selected.states.length > 0 && iconChoices(c, {
        id: 'interaction', label: 'State', value: scope.interaction,
        choices: interactionsOf(selected).map(state => ({ value: state, label: interactionLabel(state), icon: stateIcons[state] })),
        choose: value => Message.ScopeChanged({ scope: { ...scope, interaction: Interaction.literals.find(state => state === value) ?? 'base' } }),
      }),
    ),
  );
}

/** How many elements a change to the target reaches in the scope. */
const reachOf = (target: Selected, instances: Instances) =>
  instances === 'one' ? 1 : instances === 'all' ? target.matchingCount : target.classCount;

/** The class scope is useful when the element's class reaches more elements than its similar elements do. */
const offersClass = (target: Selected) => target.identity.classed !== null && target.classCount > target.matchingCount;

/** The class scope's name: `Every p.intro on this page`, or a general name for elements of several classes. */
function classLabel(targets: readonly Selected[]) {
  const classes = [...new Set(targets.map(target => target.identity.classed?.split(' ').slice(1).join(' ')).filter(Boolean))];
  return classes.length === 1 ? `Every ${classes[0]} on this page` : 'Every element of the same classes on this page';
}

/** `every` and `classed` name the all scope and the class scope. Null leaves a choice out. */
function instancesChoice(c: Ctx, options: { every: string | null; classed: string | null }) {
  const { scope } = c.model;
  const scopes = ['one', 'all', 'class'] as const;
  return iconChoices(c, {
    id: 'instances', label: 'Elements', value: scope.instances,
    choices: [
      { value: 'one', label: 'This element only', icon: Square },
      ...options.every ? [{ value: 'all', label: options.every, icon: Boxes }] : [],
      ...options.classed ? [{ value: 'class', label: options.classed, icon: Tags }] : [],
    ],
    choose: value => Message.ScopeChanged({ scope: { ...scope, instances: scopes.find(entry => entry === value) ?? 'one' } }),
  });
}

function widthsChoice(c: Ctx) {
  const { scope } = c.model;
  return iconChoices(c, {
    id: 'widths', label: 'Widths', value: scope.media,
    choices: mediaOptions.map((option, index) => ({ value: option.value, label: option.label, icon: widthIcons[index] })),
    choose: value => Message.ScopeChanged({ scope: { ...scope, media: value } }),
  });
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

const tenth = (value: number) => Math.round(value * 10) / 10;

/**
 * A number field's value for a property with one or more lengths: one number, or a list such as `16, 24` when the
 * parts differ. A value that is not in px, such as `50%`, shows as it is. A new number sets every part.
 */
function lengthField({ value, mixed }: ReturnType<typeof read>) {
  if (mixed) return { value: null, mixed };
  const parts = lengths(value);
  if (!parts) return { value: null, mixed, placeholder: value };
  return parts.some(part => part !== parts[0]) ? { value: null, mixed, placeholder: parts.map(tenth).join(', ') } : { value: parts[0], mixed };
}

function layoutSection(c: Ctx) {
  const { h, selected } = c;
  const display = read(c, 'display');
  const direction = read(c, 'flex-direction');
  const flow = flowOf(display.value, direction.value);
  const alignment = ['align-items', 'justify-content', 'justify-items'].map(property => ({ property, ...read(c, property) }));
  const values = Object.fromEntries(alignment.map(({ property, value }) => [property, value]));
  const flowMixed = display.mixed || direction.mixed;
  const distribute = distributeProperty(flow);
  const spaced = distribute ? normalize(values[distribute]) === 'space-between' : false;
  const gap = read(c, 'gap');
  const wrap = read(c, 'flex-wrap');
  // A layout arranges child elements. Without them, the section shows only for an element that already has a layout.
  // A group shows layout when every element is a container.
  if (!everyPicked(c, target => target.hasChildren) && flow === 'block' && !flowMixed) return null;
  return h.section.class('group').attr('aria-label', 'Layout').children(
    h.header(h.h3('Layout'), resetAction(c, ['display', 'flex-direction', 'flex-wrap', 'align-items', 'justify-content', 'justify-items', 'gap'], 'layout')),
    h.div.class('row').children(
      iconChoices(c, {
        id: 'flow', label: 'Flow', value: flowMixed ? null : flow,
        choices: [
          { value: 'block', label: 'No layout', icon: SquareDashed },
          { value: 'vertical', label: 'Vertical', icon: ArrowDown },
          { value: 'horizontal', label: 'Horizontal', icon: ArrowRight },
          { value: 'grid', label: 'Grid', icon: LayoutGrid },
        ],
        choose: value => set(flowStyles(value as Flow)),
      }),
      (flow === 'horizontal' || flow === 'vertical') && iconToggle(c, {
        id: 'wrap', label: 'Wrap', icon: WrapText, pressed: wrap.mixed ? 'mixed' : wrap.value === 'wrap',
        message: set([{ property: 'flex-wrap', value: wrap.value === 'wrap' ? 'nowrap' : 'wrap' }]),
      }),
    ),
    flow !== 'block' && h.div.class('row align').children(
      alignmentMatrix(c, {
        value: flowMixed || alignment.some(({ mixed }) => mixed) ? null : alignmentOf(flow, values),
        styles: (x, y) => alignmentStyles(flow, x, y),
      }),
      h.div.class('stack').children(
        h.div.class('row').children(
          numberInput(c, {
            id: 'gap', label: 'Gap', icon: flow === 'vertical' ? BetweenHorizontalStart : BetweenVerticalStart,
            ...lengthField(gap), min: 0, unit: 'px',
            styles: value => [{ property: 'gap', value: px(value) }],
          }),
          distribute && iconToggle(c, {
            id: 'space-between', label: 'Space between', icon: AlignHorizontalSpaceBetween,
            pressed: alignment.some(({ property, mixed }) => property === distribute && mixed) ? 'mixed' : spaced,
            message: set([{ property: distribute, value: spaced ? 'start' : 'space-between' }]),
          }),
        ),
      ),
    ),
  );
}

const spaces = {
  padding: {
    name: 'padding', min: 0, vertical: PanelTopBottomDashed, horizontal: PanelLeftRightDashed,
    top: PanelTopDashed, bottom: PanelBottomDashed, left: PanelLeftDashed, right: PanelRightDashed,
  },
  margin: {
    name: 'margin', min: undefined, vertical: AlignVerticalSpaceAround, horizontal: AlignHorizontalSpaceAround,
    top: ArrowUpToLine, bottom: ArrowDownToLine, left: ArrowLeftToLine, right: ArrowRightToLine,
  },
} as const;
const sideNames = ['top', 'bottom', 'left', 'right'] as const;

/** One field for each pair of opposite sides, or one for each side. A pair with two values shows both, as `16, 0`. */
function spaceInputs(c: Ctx, space: 'padding' | 'margin') {
  const { h, model } = c;
  const { name, min, ...icons } = spaces[space];
  const title = space === 'padding' ? 'Padding' : 'Margin';
  const expanded = model.sides.includes(space);
  const field = (id: 'vertical' | 'horizontal' | typeof sideNames[number], sides: typeof sideNames[number][]) => {
    const values = sides.map(side => read(c, `${space}-${side}`));
    // An automatic margin takes the free space. It shows as Auto, not as its measured length.
    const entries = values.map(value => value.keyword === 'auto' ? 'Auto' : tenth(pixels(value.value) ?? 0));
    const mixed = values.some(value => value.mixed);
    const uneven = entries.some(entry => entry !== entries[0]);
    const numeric = !entries.includes('Auto');
    const pair = id === 'vertical' || id === 'horizontal';
    return numberInput(c, {
      id: `${space}-${id}`, label: pair ? `${id === 'vertical' ? 'Vertical' : 'Horizontal'} ${name}` : `${title} ${id}`, icon: icons[id],
      value: numeric ? pixels(values[0].value) ?? 0 : null, mixed: mixed || uneven,
      placeholder: mixed ? undefined : uneven ? entries.join(', ') : numeric ? undefined : 'Auto',
      min, unit: 'px', styles: value => sides.map(side => ({ property: `${space}-${side}`, value: px(value) })),
    });
  };
  return h.div.class('row space').children(
    h.div.class('row').children(expanded
      ? sideNames.map(side => field(side, [side]))
      : [field('vertical', ['top', 'bottom']), field('horizontal', ['left', 'right'])]),
    iconToggle(c, { id: `${space}-sides`, label: `Each side of the ${name}`, icon: Scan, pressed: expanded, message: Message.SidesToggled({ space }) }),
  );
}

function spaceSection(c: Ctx) {
  const { h } = c;
  const properties = (['padding', 'margin'] as const).flatMap(space => sideNames.map(side => `${space}-${side}`));
  return h.section.class('group').attr('aria-label', 'Space').children(
    h.header(h.h3('Space'), resetAction(c, properties, 'space')),
    spaceInputs(c, 'padding'),
    spaceInputs(c, 'margin'),
  );
}

const selfChoices = {
  x: { label: 'Horizontal position', choices: [
    { value: 'start', label: 'Left in the parent', icon: AlignStartVertical },
    { value: 'center', label: 'Center in the parent', icon: AlignCenterVertical },
    { value: 'end', label: 'Right in the parent', icon: AlignEndVertical },
  ] },
  y: { label: 'Vertical position', choices: [
    { value: 'start', label: 'Top of the parent', icon: AlignStartHorizontal },
    { value: 'center', label: 'Middle of the parent', icon: AlignCenterHorizontal },
    { value: 'end', label: 'Bottom of the parent', icon: AlignEndHorizontal },
  ] },
};

/** Less than this many pixels of free space counts as none. */
const noRoom = (room: number | null | undefined) => room !== null && room !== undefined && room < 0.5;

/**
 * Aligns an element in its parent. A second flex or grid choice follows the parent again. A choice that cannot move
 * the element is disabled. In a flex parent, the position along the row or column belongs to the parent, so a button
 * selects it.
 */
function parentSection(c: Ctx) {
  const { h, model, selected } = c;
  const targets = targetsOf(model);
  const axes = selfAxes(selected.parent);
  const same = targets.every(target => JSON.stringify(selfAxes(target.parent)) === JSON.stringify(axes));
  const used = (['x', 'y'] as const).flatMap(axis => axes[axis] ? [{ axis, property: axes[axis] }] : []);
  const display = read(c, 'display');
  const blockParent = targets.every(target => target.parent && flowOf(target.parent.display, target.parent.direction) === 'block');
  const supported = ['block', 'flex', 'grid', 'inline-block', 'inline-flex', 'inline-grid'];
  if (!used.length && blockParent && !display.mixed && display.values.every(value => value === display.value) && supported.includes(display.value)) {
    const stuck = targets.every(target => noRoom(target.parent?.room.x));
    // Each variant gets the display and the width that it needs: a block for an inline box, and a content-sized
    // width when it fills the parent. The margins are the same for all.
    const place = (next: Position) => set([
      ...targets.flatMap((target, index): Style[] => [
        ...(display.values[index].startsWith('inline-') ? [{ property: 'display', value: display.values[index].slice('inline-'.length), variant: target.variant }] : []),
        ...(target.parent?.hug ? [{ property: 'width', value: 'fit-content', variant: target.variant }] : []),
      ]),
      ...blockMargins(next),
    ]);
    // Reset removes the margins, and the display and width only when they are what a choice here writes. A width
    // from the Size section stays.
    const resets = targets.flatMap(target => {
      const values = valuesFor(target, model.scope);
      const source = (property: string) => sourceValue(values, property);
      const draft = (property: string, written: (after: string) => boolean): Style[] => {
        const after = findChange(model, target, model.scope, property)?.style?.after;
        return after !== undefined && written(after) ? [{ property, value: source(property), variant: target.variant }] : [];
      };
      return [
        ...draft('margin-left', () => true), ...draft('margin-right', () => true),
        ...draft('display', after => source('display').startsWith('inline-') && after === source('display').slice('inline-'.length)),
        ...draft('width', after => after === 'fit-content'),
      ];
    });
    return h.section.class('group').attr('aria-label', 'In parent').children(
      h.header(h.h3('In parent'), resets.length > 0 && iconAction(c, {
        id: 'reset:block-position', label: 'Reset position in parent', icon: RotateCcw, message: set(resets),
      })),
      h.div.class('row').children(iconChoices(c, {
        id: 'block-x', ...selfChoices.x, value: blockPosition(read(c, 'margin-left').keywords, read(c, 'margin-right').keywords),
        choices: selfChoices.x.choices.map(choice => stuck ? { ...choice, disabled: true, disabledReason: `${choice.label}: the parent has no free width` } : choice),
        choose: next => place(next as Position),
      })),
    );
  }
  if (!used.length || !same) return null;
  const flow = flowOf(selected.parent!.display, selected.parent!.direction);
  const line = flow === 'horizontal' ? 'row' : flow === 'vertical' ? 'column' : null;
  const parentCrumb = selected.crumbs.at(-2);
  return h.section.class('group').attr('aria-label', 'In parent').children(
    h.header(h.h3('In parent'), resetAction(c, used.map(({ property }) => property), 'position in parent')),
    h.div.class('row').children(
      used.map(({ axis, property }) => {
        const { value, mixed } = read(c, property);
        const current = mixed ? null : normalize(value);
        const stuck = targets.every(target => noRoom(target.parent?.room[axis]));
        const reason = `the parent has no free ${axis === 'x' ? 'width' : 'height'}`;
        return iconChoices(c, {
          id: `self-${axis}`, ...selfChoices[axis], value: current, reselect: true,
          choices: selfChoices[axis].choices.map(choice => stuck ? { ...choice, disabled: true, disabledReason: `${choice.label}: ${reason}` } : choice),
          choose: next => set([{ property, value: next === current ? 'auto' : next }]),
        });
      }),
      line && parentCrumb && iconAction(c, {
        id: 'select-parent', label: `Select ${parentCrumb.label} to place this element along the ${line}`, icon: CornerLeftUp,
        message: Message.ChoseAncestor({ selector: parentCrumb.selector }),
      }),
    ),
  );
}

function sizeSection(c: Ctx) {
  const { h, model, selected } = c;
  const targets = targetsOf(model);
  const grow = read(c, 'flex-grow');
  const display = read(c, 'display');
  const alignSelf = read(c, 'align-self');
  const justifySelf = read(c, 'justify-self');
  const maxWidth = read(c, 'max-width');
  const axisRow = (axis: 'width' | 'height') => {
    const value = read(c, axis);
    // Each variant's mode comes from its own layout. Instances that differ, or variants with different modes, show none.
    const modes = targets.map((target, index) => sizeModeOf({
      value: value.keywords[index], grow: grow.keywords[index], display: display.values[index],
      alignSelf: alignSelf.values[index], justifySelf: justifySelf.values[index],
    }, axis, target.parent));
    const instancesMixed = [value, grow, display, alignSelf, justifySelf].some(entry => entry.instancesMixed);
    const mode = !instancesMixed && modes.every(entry => entry === modes[0]) ? modes[0] : null;
    // A px draft shows as written. Otherwise the field shows the size in the preview, with every draft, and Fixed
    // records that size.
    const current = pixels(selected.live[axis]) ?? pixels(value.before) ?? 0;
    const horizontal = axis === 'width';
    return h.div.class('row').children(
      numberInput(c, {
        id: axis, label: horizontal ? 'Width' : 'Height', icon: horizontal ? MoveHorizontal : ArrowUpDown,
        value: (value.value !== value.before ? pixels(value.value) : null) ?? current, mixed: value.mixed, min: 0, unit: 'px', disabled: mode !== 'fixed',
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
      horizontal && numberInput(c, {
        id: 'max-width', label: 'Maximum width', icon: ChevronsRightLeft, value: maxWidth.value.endsWith('px') ? pixels(maxWidth.value) : null,
        mixed: maxWidth.mixed, placeholder: maxWidth.mixed ? undefined : maxWidth.value === 'none' ? 'None' : maxWidth.value, min: 0, unit: 'px',
        styles: value => [{ property: 'max-width', value: px(value) }], clear: [{ property: 'max-width', value: 'none' }],
      }),
    );
  };
  return h.section.class('group').attr('aria-label', 'Size').children(
    h.header(h.h3('Size'), resetAction(c, ['width', 'max-width', 'height', 'flex-grow'], 'size')),
    axisRow('width'),
    axisRow('height'),
  );
}

function appearanceSections(c: Ctx) {
  const { h } = c;
  const opacity = read(c, 'opacity');
  const radius = read(c, 'border-radius');
  const fill = read(c, 'background-color');
  const borderStyle = read(c, 'border-style');
  const borderWidth = read(c, 'border-width');
  const borderColor = read(c, 'border-color');
  const hasFill = fill.mixed || !transparent(fill.value);
  // A border shows when any side has a style and a width.
  const hasBorder = borderStyle.mixed
    || (borderStyle.value.split(' ').some(style => style !== 'none' && style !== 'hidden') && Math.max(0, ...lengths(borderWidth.value) ?? [0]) > 0);
  return [
    h.section.class('group').attr('aria-label', 'Appearance').children(
      h.header(h.h3('Appearance'), resetAction(c, ['opacity', 'border-radius'], 'appearance')),
      h.div.class('row').children(
        numberInput(c, {
          id: 'opacity', label: 'Opacity', icon: Droplet, value: Math.round((Number.parseFloat(opacity.value) || 0) * 100),
          mixed: opacity.mixed, min: 0, max: 100, unit: '%', styles: value => [{ property: 'opacity', value: String(value / 100) }],
        }),
        numberInput(c, {
          id: 'radius', label: 'Corner radius', icon: SquareRoundCorner, ...lengthField(radius), min: 0, unit: 'px', styles: value => [{ property: 'border-radius', value: px(value) }],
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
          id: 'border-width', label: 'Border width', icon: Square, ...lengthField(borderWidth), min: 0, unit: 'px', styles: value => [{ property: 'border-width', value: px(value) }],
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

/** A text style button. With mixed values, a click turns the style on, or off when every variant's own element has it. */
function styleToggle(c: Ctx, { values, instancesMixed }: ReturnType<typeof read>, options: {
  id: string; label: string; icon: IconNode; property: string; has: (value: string) => boolean; with: (on: boolean) => string;
}) {
  const { id, label, icon, property, has } = options;
  const on = values.every(has);
  return iconToggle(c, {
    id, label, icon, pressed: instancesMixed || (!on && values.some(has)) ? 'mixed' : on,
    message: set([{ property, value: options.with(!on) }]),
  });
}

function textSection(c: Ctx) {
  const { h } = c;
  const size = read(c, 'font-size');
  const weight = read(c, 'font-weight');
  // Relative values follow a change of the font size. The source keyword keeps a line height factor. A px value
  // belongs to the source font size.
  const relative = (property: string) => {
    const { keywords, instancesMixed } = read(c, property);
    const [value, ...others] = keywords.map((entry, index) => relativeTo(entry, size.befores[index]));
    return { value, mixed: instancesMixed || others.some(other => Math.abs((other ?? 0) - (value ?? 0)) > 0.001) };
  };
  const lineHeight = relative('line-height');
  const spacing = relative('letter-spacing');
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
        id: 'line-height', label: 'Line height', icon: ArrowUpDown, ...lineHeight, placeholder: lineHeight.mixed ? undefined : 'Auto',
        min: 0, step: 0.05, styles: value => [{ property: 'line-height', value: String(value) }], clear: [{ property: 'line-height', value: 'normal' }],
      }),
      numberInput(c, {
        id: 'letter-spacing', label: 'Letter spacing', icon: LetterText, value: Math.round((spacing.value ?? 0) * 10000) / 100, mixed: spacing.mixed,
        step: 0.5, unit: '%', styles: value => [{ property: 'letter-spacing', value: `${Math.round(value * 100) / 10000}em` }],
      }),
    ),
    h.div.class('row').attrs({ role: 'group', 'aria-label': 'Text style' }).children(
      styleToggle(c, weight, { id: 'bold', label: 'Bold', icon: Bold, property: 'font-weight', has: isBold, with: on => boldWeight(on, weight.before) }),
      styleToggle(c, style, { id: 'italic', label: 'Italic', icon: Italic, property: 'font-style', has: isItalic, with: on => on ? 'italic' : 'normal' }),
      ...([['underline', 'Underline', Underline], ['line-through', 'Strikethrough', Strikethrough]] as const).map(([line, label, icon]) =>
        styleToggle(c, decoration, {
          id: line, label, icon, property: 'text-decoration-line', has: value => hasLine(value, line), with: on => setLine(decoration.value, line, on),
        })),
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

/** A one-line view of an encoded value. The full value is in the title and in the recorded change. */
function summary(h: Ctx['h'], value: unknown) {
  const text = JSON.stringify(value) ?? 'undefined';
  return h.code.attr('title', text).children(text.length > 80 ? text.slice(0, 79) + '…' : text);
}

function noteControls(c: Ctx) {
  const { h, model } = c;
  return [
    h.textarea.attrs({ rows: '2', 'aria-label': 'Note', placeholder: 'Note' }).value(model.note)
      .on('input', ({ value }) => Message.NoteEdited({ note: value })),
    h.div.class('row').children(
      h.button.attr('type', 'button').disabled(!model.note.trim()).on('click', Message.NoteSaved()).children('Save note'),
      h.button.attr('type', 'button').disabled(model.queueBusy || !model.queue).on('click', Message.RequestChange()).children('Request change'),
      h.button.attr('type', 'button').on('click', Message.ClearedSelection()).children('Clear selection'),
    ),
  ];
}

function detailsSection(c: Ctx) {
  const { h, selected } = c;
  const { routeId, viewport, source, state } = selected;
  return h.section.class('group details').attr('aria-label', 'Note and details').children(
    ...noteControls(c),
    h.details(
      h.summary('CSS and runtime'),
      h.dl(
        editableProperties.filter(property => read(c, property).changed || property in selected.before).map(property => {
          const { before, value, changed } = read(c, property);
          return h.div.key(property).class(changed ? 'changed' : '').children(h.dt(h.code(property)), h.dd(changed ? `${before} → ${value}` : before));
        }),
        h.div(h.dt('Route'), h.dd(routeId ?? '—')),
        h.div(h.dt('Viewport'), h.dd(`${viewport.width} × ${viewport.height}`)),
        h.div(h.dt('Component'), h.dd(source?.component ?? '—', source?.instancePath && h.code(source.instancePath))),
        h.div(h.dt('Log entry'), h.dd(state ? `#${state.seq}` : '—')),
        state && h.div(h.dt('Model'), h.dd(summary(h, state.model))),
        state && h.div(h.dt('Props'), h.dd(summary(h, state.props))),
      ),
    ),
  );
}

/** Whether every selected element passes `test`: the elements of a group, or the one selected element. */
const everyPicked = (c: Ctx, test: (target: Selected) => boolean) => [c.selected, ...c.model.added].every(test);

/** A chip label: the element in its parent. Equal labels get the element's place among similar elements. */
function chipLabels(targets: readonly Selected[]) {
  const labels = targets.map(target => target.crumbs.slice(-2).map(crumb => crumb.label).join(' › ') || target.identity.label);
  return labels.map((label, index) => {
    const place = placeOf(targets[index].identity);
    return place && labels.some((other, at) => at !== index && other === label) ? `${label} (${place})` : label;
  });
}

/**
 * A multi-selection (Shift-click): the elements, their scope, the property sections that apply to all of them, and
 * one note. A section shows when every element has what it edits, for example text for the Text section. A value
 * that differs between the elements shows as Mixed, and a new value goes to each element. The element path, the
 * Text field, the states, and the Size and Place sections are for one element, so the group does not show them.
 */
function groupInspector(c: Ctx, variantName: string) {
  const { h, model, selected } = c;
  const { scope } = model;
  const targets = [selected, ...model.added];
  // With Every similar element, picks with the same similar selector reach the same elements: they share a chip.
  const chips = new Map<string, { label: string; title: string; count: number }>();
  const labels = chipLabels(targets);
  targets.forEach((target, index) => {
    const key = selectorFor(target.identity, scope.instances);
    if (!chips.has(key)) chips.set(key, { label: labels[index], title: target.crumbs.map(crumb => crumb.label).join(' › '), count: reachOf(target, scope.instances) });
  });
  const affected = [...chips.values()].reduce((sum, chip) => sum + chip.count, 0);
  const repeated = targets.some(target => target.identity.reviewKey || target.matchingCount > 1);
  const classed = targets.some(offersClass) ? classLabel(targets) : null;
  return h.section.class('inspector').attr('aria-label', 'Inspector').children(
    h.section.class('group target').attr('aria-label', 'Target').children(
      h.p.class('summary').children(h.strong(`${affected} elements`), h.span(` in ${variantName}`)),
      h.ul.class('picked').attr('aria-label', 'Selected elements').children([...chips].map(([key, chip]) =>
        h.li.key(key).attr('title', chip.title).children(chip.label, chip.count > 1 && h.span.class('times').children(` × ${chip.count}`)))),
      h.div.class('row').children(
        (repeated || classed) && instancesChoice(c, { every: repeated ? 'Every similar element' : null, classed }),
        widthsChoice(c),
      ),
    ),
    layoutSection(c),
    spaceSection(c),
    ...appearanceSections(c),
    everyPicked(c, target => target.textual) && textSection(c),
    h.section.class('group details').attr('aria-label', 'Note').children(...noteControls(c)),
  );
}

export function inspector(c: Ctx, variantName: string) {
  if (c.model.added.length) return groupInspector(c, variantName);
  return c.h.section.class('inspector').attr('aria-label', 'Inspector').children(
    targetSection(c, variantName),
    layoutSection(c),
    parentSection(c),
    sizeSection(c),
    spaceSection(c),
    ...appearanceSections(c),
    c.selected.textual && textSection(c),
    detailsSection(c),
  );
}
