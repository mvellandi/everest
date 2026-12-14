// Component states that the review board can record and open again. Development only: the board's
// manifest (manifest.dev.ts) reads this file, and production code does not import it.
// States belong to pages, so they are declared by route ID. Each variant with the route gets them, named
// with the variant's own text, so a renamed tab keeps its state.
import program from '../data/fixtures/program.json' with { type: 'json' };
import { playLabel, programTabs, type Copy } from '../pages/copy';
import type { StateAction } from '../workspace/manifest';

/** The tabs of the live program page (src/pages/program.ts). Each state is one tab. */
const programTabActions = (copy: Copy): readonly StateAction[] => programTabs.map(tab => ({
  id: `program.${tab.value}`, label: `${copy[tab.label]} tab`, steps: [{ _tag: 'SelectTab', list: copy.liveTabsLabel, tab: copy[tab.label] }],
}));

/**
 * The recording player of the Archive tab: two steps, because a recording's play button shows only in the tab. One
 * state per recording of the program fixture, because each button has the recording's title in its name.
 */
const recordingActions = (copy: Copy): readonly StateAction[] => program.archive.map(recording => ({
  id: `program.recording.${recording.slug}`, label: `${recording.title} recording`,
  steps: [
    { _tag: 'SelectTab', list: copy.liveTabsLabel, tab: copy.liveTabArchive },
    { _tag: 'Expand', button: playLabel(copy, recording.title) },
  ],
}));

export const programActions = (copy: Copy): readonly StateAction[] => [...programTabActions(copy), ...recordingActions(copy)];

/** The filters of the member directory (src/pages/members.ts). Each state is one open list of options. */
export const directoryActions = (copy: Copy): readonly StateAction[] => ([
  ['place', copy.membersFilterPlace], ['specialty', copy.membersFilterSpecialty], ['interest', copy.membersFilterInterest],
] as const).map(([name, label]) => ({ id: `members.filter.${name}`, label: `${label} list`, steps: [{ _tag: 'OpenSelect', select: label }] }));

/** The format field of the Contribute page (src/pages/program.ts). */
export const contributeActions = (copy: Copy): readonly StateAction[] => [
  { id: 'contribute.format', label: `${copy.contributeFormatLabel} list`, steps: [{ _tag: 'OpenSelect', select: copy.contributeFormatLabel }] },
];

export const routeActions: Partial<Record<string, (copy: Copy) => readonly StateAction[]>> = {
  live: programActions,
  members: directoryActions,
  contribute: contributeActions,
};

/**
 * States of the site chrome, by variant: each variant draws its own chrome. Pocket Atlas opens its navigation in a
 * Kit Dialog (src/club-web/site-chrome.ts, phone widths). Field Quest shows its links at every width, and the
 * Reading Room has its own header, so neither has the menu.
 */
const siteMenu: StateAction = {
  id: 'site.menu', label: 'Navigation menu', steps: [{ _tag: 'OpenDialog', trigger: 'Open navigation', dialog: 'Where to next?' }],
};

export const variantActions: Partial<Record<string, readonly StateAction[]>> = {
  'pocket-atlas': [siteMenu],
};
