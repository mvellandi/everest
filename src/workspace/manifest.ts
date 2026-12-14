import { Schema, SchemaGetter } from 'effect';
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
 * - `Expand` presses the button named `button`, which shows content (`aria-expanded`, WAI-ARIA disclosure). Its
 *   expected result: the button is expanded and the content that it controls is visible.
 */
export const StateStep = Schema.Union([
  Schema.TaggedStruct('SelectTab', { list: Schema.String, tab: Schema.String }),
  Schema.TaggedStruct('OpenDialog', { trigger: Schema.String, dialog: Schema.String }),
  Schema.TaggedStruct('OpenSelect', { select: Schema.String }),
  Schema.TaggedStruct('Expand', { button: Schema.String }),
]);
export type StateStep = typeof StateStep.Type;

/** The steps that open one state, outermost first: a control in a state needs the steps of that state first. */
export const StateSteps = Schema.NonEmptyArray(StateStep);
export type StateSteps = typeof StateSteps.Type;

/** Tells whether two steps open the same state. */
export function sameStep(a: StateStep, b: StateStep) {
  switch (a._tag) {
    case 'SelectTab': return b._tag === 'SelectTab' && a.list === b.list && a.tab === b.tab;
    case 'OpenDialog': return b._tag === 'OpenDialog' && a.trigger === b.trigger && a.dialog === b.dialog;
    case 'OpenSelect': return b._tag === 'OpenSelect' && a.select === b.select;
    case 'Expand': return b._tag === 'Expand' && a.button === b.button;
  }
}

/** Tells whether two lists of steps open the same state. */
export const sameSteps = (a: StateSteps, b: StateSteps) => a.length === b.length && a.every((step, index) => sameStep(step, b[index]!));

/** The step in words, for the board: "the Archive tab of Program states", "the Where to next? dialog". */
export function stepText(step: StateStep) {
  switch (step._tag) {
    case 'SelectTab': return `the ${step.tab} tab of ${step.list}`;
    case 'OpenDialog': return `the ${step.dialog} dialog`;
    case 'OpenSelect': return `the open ${step.select} list`;
    case 'Expand': return `the content that ${step.button} shows`;
  }
}

/** The steps in words, outermost first: "the Archive tab of Program states, then the content that Play … shows". */
export const stepsText = (steps: StateSteps) => steps.map(stepText).join(', then ');

const CurrentAction = Schema.Struct({
  /** Stable ID, for example `program.archive`. */
  id: Schema.String,
  /** A short name for people, for example `Archive tab`. */
  label: Schema.String,
  steps: StateSteps,
});

/** A state from before 2026-12-14 has one `step`. Loading gives its `steps` (no data is rewritten). */
const OneStepAction = Schema.Struct({ id: Schema.String, label: Schema.String, step: StateStep }).pipe(
  Schema.decodeTo(CurrentAction, {
    decode: SchemaGetter.transform(({ step, ...action }) => ({ ...action, steps: [step] as const })),
    encode: SchemaGetter.transform(({ steps, ...action }) => ({ ...action, step: steps[0] })),
  }),
);

/**
 * A declared component state. The review board records it on a change to an element that exists only in
 * that state, opens the state again before it selects the element, and an agent repeats `steps` in order to
 * reproduce and test the change.
 */
export const StateAction = Schema.Union([CurrentAction, OneStepAction]);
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
