// The inspector's control catalog: each section and control, the CSS properties it reads and writes, its values, and
// when it shows. The inspector takes its section titles, reset lists, control IDs, and labels from here; the review
// board's editable properties are the sections' properties. `npm run review:contract -- --controls` prints it for
// agents, and guides/review-board.md has a table made from it. The layout math stays in css.ts.
import { Schema } from 'effect';

export const ControlKind = Schema.Literals(['scope', 'number', 'choice', 'toggle', 'color', 'matrix', 'action', 'text']).annotate({
  description: 'scope: what a change applies to; number: a number field; choice: icon buttons, one pressed; toggle: one icon button; '
    + 'color: a color field with theme colors; matrix: the 3×3 alignment grid; action: a button; text: a text field.',
});

export const ControlRecord = Schema.Struct({
  id: Schema.String,
  /** The accessible name and tooltip. */
  label: Schema.String,
  kind: ControlKind,
  /** The CSS properties that the control can write. Empty for a scope control or an action without styles. */
  writes: Schema.Array(Schema.String),
  /** The values that the control writes or offers, for people and agents. */
  values: Schema.String,
});
export type ControlRecord = typeof ControlRecord.Type;

export const SectionRecord = Schema.Struct({
  id: Schema.String,
  /** The heading and the accessible name of the section. */
  title: Schema.String,
  /** The CSS longhands that the section shows and resets. Each editable property belongs to one section. */
  properties: Schema.Array(Schema.String),
  /** The name in the reset button, `Reset <name>`. Null when the section has no reset button of its own. */
  reset: Schema.NullOr(Schema.String),
  /** When the section shows, for one element and for a group of elements (Shift-click). */
  shows: Schema.String,
  group: Schema.Boolean,
  controls: Schema.Array(ControlRecord),
});
export type SectionRecord = typeof SectionRecord.Type;

const sides = ['top', 'right', 'bottom', 'left'] as const;
const control = (id: string, label: string, kind: ControlRecord['kind'], writes: readonly string[], values: string) =>
  ({ id, label, kind, writes, values });
const space = (name: 'padding' | 'margin', title: string) => [
  control(`${name}-vertical`, `Vertical ${name}`, 'number', [`${name}-top`, `${name}-bottom`], `px for the top and the bottom${name === 'padding' ? ', 0 or more' : ''}`),
  control(`${name}-horizontal`, `Horizontal ${name}`, 'number', [`${name}-left`, `${name}-right`], `px for the left and the right${name === 'padding' ? ', 0 or more' : ''}`),
  ...(['top', 'bottom', 'left', 'right'] as const).map(side =>
    control(`${name}-${side}`, `${title} ${side}`, 'number', [`${name}-${side}`], 'px for one side; shows after Each side')),
  control(`${name}-sides`, `Each side of the ${name}`, 'toggle', [], 'shows one field for each side, or one for each pair'),
];

