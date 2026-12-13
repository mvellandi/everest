// The variant icons show the selection on screen. This variant: the first selected variant only. All variants:
// the matching element in every focused variant. A click in another preview also adds or removes one variant.
// All variants has two pressed states. `some`: more than one variant, but not every focused variant with a match;
// a click selects all. `all`: every focused variant with a match.
import { AppWindow, Layers } from 'lucide';
import { focusFor, type Board } from './board-state';
import { Message } from './board-message';
import { iconChoices, type Ctx } from './controls/controls';
import { compareVariants, openTile } from './map/pages';

export function selectionFor(selected: readonly (string | undefined)[], matching: readonly string[]): 'this' | 'some' | 'all' {
  if (selected.length <= 1) return 'this';
  return matching.every(id => selected.includes(id)) ? 'all' : 'some';
}

export function variantSelection(model: Board): 'this' | 'some' | 'all' {
  if (model.linkAll) return 'all';
  if (!model.linked.length) return 'this';
  const selected = [model.selected?.variant, ...model.linked.map(target => target.variant)];
  const matching = focusFor(model).filter(id => !model.unlinkable.includes(id));
  return selectionFor(selected, matching);
}

export function variantChoice(c: Ctx) {
  const { model } = c;
  // A Map page shows one variant. There, All variants opens Compare with every variant that has the page.
  const onMap = openTile(model) !== null;
  const others = onMap ? compareVariants(model, c.selected.variant) : focusFor(model).filter(id => !model.unlinkable.includes(id));
  const hasOtherMatch = others.some(id => id !== c.selected.variant);
  const selection = variantSelection(model);
  return iconChoices(c, {
    id: 'variants', label: 'Variants', value: selection === 'this' ? 'this' : 'all', reselect: true,
    choices: [
      { value: 'this', label: 'This variant', icon: AppWindow },
      {
        value: 'all', label: onMap ? 'All variants in Compare' : selection === 'some' ? 'Some variants selected. Select all variants.' : 'All variants',
        icon: Layers, selection, disabled: !hasOtherMatch,
        ...(!hasOtherMatch && { disabledReason: onMap ? 'No other variant has this page.' : 'No other variants found.' }),
      },
    ],
    choose: value => Message.VariantsChosen({ all: value === 'all' }),
  });
}
