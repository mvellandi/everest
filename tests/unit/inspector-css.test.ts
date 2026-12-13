import { describe, expect, it } from 'vitest';
import {
  alignmentOf, alignmentStyles, blockMargins, blockPosition, boldWeight, colorOf, flowOf, flowStyles, pixels, relativeTo, selfAxes, setLine, sizeModeOf, sizeStyles, transparent,
} from '../../src/workspace/review/controls/css';

describe('inspector CSS mapping', () => {
  it('reads the flow from display and direction', () => {
    expect(flowOf('block', 'row')).toBe('block');
    expect(flowOf('inline-flex', 'row')).toBe('horizontal');
    expect(flowOf('flex', 'column-reverse')).toBe('vertical');
    expect(flowOf('grid', 'row')).toBe('grid');
    expect(flowStyles('vertical')).toEqual([{ property: 'display', value: 'flex' }, { property: 'flex-direction', value: 'column' }]);
  });

  it('maps the alignment matrix to the axis properties of each flow', () => {
    expect(alignmentStyles('horizontal', 'end', 'center')).toEqual([
      { property: 'justify-content', value: 'end' }, { property: 'align-items', value: 'center' },
    ]);
    expect(alignmentStyles('vertical', 'end', 'center')).toEqual([
      { property: 'align-items', value: 'end' }, { property: 'justify-content', value: 'center' },
    ]);
    expect(alignmentStyles('grid', 'start', 'end')).toEqual([
      { property: 'justify-items', value: 'start' }, { property: 'align-items', value: 'end' },
    ]);
    expect(alignmentStyles('block', 'start', 'start')).toEqual([]);
  });

  it('reads the alignment cell, and no cell for stretch', () => {
    expect(alignmentOf('horizontal', { 'justify-content': 'flex-end', 'align-items': 'center' })).toEqual({ x: 'end', y: 'center' });
    expect(alignmentOf('horizontal', { 'justify-content': 'normal', 'align-items': 'normal' })).toBeNull();
    expect(alignmentOf('vertical', { 'justify-content': 'normal', 'align-items': 'start' })).toEqual({ x: 'start', y: 'start' });
    expect(alignmentOf('block', {})).toBeNull();
  });

  it('aligns a child across its flex parent, and on both axes of a grid', () => {
    expect(selfAxes({ display: 'flex', direction: 'row' })).toEqual({ y: 'align-self' });
    expect(selfAxes({ display: 'inline-flex', direction: 'column' })).toEqual({ x: 'align-self' });
    expect(selfAxes({ display: 'grid', direction: 'row' })).toEqual({ x: 'justify-self', y: 'align-self' });
    expect(selfAxes({ display: 'block', direction: 'row' })).toEqual({});
    expect(selfAxes(null)).toEqual({});
  });

  it('expresses Fixed, Hug, and Fill with the parent flow', () => {
    const row = { display: 'flex', direction: 'row' };
    expect(sizeStyles('width', 'fill', 120, row)).toEqual([{ property: 'width', value: 'auto' }, { property: 'flex-grow', value: '1' }]);
    expect(sizeStyles('height', 'fill', 40, row)).toEqual([{ property: 'height', value: 'stretch' }]);
    expect(sizeStyles('width', 'hug', 120, null)).toEqual([{ property: 'width', value: 'fit-content' }]);
    expect(sizeStyles('width', 'fixed', 120.5, row)).toEqual([{ property: 'width', value: '120.5px' }, { property: 'flex-grow', value: '0' }]);
    expect(sizeModeOf('auto', '1', 'width', row)).toBe('fill');
    expect(sizeModeOf('fit-content', '0', 'width', row)).toBe('hug');
    expect(sizeModeOf('120px', '0', 'width', row)).toBe('fixed');
  });

  it('reads a block position from automatic margins only, and none when the elements differ', () => {
    expect(blockMargins('center')).toEqual([{ property: 'margin-left', value: 'auto' }, { property: 'margin-right', value: 'auto' }]);
    expect(blockPosition(['auto'], ['auto'])).toBe('center');
    expect(blockPosition(['0px'], ['auto'])).toBe('start');
    expect(blockPosition(['auto'], ['0px'])).toBe('end');
    // Two lengths are not a position, even when they are equal.
    expect(blockPosition(['48px'], ['48px'])).toBeNull();
    expect(blockPosition(['16px'], ['auto'])).toBeNull();
    expect(blockPosition(['auto', '0px'], ['auto', 'auto'])).toBeNull();
  });

  it('keeps a source weight that fits, and sets one decoration line at a time', () => {
    expect(boldWeight(true, '400')).toBe('700');
    expect(boldWeight(false, '500')).toBe('500');
    expect(boldWeight(false, '800')).toBe('400');
    expect(boldWeight(true, '800')).toBe('800');
    expect(setLine('none', 'underline', true)).toBe('underline');
    expect(setLine('line-through', 'underline', true)).toBe('underline line-through');
    expect(setLine('underline overline', 'underline', false)).toBe('overline');
    expect(setLine('underline', 'underline', false)).toBe('none');
  });

  it('reads a line height or letter spacing as a factor of the font size', () => {
    expect(relativeTo('43.008px', '44.8px')).toBe(0.96);
    expect(relativeTo('-2.464px', '44.8px')).toBe(-0.055);
    expect(relativeTo('1.2', '44.8px')).toBe(1.2);
    expect(relativeTo('-0.02em', '44.8px')).toBe(-0.02);
    expect(relativeTo('normal', '44.8px')).toBeNull();
  });

  it('reads computed colors and lengths', () => {
    expect(colorOf('rgb(42, 34, 64)')).toEqual({ hex: '#2a2240', alpha: 1 });
    expect(colorOf('rgba(0, 0, 0, 0)')).toEqual({ hex: '#000000', alpha: 0 });
    expect(colorOf('rgb(255 211 110 / 50%)')).toEqual({ hex: '#ffd36e', alpha: 0.5 });
    expect(transparent('rgba(0, 0, 0, 0)')).toBe(true);
    expect(transparent('transparent')).toBe(true);
    expect(pixels('8px 12px')).toBe(8);
    expect(pixels('normal')).toBeNull();
  });
});
