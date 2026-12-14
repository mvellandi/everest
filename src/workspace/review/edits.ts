// The Edits row: the reviewer's style and text drafts of the app, saved as one bundle without a Compare. A text that
// no exact edit can change (handling `request`) goes to an agent as its own row instead.
import { appFor, type Board } from './board-state';
import { textGroups, type LocalDraft } from './change-set';
import { editBatchOf, unsubmitted } from './queue/board-command';
import { styleProblem, validateEdits, type EditInput } from './queue/protocol';

/** The text groups with their plan and chosen handling. */
export function plannedTexts(model: Board) {
  return textGroups(unsubmitted(model.changes, model.queue), model.app).map(group => {
    const plan = model.textPlans[group.plan];
    const options = plan?.options ?? [];
    const chosen = options.find(option => option.handling === plan?.choice) ?? options[0] ?? null;
    return { ...group, planned: plan ?? null, options, chosen };
  });
}

/** A text group with its plan and chosen handling. */
export type TextGroup = ReturnType<typeof plannedTexts>[number];

export function editsOf(model: Board) {
  const styles = model.changes.filter(change => change.app === model.app && change.style);
  const groups = plannedTexts(model);
  const texts = groups.filter(group => group.chosen && group.chosen.handling !== 'request');
  const finding = groups.some(group => !group.planned || (group.planned.options === null && !group.planned.error));
  const entries: LocalDraft[] = [...styles, ...texts.flatMap(group => group.entries)];
  const batch = editBatchOf(model.queue, model.app);
  const running = model.saving || (batch !== null && ['queued', 'claimed', 'candidate', 'accepting', 'prepared'].includes(batch.status));
  const failed = !running && batch !== null && ['failed', 'blocked', 'stale'].includes(batch.status) ? batch : null;
  // Style drafts that a preview found would not show after Save: a stronger source rule wins over the saved form.
  const losing = styles.filter(change => model.unsaved.includes(change.id));
  return { styles, texts, groups, finding, entries, running, failed, losing };
}

/** The input of Save, or why Save cannot run now. */
export function editInput(model: Board): EditInput | string {
  const { styles, texts, finding, losing } = editsOf(model);
  if (finding) return 'Finding the texts in source. Save again in a moment.';
  if (!styles.length && !texts.length) return 'No edits to save.';
  const unknown = styles.find(change => !change.element.rule);
  if (unknown) return `Select ${unknown.element.label} again: this edit is from an older board and has no selector.`;
  // A variant without its own folder keeps its design in shared files (manifest `source`, npm run review:contract).
  const groups = appFor(model.app).groups;
  const shared = styles.find(change => !groups.find(group => group.id === change.variant)?.source);
  if (shared) return `${shared.variantName} has no folder of its own, so Save cannot write its styles. Remove its style edits, or describe the change in a note for an agent.`;
  if (losing.length) {
    return `${losing.length === 1 ? '1 edit' : `${losing.length} edits`} would not show after Save, because a stronger rule in the source wins: ${losing.map(change => change.element.label).join(', ')}. Remove ${losing.length === 1 ? 'it' : 'them'}, or describe the change in a note for an agent.`;
  }
  // The queue's own checks (validateEdits), first with the element's name, so the reviewer can fix the value here.
  for (const change of styles) {
    const problem = styleProblem({ property: change.style!.property, value: change.style!.after, media: change.scope.media });
    if (problem) return `${change.element.label}: ${problem} Change it in the inspector, or remove the edit.`;
  }
  const variants = [...new Set([...styles.map(change => change.variant), ...texts.flatMap(group => group.variants)])].sort();
  const input: EditInput = {
    app: model.app,
    variants: variants as [string, ...string[]],
    styles: styles.map(change => ({
      id: change.id, updatedAt: change.updatedAt, variant: change.variant, rule: change.element.rule,
      media: change.scope.media, interaction: change.scope.interaction, property: change.style!.property, value: change.style!.after,
    })),
    texts: texts.map(group => ({
      app: model.app, variants: group.variants as [string, ...string[]], before: group.before, after: group.after,
      handling: group.chosen!.handling as 'own' | 'shared' | 'override' | 'data',
    })),
  };
  try {
    validateEdits(input);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return input;
}
