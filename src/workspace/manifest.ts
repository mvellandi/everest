import { Schema } from 'effect';
import type { AppId } from './apps';

/**
 * One step that puts a component in a state, written with accessible roles and names, as a user and a
 * Playwright test find the controls.
 * - `SelectTab` activates the tab named `tab` in the tab list named `list`. Its expected result: the tab is selected
 *   and the panel that it controls is visible.
 * - `OpenDialog` presses the button named `trigger`, which opens a dialog (`aria-haspopup="dialog"`). Its expected
 *   result: the dialog named `dialog` is open and visible.
 * - `OpenSelect` presses the combobox named `select`. Its expected result: the list of options that it controls is
 *   open and visible.
 */
export const StateStep = Schema.Union([
  Schema.TaggedStruct('SelectTab', { list: Schema.String, tab: Schema.String }),
  Schema.TaggedStruct('OpenDialog', { trigger: Schema.String, dialog: Schema.String }),
  Schema.TaggedStruct('OpenSelect', { select: Schema.String }),
]);
export type StateStep = typeof StateStep.Type;

/** Tells whether two steps open the same state. */
export function sameStep(a: StateStep, b: StateStep) {
  switch (a._tag) {
    case 'SelectTab': return b._tag === 'SelectTab' && a.list === b.list && a.tab === b.tab;
    case 'OpenDialog': return b._tag === 'OpenDialog' && a.trigger === b.trigger && a.dialog === b.dialog;
    case 'OpenSelect': return b._tag === 'OpenSelect' && a.select === b.select;
  }
}

/** The step in words, for the board: "the Archive tab of Program states", "the Where to next? dialog". */
export function stepText(step: StateStep) {
  switch (step._tag) {
    case 'SelectTab': return `the ${step.tab} tab of ${step.list}`;
    case 'OpenDialog': return `the ${step.dialog} dialog`;
    case 'OpenSelect': return `the open ${step.select} list`;
  }
}

/**
 * A declared component state. The review board records it on a change to an element that exists only in
 * that state, opens the state again before it selects the element, and an agent repeats `step` to
 * reproduce and test the change.
 */
export const StateAction = Schema.Struct({
  /** Stable ID, for example `program.archive`. */
  id: Schema.String,
  /** A short name for people, for example `Archive tab`. */
  label: Schema.String,
  step: StateStep,
});
export type StateAction = typeof StateAction.Type;

export interface PreviewGroup {
  name: string;
  /** Variant ID. The review board lists only groups with an ID and an entry. */
  id?: string;
  /** Variant entry URL without a route or scenario. */
  entry?: string;
  /** Returns the variant's route ID for a path, or undefined when the variant has no page for it. */
  routeAt?: (pathname: string) => string | undefined;
  links: { label: string; href: string }[];
  /** The component states that the review board can record and open again. */
  actions?: readonly StateAction[];
  /**
   * The variant's own folder (`variantFolder` in apps.ts). Save writes its styles there, and an agent's variant scope
   * is this folder. Absent: the variant's design is in shared files, so Save cannot write its styles, and its notes
   * need the shared scope. `npm run review:contract` checks it.
   */
  source?: string;
}

export interface ExperienceManifest {
  /** The app's ID in the app registry (apps.ts). */
  id: AppId;
  name: string;
  href: string;
  previews: PreviewGroup[];
}

/** The stable name of a named preview: its tile key on the map, and the file name of its visual screenshot. */
export const previewName = (...parts: string[]) =>
  parts.join(' ').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