export const inspectorSections: readonly SectionRecord[] = Schema.decodeUnknownSync(Schema.Array(SectionRecord))([
  {
    id: 'target', title: 'Target', properties: [], reset: null, group: true,
    shows: 'Always. A group shows the element count, a chip for each element, Elements, and Widths.',
    controls: [
      control('variants', 'Variants', 'scope', [], 'This variant, or All variants: the matching element in each focused variant'),
      control('instances', 'Elements', 'scope', [], 'This element only; Every (component) or Every similar element; Every (tag.class) on this page'),
      control('widths', 'Widths', 'scope', [], 'every width, or one media range: phone, tablet, desktop'),
      control('interaction', 'State', 'scope', [], 'Base, Hover, Focus, Pressed: the states that source rules style on the element'),
      control('text', 'Text', 'text', [], "the element's own text; a text draft, saved to source or sent to an agent"),
    ],
  },
  {
    id: 'layout', title: 'Layout', reset: 'layout', group: true,
    properties: ['display', 'flex-direction', 'flex-wrap', 'align-items', 'justify-content', 'justify-items', 'gap'],
    shows: 'For an element with child elements, or with a flex or grid layout. A group: when every element has child elements.',
    controls: [
      control('flow', 'Flow', 'choice', ['display', 'flex-direction'], 'No layout (block), Vertical (flex column), Horizontal (flex row), Grid'),
      control('wrap', 'Wrap', 'toggle', ['flex-wrap'], 'wrap or nowrap; for a flex row or column'),
      control('alignment', 'Alignment', 'matrix', ['align-items', 'justify-content', 'justify-items'], 'start, center, or end on each axis'),
      control('gap', 'Gap', 'number', ['gap'], 'px, 0 or more'),
      control('space-between', 'Space between', 'toggle', ['justify-content'], 'space-between, or start; for a flex row or column'),
    ],
  },
  {
    id: 'parent', title: 'In parent', reset: 'position in parent', group: false,
    properties: ['align-self', 'justify-self'],
    shows: 'For one element in a flex or grid parent, or a block in a block parent. Not for a group.',
    controls: [
      control('self-x', 'Horizontal position', 'choice', ['align-self', 'justify-self'], 'Left, Center, or Right in the parent; a second click follows the parent'),
      control('self-y', 'Vertical position', 'choice', ['align-self', 'justify-self'], 'Top, Middle, or Bottom of the parent; a second click follows the parent'),
      control('block-x', 'Horizontal position', 'choice', ['margin-left', 'margin-right', 'display', 'width'],
        'Left, Center, or Right in a block parent: automatic side margins, with a block display and a content width when needed'),
      control('select-parent', 'Select the parent', 'action', [], 'selects the flex parent, whose Layout sets the position along its row or column'),
    ],
  },
  {
    id: 'size', title: 'Size', reset: 'size', group: false,
    properties: ['width', 'max-width', 'height', 'flex-grow'],
    shows: 'For one element. Not for a group.',
    controls: [
      control('width', 'Width', 'number', ['width', 'flex-grow'], 'px; only in the Fixed mode'),
      control('width-mode', 'Width mode', 'choice', ['width', 'flex-grow'], 'Fixed (px), Hug contents (fit-content), Fill container (flex-grow 1, or stretch)'),
      control('max-width', 'Maximum width', 'number', ['max-width'], 'px; empty for none'),
      control('height', 'Height', 'number', ['height', 'flex-grow'], 'px; only in the Fixed mode'),
      control('height-mode', 'Height mode', 'choice', ['height', 'flex-grow'], 'Fixed (px), Hug contents (fit-content), Fill container (flex-grow 1, or stretch)'),
    ],
  },
  {
    id: 'space', title: 'Space', reset: 'space', group: true,
    properties: [...sides.map(side => `padding-${side}`), ...sides.map(side => `margin-${side}`)],
    shows: 'Always.',
    controls: [...space('padding', 'Padding'), ...space('margin', 'Margin')],
  },
  {
    id: 'appearance', title: 'Appearance', reset: 'appearance', group: true,
    properties: ['opacity', 'border-radius'],
    shows: 'Always.',
    controls: [
      control('opacity', 'Opacity', 'number', ['opacity'], '0 to 100 %'),
      control('radius', 'Corner radius', 'number', ['border-radius'], 'px, 0 or more'),
    ],
  },
  {
    id: 'fill', title: 'Fill', reset: null, group: true,
    properties: ['background-color'],
    shows: 'Always. Without a fill, only its Add button shows.',
    controls: [
      control('fill:add', 'Add fill', 'action', ['background-color'], '#ffffff'),
      control('fill:remove', 'Remove fill', 'action', ['background-color'], 'transparent'),
      control('fill', 'Fill color', 'color', ['background-color'], 'a hex color, or a theme color by name (var(--name))'),
    ],
  },
  {
    id: 'border', title: 'Border', reset: null, group: true,
    properties: ['border-style', 'border-width', 'border-color'],
    shows: 'Always. Without a border, only its Add button shows.',
    controls: [
      control('border:add', 'Add border', 'action', ['border-style', 'border-width'], 'solid, 1px'),
      control('border:remove', 'Remove border', 'action', ['border-style'], 'none'),
      control('border', 'Border color', 'color', ['border-color'], 'a hex color, or a theme color by name (var(--name))'),
      control('border-width', 'Border width', 'number', ['border-width'], 'px, 0 or more'),
    ],
  },
  {
    id: 'text', title: 'Text', reset: 'text', group: true,
    properties: ['font-size', 'font-weight', 'font-style', 'text-decoration-line', 'line-height', 'letter-spacing', 'color', 'text-align'],
    shows: 'For an element with its own text. A group: when every element has its own text.',
    controls: [
      control('font-size', 'Font size', 'number', ['font-size'], 'px, 1 or more'),
      control('font-weight', 'Font weight', 'number', ['font-weight'], '100 to 900, in steps of 100'),
      control('line-height', 'Line height', 'number', ['line-height'], 'a factor of the font size; empty for normal'),
      control('letter-spacing', 'Letter spacing', 'number', ['letter-spacing'], '% of the font size, written in em'),
      control('bold', 'Bold', 'toggle', ['font-weight'], 'bold on (700, or the source weight when it is bold) or off (400)'),
      control('italic', 'Italic', 'toggle', ['font-style'], 'italic or normal'),
      control('underline', 'Underline', 'toggle', ['text-decoration-line'], 'adds or removes underline'),
      control('line-through', 'Strikethrough', 'toggle', ['text-decoration-line'], 'adds or removes line-through'),
      control('color', 'Text color', 'color', ['color'], 'a hex color, or a theme color by name (var(--name))'),
      control('text-align', 'Text alignment', 'choice', ['text-align'], 'start, center, end, justify'),
    ],
  },
  {
    id: 'outline', title: 'Focus ring', reset: null, group: true,
    properties: ['outline-style', 'outline-width', 'outline-color', 'outline-offset'],
    shows: 'In the Focus state only. Without a ring, only its Add button shows.',
    controls: [
      control('outline:add', 'Add focus ring', 'action', ['outline-style', 'outline-width'], 'solid, 2px'),
      control('outline:remove', 'Remove focus ring', 'action', ['outline-style'], 'none'),
      control('outline', 'Focus ring color', 'color', ['outline-color'], 'a hex color, or a theme color by name (var(--name))'),
      control('outline-width', 'Focus ring width', 'number', ['outline-width'], 'px'),
      control('outline-offset', 'Focus ring offset', 'number', ['outline-offset'], 'px'),
    ],
  },
  {
    id: 'note', title: 'Note', properties: [], reset: null, group: true,
    shows: 'Always.',
    controls: [
      control('note', 'Note', 'text', [], 'a change that the controls cannot express, for an agent'),
      control('save-note', 'Save note', 'action', [], 'adds the note as a draft row'),
      control('request-change', 'Request change', 'action', [], 'saves the note and sends it to an agent'),
    ],
  },
]);

