// The inspector edits a fixed set of longhand CSS properties. A note covers any other change.
export const editableProperties = [
  'display', 'flex-direction', 'flex-wrap', 'align-items', 'justify-content', 'justify-items', 'gap', 'align-self', 'justify-self',
  'width', 'max-width', 'height', 'flex-grow',
  'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
  'opacity', 'border-radius', 'background-color', 'border-style', 'border-width', 'border-color',
  'font-size', 'font-weight', 'font-style', 'text-decoration-line', 'line-height', 'letter-spacing', 'color', 'text-align',
  'outline-style', 'outline-width', 'outline-color', 'outline-offset',
];

/**
 * The properties whose measured value loses its CSS meaning: `auto`, `fit-content`, or a percentage becomes pixels,
 * and a line height factor becomes pixels. For these, the selection also records the computed value (CSS Typed OM),
 * which keeps the keyword or the factor.
 */
export const keywordProperties = [
  'width', 'height', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
  'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'line-height', 'letter-spacing',
];
