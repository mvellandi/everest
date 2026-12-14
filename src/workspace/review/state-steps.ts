// Component states in a preview, found through accessible roles and names, as a user and a Playwright test find them.
// - Kit Tabs gives each tab list, tab, and panel its WAI-ARIA role, and links each panel to its tab with
//   aria-labelledby.
// - Kit Dialog gives its trigger `aria-haspopup="dialog"` and its popup the dialog role. Kit Select gives its trigger
//   the combobox role and `aria-haspopup="listbox"`. While the popup is open, the trigger's `aria-controls` names it.
// - A disclosure button (WAI-ARIA disclosure pattern) has `aria-expanded`, and while expanded its `aria-controls` names
//   the content that it shows. It has no `aria-haspopup`.
// A control can itself be in a state, for example a button in a tab panel. Its state's steps come first.
import type { StateStep, StateSteps } from '../manifest';

/** The accessible name of an element from aria-label, aria-labelledby, or its text. */
function nameOf(element: Element) {
  const doc = element.ownerDocument;
  const label = element.getAttribute('aria-label');
  if (label) return label.trim();
  const ids = element.getAttribute('aria-labelledby');
  if (ids) return ids.split(/\s+/).map(id => doc.getElementById(id)?.textContent ?? '').join(' ').replace(/\s+/g, ' ').trim();
  return (element.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/** The elements that a control's aria-controls names. */
const controlled = (control: Element) =>
  (control.getAttribute('aria-controls') ?? '').split(/\s+/).flatMap(id => {
    const node = id ? control.ownerDocument.getElementById(id) : null;
    return node ? [node] : [];
  });

/** The open popup or expanded content that holds the element, with the control that opened it, or null. */
function popupOf(element: Element) {
  for (const control of element.ownerDocument.querySelectorAll('[aria-expanded="true"][aria-controls]')) {
    const popup = controlled(control).find(node => node.contains(element));
    if (popup) return { control, popup };
  }
  return null;
}

/**
 * The innermost state that shows the element, and the control that opens it, or null: the open dialog, option list,
 * or expanded content that holds it, else the selected tab of its nearest tab panel. A popup counts only with the
 * control that opened it, because the step must open it again.
 */
function innerState(element: Element): { step: StateStep; control: Element } | null {
  const open = popupOf(element);
  if (open) {
    const { control, popup } = open;
    const kind = control.getAttribute('aria-haspopup');
    if (control.getAttribute('role') === 'combobox') return { step: { _tag: 'OpenSelect', select: nameOf(control) }, control };
    const dialog = kind === 'dialog' ? popup.closest('[role="dialog"]') ?? popup : null;
    if (dialog?.getAttribute('role') === 'dialog') return { step: { _tag: 'OpenDialog', trigger: nameOf(control), dialog: nameOf(dialog) }, control };
    if (!kind) return { step: { _tag: 'Expand', button: nameOf(control) }, control };
  }
  const panel = element.closest('[role="tabpanel"]');
  const tabId = panel?.getAttribute('aria-labelledby');
  const tab = tabId ? element.ownerDocument.getElementById(tabId) : null;
  const list = tab?.closest('[role="tablist"]');
  return tab && list ? { step: { _tag: 'SelectTab', list: nameOf(list), tab: nameOf(tab) }, control: tab } : null;
}

/** The steps that show the element, outermost first, or null when it shows without a step. */
export function stateOf(element: Element): StateSteps | null {
  const steps: StateStep[] = [];
  // A limit, so that controls that hold each other cannot loop.
  for (let node: Element | null = element; node && steps.length < 5;) {
    const state = innerState(node);
    if (!state) break;
    steps.unshift(state.step);
    node = state.control;
  }
  return steps.length ? [steps[0]!, ...steps.slice(1)] : null;
}

const visible = (element: Element | null) =>
  Boolean(element && !(element as HTMLElement).hidden && element.getClientRects().length > 0);

const named = (doc: Document, selector: string, name: string) =>
  [...doc.querySelectorAll(selector)].find(node => nameOf(node) === name) ?? null;

/** The control that the step presses, and whether its state already shows as pressed. */
function controlOf(doc: Document, step: StateStep) {
  switch (step._tag) {
    case 'SelectTab': {
      const list = named(doc, '[role="tablist"]', step.list);
      const tab = list ? [...list.querySelectorAll('[role="tab"]')].find(node => nameOf(node) === step.tab) ?? null : null;
      return tab && { control: tab, done: tab.getAttribute('aria-selected') === 'true' };
    }
    case 'OpenDialog': {
      const trigger = named(doc, '[aria-haspopup="dialog"]', step.trigger);
      return trigger && { control: trigger, done: trigger.getAttribute('aria-expanded') === 'true' };
    }
    case 'OpenSelect': {
      const select = named(doc, '[role="combobox"]', step.select);
      return select && { control: select, done: select.getAttribute('aria-expanded') === 'true' };
    }
    case 'Expand': {
      const button = named(doc, '[aria-expanded]:not([aria-haspopup]):not([role="combobox"])', step.button);
      return button && { control: button, done: button.getAttribute('aria-expanded') === 'true' };
    }
  }
}

/** Activates the step's control once. Returns false when the control is missing. */
export function startStep(doc: Document, step: StateStep) {
  const found = controlOf(doc, step);
  if (!found) return false;
  if (!found.done) (found.control as HTMLElement).click();
  return true;
}

/**
 * True when the step's expected result shows: the tab is selected and its panel is visible, the dialog is open, the
 * option list is open, or the content is expanded and visible.
 */
export function stepDone(doc: Document, step: StateStep) {
  if (step._tag === 'OpenDialog') return [...doc.querySelectorAll('[role="dialog"]')].some(dialog => nameOf(dialog) === step.dialog && visible(dialog));
  const found = controlOf(doc, step);
  if (!found?.done) return false;
  return step._tag === 'SelectTab'
    ? visible(doc.querySelector(`[role="tabpanel"][aria-labelledby="${CSS.escape(found.control.id)}"]`))
    : controlled(found.control).some(visible);
}

/** The index of the first step whose result does not show yet, or -1 when the state shows. */
export const pendingStep = (doc: Document, steps: StateSteps) => steps.findIndex(step => !stepDone(doc, step));
