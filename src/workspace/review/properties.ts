// The inspector edits a fixed set of longhand CSS properties: the properties of its sections (controls/catalog.ts).
// A note covers any other change.
export { editableProperties } from './controls/catalog.ts';

/**
 * The properties whose measured value loses its CSS meaning: `auto`, `fit-content`, or a percentage becomes pixels,
 * and a line height factor becomes pixels. For these, the selection also records the computed value (CSS Typed OM),
 * which keeps the keyword or the factor.
 */
export const keywordProperties = [
  'width', 'height', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
  'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'line-height', 'letter-spacing',
];
