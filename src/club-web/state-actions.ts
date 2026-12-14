// Component states that the review board can record and open again. Development only: the board's
// manifest (manifest.dev.ts) reads this file, and production code does not import it.
// States belong to pages, so they are declared by route ID. Each variant with the route gets them, named
// with the variant's own text, so a renamed tab keeps its state.
import { programTabs, type Copy } from '../pages/copy';
import type { StateAction } from '../workspace/manifest';

/** The tabs of the live program page (src/pages/program.ts). Each state is one tab. */
export const programActions = (copy: Copy): readonly StateAction[] => programTabs.map(tab => ({
  id: `program.${tab.value}`, label: `${copy[tab.label]} tab`, step: { _tag: 'SelectTab', list: copy.liveTabsLabel, tab: copy[tab.label] },
}));

export const routeActions: Partial<Record<string, (copy: Copy) => readonly StateAction[]>> = {
  live: programActions,
};

/**
 * States of the site chrome, by variant: each variant draws its own chrome. Pocket Atlas opens its navigation in a
 * Kit Dialog (src/club-web/site-chrome.ts, phone widths). Field Quest shows its links at every width, and the
 * Reading Room has its own header, so neither has the menu.
 */
const siteMenu: StateAction = {
  id: 'site.menu', label: 'Navigation menu', step: { _tag: 'OpenDialog', trigger: 'Open navigation', dialog: 'Where to next?' },
};

export const variantActions: Partial<Record<string, readonly StateAction[]>> = {
  'pocket-atlas': [siteMenu],
};
