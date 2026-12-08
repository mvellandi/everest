// The inspector edits a fixed set of longhand CSS properties. A note covers any other change.

export interface EditableProperty {
  name: string;
  label: string;
  options?: string[];
}

export const propertyGroups: { name: string; properties: EditableProperty[] }[] = [
  {
    name: 'Layout',
    properties: [
      { name: 'display', label: 'Display', options: ['block', 'flex', 'grid', 'inline', 'inline-block', 'inline-flex', 'none'] },
      { name: 'flex-direction', label: 'Direction', options: ['row', 'column', 'row-reverse', 'column-reverse'] },
      { name: 'flex-wrap', label: 'Wrap', options: ['nowrap', 'wrap'] },
      { name: 'align-items', label: 'Align items', options: ['stretch', 'start', 'center', 'end', 'baseline'] },
      { name: 'justify-content', label: 'Justify content', options: ['start', 'center', 'end', 'space-between', 'space-around'] },
      { name: 'justify-items', label: 'Justify items', options: ['stretch', 'start', 'center', 'end'] },
      { name: 'gap', label: 'Gap' },
      { name: 'text-align', label: 'Text align', options: ['start', 'center', 'end', 'justify'] },
    ],
  },
  {
    name: 'Spacing',
    properties: [
      { name: 'padding-top', label: 'Padding top' },
      { name: 'padding-right', label: 'Padding right' },
      { name: 'padding-bottom', label: 'Padding bottom' },
      { name: 'padding-left', label: 'Padding left' },
      { name: 'margin-top', label: 'Margin top' },
      { name: 'margin-right', label: 'Margin right' },
      { name: 'margin-bottom', label: 'Margin bottom' },
      { name: 'margin-left', label: 'Margin left' },
    ],
  },
  {
    name: 'Size',
    properties: [
      { name: 'width', label: 'Width' },
      { name: 'max-width', label: 'Max width' },
      { name: 'height', label: 'Height' },
      { name: 'flex-grow', label: 'Grow' },
    ],
  },
  {
    name: 'Text',
    properties: [
      { name: 'font-size', label: 'Font size' },
      { name: 'font-weight', label: 'Font weight', options: ['300', '400', '500', '600', '700', '800'] },
      { name: 'font-style', label: 'Font style', options: ['normal', 'italic'] },
      { name: 'text-decoration-line', label: 'Text decoration', options: ['none', 'underline', 'line-through', 'underline line-through'] },
      { name: 'line-height', label: 'Line height' },
      { name: 'letter-spacing', label: 'Letter spacing' },
      { name: 'color', label: 'Color' },
    ],
  },
  {
    name: 'Fill and border',
    properties: [
      { name: 'background-color', label: 'Background' },
      { name: 'border-style', label: 'Border style', options: ['none', 'solid', 'dashed', 'dotted'] },
      { name: 'border-width', label: 'Border width' },
      { name: 'border-color', label: 'Border color' },
      { name: 'border-radius', label: 'Corner radius' },
      { name: 'opacity', label: 'Opacity' },
    ],
  },
  {
    // A focus ring is usually an outline. Edit it in the Focus state.
    name: 'Outline',
    properties: [
      { name: 'outline-style', label: 'Outline style', options: ['none', 'solid', 'dashed', 'dotted', 'auto'] },
      { name: 'outline-width', label: 'Outline width' },
      { name: 'outline-color', label: 'Outline color' },
      { name: 'outline-offset', label: 'Outline offset' },
    ],
  },
];

export const editableProperties = propertyGroups.flatMap(group => group.properties.map(property => property.name));
