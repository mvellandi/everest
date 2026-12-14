// Component states in a preview, found through accessible roles and names. Kit Tabs gives each tab
// list, tab, and panel its WAI-ARIA role, and links each panel to its tab with aria-labelledby. Kit Dialog gives its
// popup the dialog role and its trigger `aria-haspopup="dialog"`; while the dialog is open, the trigger's
// `aria-controls` names the popup.
import type { StateStep } from '../manifest';

/** The accessible name of an element from aria-label, aria-labelledby, or its text. */
function nameOf(element: Element) {
  const doc = element.ownerDocument;
  const label = element.getAttribute('aria-label');
  if (label) return label.trim();
  const ids = element.getAttribute('aria-labelledby');
  if (ids) return ids.split(/\s+/).map(id => doc.getElementById(id)?.textContent ?? '').join(' ').replace(/\s+/g, ' ').trim();
  return (element.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * The component state that shows the element, or null: the open dialog that holds it, else the selected tab of its
 * nearest tab panel. A dialog counts only with a trigger, because the step must open it again.
 */
export function stateOf(element: Element): StateStep | null {
  const dialog = element.closest('[role="dialog"]');
  const trigger = dialog?.id ? element.ownerDocument.querySelector(`[aria-haspopup="dialog"][aria-controls="${CSS.escape(dialog.id)}"]`) : null;
  if (dialog && trigger) return { _tag: 'OpenDialog', trigger: nameOf(trigger), dialog: nameOf(dialog) };
  const panel = element.closest('[role="tabpanel"]');
  const tabId = panel?.getAttribute('aria-labelledby');
  const tab = tabId ? element.ownerDocument.getElementById(tabId) : null;
  const list = tab?.closest('[role="tablist"]');
  return tab && list ? { _tag: 'SelectTab', list: nameOf(list), tab: nameOf(tab) } : null;
}

function findTab(doc: Document, step: Extract<StateStep, { _tag: 'SelectTab' }>) {
  const list = [...doc.querySelectorAll('[role="tablist"]')].find(node => nameOf(node) === step.list);
  return list ? [...list.querySelectorAll('[role="tab"]')].find(node => nameOf(node) === step.tab) ?? null : null;
}

const findTrigger = (doc: Document, step: Extract<StateStep, { _tag: 'OpenDialog' }>) =>
  [...doc.querySelectorAll('[aria-haspopup="dialog"]')].find(node => nameOf(node) === step.trigger) ?? null;

const visible = (element: Element | null) =>
  Boolean(element && !(element as HTMLElement).hidden && element.getClientRects().length > 0);

/** Activates the step's control once. Returns false when the control is missing. */
export function startStep(doc: Document, step: StateStep) {
  if (step._tag === 'OpenDialog') {
    const trigger = findTrigger(doc, step);
    if (!trigger) return false;
    if (trigger.getAttribute('aria-expanded') !== 'true') (trigger as HTMLElement).click();
    return true;
  }
  const tab = findTab(doc, step);
  if (!tab) return false;
  if (tab.getAttribute('aria-selected') !== 'true') (tab as HTMLElement).click();
  return true;
}

/** True when the step's expected result shows: the tab is selected and its panel is visible, or the dialog is open. */
export function stepDone(doc: Document, step: StateStep) {
  if (step._tag === 'OpenDialog') {
    return [...doc.querySelectorAll('[role="dialog"]')].some(dialog => nameOf(dialog) === step.dialog && visible(dialog));
  }
  const tab = findTab(doc, step);
  if (tab?.getAttribute('aria-selected') !== 'true') return false;
  return visible(doc.querySelector(`[role="tabpanel"][aria-labelledby="${CSS.escape(tab.id)}"]`));
}
