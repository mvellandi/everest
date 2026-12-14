// Component states in a preview, found through accessible roles and names, as a user and a Playwright test find them.
// - Kit Tabs gives each tab list, tab, and panel its WAI-ARIA role, and links each panel to its tab with
//   aria-labelledby.
// - Kit Dialog gives its trigger `aria-haspopup="dialog"` and its popup the dialog role. Kit Select gives its trigger
//   the combobox role and `aria-haspopup="listbox"`. While the popup is open, the trigger's `aria-controls` names it.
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

/** The elements that a control's aria-controls names. */
const controlled = (control: Element) =>
  (control.getAttribute('aria-controls') ?? '').split(/\s+/).flatMap(id => {
    const node = id ? control.ownerDocument.getElementById(id) : null;
    return node ? [node] : [];
  });

/** The open popup that holds the element, with the control that opened it, or null. */
function popupOf(element: Element) {
  for (const control of element.ownerDocument.querySelectorAll('[aria-haspopup][aria-expanded="true"]')) {
    const popup = controlled(control).find(node => node.contains(element));
    if (popup) return { control, popup };
  }
  return null;
}

/**
 * The component state that shows the element, or null: the open dialog or option list that holds it, else the
 * selected tab of its nearest tab panel. A popup counts only with the control that opened it, because the step must
 * open it again.
 */
export function stateOf(element: Element): StateStep | null {
  const open = popupOf(element);
  if (open?.control.getAttribute('role') === 'combobox') return { _tag: 'OpenSelect', select: nameOf(open.control) };
  const dialog = open?.control.getAttribute('aria-haspopup') === 'dialog' ? open.popup.closest('[role="dialog"]') ?? open.popup : null;
  if (open && dialog?.getAttribute('role') === 'dialog') return { _tag: 'OpenDialog', trigger: nameOf(open.control), dialog: nameOf(dialog) };
  const panel = element.closest('[role="tabpanel"]');
  const tabId = panel?.getAttribute('aria-labelledby');
  const tab = tabId ? element.ownerDocument.getElementById(tabId) : null;
  const list = tab?.closest('[role="tablist"]');
  return tab && list ? { _tag: 'SelectTab', list: nameOf(list), tab: nameOf(tab) } : null;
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
 * True when the step's expected result shows: the tab is selected and its panel is visible, the dialog is open, or
 * the option list is open.
 */
export function stepDone(doc: Document, step: StateStep) {
  if (step._tag === 'OpenDialog') return [...doc.querySelectorAll('[role="dialog"]')].some(dialog => nameOf(dialog) === step.dialog && visible(dialog));
  const found = controlOf(doc, step);
  if (!found?.done) return false;
  return step._tag === 'SelectTab'
    ? visible(doc.querySelector(`[role="tabpanel"][aria-labelledby="${CSS.escape(found.control.id)}"]`))
    : controlled(found.control).some(visible);
}