/** The section with this ID. */
export function sectionOf(id: string): SectionRecord {
  const section = inspectorSections.find(entry => entry.id === id);
  if (!section) throw new Error(`No inspector section ${id}.`);
  return section;
}

/** The ID and label of a control, for the inspector code: `numberInput(c, { ...controlOf('font-size'), … })`. */
export function controlOf(id: string): { id: string; label: string } {
  for (const section of inspectorSections) {
    const found = section.controls.find(entry => entry.id === id);
    if (found) return { id: found.id, label: found.label };
  }
  throw new Error(`No inspector control ${id}.`);
}

/** The CSS longhands that the inspector edits, in section order. */
export const editableProperties: readonly string[] = inspectorSections.flatMap(section => section.properties);

/** The JSON Schema of the catalog, for agents. */
export const controlsJsonSchema = () => Schema.toJsonSchemaDocument(Schema.Array(SectionRecord));

const cell = (text: string) => text.replaceAll('|', '\\|');

/** The guide's reference tables (guides/review-board.md, between the `controls` markers). A unit test keeps them equal. */
export function controlsTables() {
  const sections = inspectorSections.filter(section => section.controls.length);
  return [
    '| Section | Shows | For a group | Properties |',
    '|---|---|---|---|',
    ...sections.map(section => `| ${section.title} | ${cell(section.shows)} | ${section.group ? 'yes' : 'no'} | ${section.properties.map(property => `\`${property}\``).join(', ') || '—'} |`),
    '',
    '| Section | Control | Kind | Writes | Values |',
    '|---|---|---|---|---|',
    ...sections.flatMap(section => section.controls.map(control =>
      `| ${section.title} | ${control.label} | ${control.kind} | ${control.writes.map(property => `\`${property}\``).join(', ') || '—'} | ${cell(control.values)} |`)),
  ].join('\n');
}
