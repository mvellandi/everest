import { type Page } from '@playwright/test';
import { expect, test, waitForSettled } from '../support/browser';

const board = '/review/?variants=pocket-atlas,field-quest&width=390';

function frame(page: Page, variant: string) {
  return page.frameLocator(`iframe[title="${variant} at 390 px"]`);
}

/** Opens the Edits row and returns one variant's edits in it. */
async function edits(page: Page, variant: string) {
  const row = page.getByRole('group', { name: 'Edits' });
  if (!await row.locator('details').first().evaluate(element => element.hasAttribute('open'))) await row.locator('summary').first().click();
  return row.getByRole('region', { name: `${variant} edits` });
}

const trails = (page: Page) => frame(page, 'Field Quest').locator('.quest-trails > a');

async function selectMembersTrail(page: Page, part: 'link' | 'heading' = 'link') {
  await page.getByRole('button', { name: 'Select element' }).click();
  const link = trails(page).filter({ hasText: 'Find members' });
  // The picking layer covers the page, so the click skips the actionability check and lands on the layer.
  if (part === 'heading') await link.locator('strong').click({ force: true });
  else await link.click({ position: { x: 5, y: 5 }, force: true });
  await waitForSettled(page);
}

const computed = (page: Page, property: string) =>
  trails(page).evaluateAll((nodes, name) => nodes.map(node => getComputedStyle(node).getPropertyValue(name)), property);

test('centers an inline flex box in a block parent and resets the edit', async ({ page }) => {
  await page.goto(board + '&path=/live');
  const list = frame(page, 'Field Quest').locator('.tabs-list');
  const panel = frame(page, 'Field Quest').locator('.tabs-panel').first();
  const position = () => list.evaluate(node => {
    const box = node.getBoundingClientRect();
    const parent = node.parentElement!.getBoundingClientRect();
    return { left: box.left - parent.left, right: parent.right - box.right, display: getComputedStyle(node).display };
  });
  const original = await position();
  const panelTop = await panel.evaluate(node => node.getBoundingClientRect().top);
  await page.getByRole('button', { name: 'Select element' }).click();
  await list.click({ force: true });
  await waitForSettled(page);
  await page.getByRole('navigation', { name: 'Element path' }).getByRole('button', { name: 'div.tabs-list' }).click();
  await waitForSettled(page);
  const inspector = page.getByRole('region', { name: 'Inspector' });
  await inspector.getByRole('region', { name: 'In parent' }).getByRole('button', { name: 'Center in the parent' }).click();
  await waitForSettled(page);
  await expect.poll(async () => { const p = await position(); return Math.abs(p.left - p.right); }).toBeLessThan(1);
  expect((await position()).display).toBe('flex');
  expect(await panel.evaluate(node => node.getBoundingClientRect().top)).toBeCloseTo(panelTop, 0);
  await inspector.getByRole('button', { name: 'Reset position in parent' }).click();
  await waitForSettled(page);
  await expect.poll(position).toEqual(original);
});

test('the inspector shows source keywords: the Pocket Atlas tab list is centered and hugs, and Fixed at its own width is a change', async ({ page }) => {
  await page.goto(board + '&path=/live');
  const list = frame(page, 'Pocket Atlas').locator('.tabs-list');
  await page.getByRole('button', { name: 'Select element' }).click();
  await list.click({ force: true });
  await waitForSettled(page);
  await page.getByRole('navigation', { name: 'Element path' }).getByRole('button', { name: 'div.tabs-list' }).click();
  await waitForSettled(page);
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const widthMode = inspector.getByRole('group', { name: 'Width mode' });
  // pocket-atlas.css sets `margin-inline: auto` and `width: fit-content`. No draft exists.
  await expect(inspector.getByRole('region', { name: 'In parent' }).getByRole('button', { name: 'Center in the parent' })).toHaveAttribute('aria-pressed', 'true');
  await expect(widthMode.getByRole('button', { name: 'Hug contents' })).toHaveAttribute('aria-pressed', 'true');
  await expect(inspector.getByRole('textbox', { name: 'Horizontal margin' })).toHaveAttribute('placeholder', 'Auto');
  await expect(page.getByRole('group', { name: 'Edits' })).toHaveCount(0);

  // Fixed records the measured width. It equals the measurement, but not the source keyword, so it stays a draft.
  const width = `${Math.round(await list.evaluate(node => Number.parseFloat(getComputedStyle(node).width)) * 100) / 100}px`;
  await widthMode.getByRole('button', { name: 'Fixed' }).click();
  await waitForSettled(page);
  await expect(widthMode.getByRole('button', { name: 'Fixed' })).toHaveAttribute('aria-pressed', 'true');
  await expect(await edits(page, 'Pocket Atlas')).toContainText(`width fit-content → ${width}`);
  // Hug again equals the source, so the draft goes away.
  await widthMode.getByRole('button', { name: 'Hug contents' }).click();
  await waitForSettled(page);
  await expect(page.getByRole('group', { name: 'Edits' })).toHaveCount(0);
});

test('a flex child without free space disables its choices and selects its parent', async ({ page }) => {
  await page.goto(board + '&path=/live');
  await page.getByRole('button', { name: 'Select element' }).click();
  await frame(page, 'Pocket Atlas').locator('.cluster .badge-secondary').first().click({ force: true });
  await waitForSettled(page);
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const parent = inspector.getByRole('region', { name: 'In parent' });
  // The row is as tall as the badge, so no vertical choice can move it.
  for (const name of ['Top of the parent', 'Middle of the parent', 'Bottom of the parent']) {
    await expect(parent.getByRole('button', { name })).toBeDisabled();
  }
  await parent.getByRole('button', { name: 'Select div.cluster to place this element along the row' }).click();
  await waitForSettled(page);
  await expect(inspector.getByRole('navigation', { name: 'Element path' }).getByRole('button', { name: 'div.cluster' }))
    .toHaveAttribute('aria-current', 'true');
  await expect(inspector.getByRole('region', { name: 'Layout' })).toBeVisible();
  // The cluster wraps onto two lines, so it is as wide as its parent even when it hugs its contents.
  for (const name of ['Left in the parent', 'Center in the parent', 'Right in the parent']) {
    await expect(parent.getByRole('button', { name })).toBeDisabled();
  }
  // A fixed width leaves free width in the parent. The inspector measures again after the draft, so the choices are enabled.
  await inspector.getByRole('group', { name: 'Width mode' }).getByRole('button', { name: 'Fixed' }).click();
  await waitForSettled(page);
  await inspector.getByRole('textbox', { name: 'Width', exact: true }).fill('200');
  await waitForSettled(page);
  for (const name of ['Left in the parent', 'Center in the parent', 'Right in the parent']) {
    await expect(parent.getByRole('button', { name })).toBeEnabled();
  }
  await inspector.getByRole('button', { name: 'Reset size' }).click();
  await waitForSettled(page);
  await expect(parent.getByRole('button', { name: 'Center in the parent' })).toBeDisabled();
});

test('Left, Center, and Right place a full-width block in a block parent and hug its contents', async ({ page }) => {
  await page.goto(board + '&path=/live');
  const eyebrow = frame(page, 'Pocket Atlas').locator('p.eyebrow').first();
  const position = () => eyebrow.evaluate(node => {
    const box = node.getBoundingClientRect();
    const parent = node.parentElement!.getBoundingClientRect();
    return { left: Math.round(box.left - parent.left), right: Math.round(parent.right - box.right) };
  });
  const original = await position();
  await page.getByRole('button', { name: 'Select element' }).click();
  await eyebrow.click({ force: true });
  await waitForSettled(page);
  const inspector = page.getByRole('region', { name: 'Inspector' });
  // An automatic size in a block parent fills the width and hugs the height.
  await expect(inspector.getByRole('group', { name: 'Width mode' }).getByRole('button', { name: 'Fill container' })).toHaveAttribute('aria-pressed', 'true');
  await expect(inspector.getByRole('group', { name: 'Height mode' }).getByRole('button', { name: 'Hug contents' })).toHaveAttribute('aria-pressed', 'true');
  const parent = inspector.getByRole('region', { name: 'In parent' });
  const center = parent.getByRole('button', { name: 'Center in the parent' });
  await center.click();
  await waitForSettled(page);
  await expect.poll(async () => { const p = await position(); return [p.left > 20, Math.abs(p.left - p.right) <= 1]; }).toEqual([true, true]);
  await expect(center).toHaveAttribute('aria-pressed', 'true');
  await parent.getByRole('button', { name: 'Right in the parent' }).click();
  await waitForSettled(page);
  await expect.poll(async () => { const p = await position(); return [p.left > 20, p.right <= 1]; }).toEqual([true, true]);
  await parent.getByRole('button', { name: 'Reset position in parent' }).click();
  await waitForSettled(page);
  await expect.poll(position).toEqual(original);
});

test('the inspector measures again after a draft: a Hug draft shows its own width, and Fixed records it', async ({ page }) => {
  await page.goto(board + '&path=/live');
  const eyebrow = frame(page, 'Pocket Atlas').locator('p.eyebrow').first();
  await page.getByRole('button', { name: 'Select element' }).click();
  await eyebrow.click({ force: true });
  await waitForSettled(page);
  // The probe that measures the free space puts back the exact style attribute: here, none.
  expect(await eyebrow.getAttribute('style')).toBeNull();
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const widthMode = inspector.getByRole('group', { name: 'Width mode' });
  const width = inspector.getByRole('textbox', { name: 'Width', exact: true });
  const measured = async () => `${Math.round(await eyebrow.evaluate(node => Number.parseFloat(getComputedStyle(node).width)) * 100) / 100}`;
  const full = await measured();
  await expect(width).toHaveValue(String(Math.round(Number(full) * 100) / 100));
  await widthMode.getByRole('button', { name: 'Hug contents' }).click();
  await waitForSettled(page);
  const hugged = await measured();
  expect(Number(hugged)).toBeLessThan(Number(full));
  await expect(width).toHaveValue(hugged);
  await widthMode.getByRole('button', { name: 'Fixed' }).click();
  await waitForSettled(page);
  await expect(await edits(page, 'Pocket Atlas')).toContainText(`width auto → ${hugged}px`);
});

test('a fixed width stays when the element is centered in its block parent, and Reset keeps it', async ({ page }) => {
  await page.goto(board + '&path=/live');
  const eyebrow = frame(page, 'Pocket Atlas').locator('p.eyebrow').first();
  const style = () => eyebrow.evaluate(node => ({ width: getComputedStyle(node).width, margin: getComputedStyle(node).marginLeft }));
  await page.getByRole('button', { name: 'Select element' }).click();
  await eyebrow.click({ force: true });
  await waitForSettled(page);
  const inspector = page.getByRole('region', { name: 'Inspector' });
  await inspector.getByRole('group', { name: 'Width mode' }).getByRole('button', { name: 'Fixed' }).click();
  await waitForSettled(page);
  await inspector.getByRole('textbox', { name: 'Width', exact: true }).fill('200');
  await waitForSettled(page);
  const parent = inspector.getByRole('region', { name: 'In parent' });
  // The new measurement knows that the element no longer fills its parent, so Center does not add a width.
  await parent.getByRole('button', { name: 'Center in the parent' }).click();
  await waitForSettled(page);
  await expect.poll(async () => (await style()).width).toBe('200px');
  expect(Number.parseFloat((await style()).margin)).toBeGreaterThan(20);
  await parent.getByRole('button', { name: 'Reset position in parent' }).click();
  await waitForSettled(page);
  await expect.poll(style).toEqual({ width: '200px', margin: '0px' });
  const changes = await edits(page, 'Pocket Atlas');
  await expect(changes).toContainText('width auto → 200px');
  await expect(changes).not.toContainText('margin');
});

test('a gap and a border width with different parts show each part, and a new number sets all of them', async ({ page }) => {
  await page.goto(board);
  const header = frame(page, 'Field Quest').locator('.quest-header');
  await page.getByRole('button', { name: 'Select element' }).click();
  await header.click({ position: { x: 2, y: 2 }, force: true });
  await waitForSettled(page);
  const inspector = page.getByRole('region', { name: 'Inspector' });
  await expect(inspector.getByRole('navigation', { name: 'Element path' }).locator('[aria-current="true"]')).toHaveText('header.quest-header');
  // field-quest.css sets `gap: 0.75rem 2rem` and `border-width: 0 0 2px`.
  const gap = inspector.getByRole('textbox', { name: 'Gap' });
  await expect(gap).toHaveValue('');
  await expect(gap).toHaveAttribute('placeholder', '12, 32');
  const border = inspector.getByRole('region', { name: 'Border' });
  await expect(border.getByRole('button', { name: 'Remove border' })).toBeVisible();
  await expect(border.getByRole('textbox', { name: 'Border width' })).toHaveAttribute('placeholder', '0, 0, 2');
  await gap.fill('16');
  await waitForSettled(page);
  await expect.poll(() => header.evaluate(node => [getComputedStyle(node).rowGap, getComputedStyle(node).columnGap])).toEqual(['16px', '16px']);
  await expect(gap).toHaveValue('16');
});

test('icon controls lay out both Field Quest trail links and show mixed values', async ({ page }) => {
  await page.goto(board);
  await selectMembersTrail(page);
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const atlasLink = frame(page, 'Pocket Atlas').getByRole('main').getByRole('link', { name: /Find members/ });
  const atlasDisplay = await atlasLink.evaluate(node => getComputedStyle(node).display);

  await inspector.getByRole('button', { name: 'Every trail-link' }).click();
  await waitForSettled(page);
  await expect(inspector.getByRole('button', { name: '2 elements in Field Quest' })).toBeVisible();
  await expect(inspector.getByRole('textbox', { name: 'Height' })).toHaveAttribute('placeholder', 'Mixed');

  await inspector.getByRole('group', { name: 'Flow' }).getByRole('button', { name: 'Horizontal' }).click();
  await waitForSettled(page);
  await expect.poll(() => computed(page, 'display')).toEqual(['flex', 'flex']);
  await expect.poll(() => computed(page, 'flex-direction')).toEqual(['row', 'row']);
  expect(await atlasLink.evaluate(node => getComputedStyle(node).display)).toBe(atlasDisplay);

  await inspector.getByRole('group', { name: 'Alignment' }).getByRole('button', { name: 'Align bottom right' }).click();
  await waitForSettled(page);
  await expect.poll(() => computed(page, 'justify-content')).toEqual(['end', 'end']);
  await expect.poll(() => computed(page, 'align-items')).toEqual(['end', 'end']);

  const gap = inspector.getByRole('textbox', { name: 'Gap' });
  const before = Number(await gap.inputValue());
  await gap.focus();
  await page.keyboard.press('ArrowUp');
  await waitForSettled(page);
  await expect(gap).toHaveValue(String(before + 1));
  await expect.poll(() => computed(page, 'row-gap')).toEqual([`${before + 1}px`, `${before + 1}px`]);

  await inspector.getByRole('group', { name: 'Width mode' }).getByRole('button', { name: 'Hug contents' }).click();
  await waitForSettled(page);
  await expect(inspector.getByRole('textbox', { name: 'Width', exact: true })).toBeDisabled();

  await inspector.getByRole('region', { name: 'Fill' }).getByRole('button', { name: 'Remove fill' }).click();
  await waitForSettled(page);
  await expect.poll(() => computed(page, 'background-color')).toEqual(['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)']);
  await expect(inspector.getByRole('region', { name: 'Fill' }).getByRole('button', { name: 'Add fill' })).toBeVisible();

  await inspector.getByRole('button', { name: 'Reset layout' }).click();
  await waitForSettled(page);
  await expect.poll(() => computed(page, 'display')).toEqual(['grid', 'grid']);
  const changes = await edits(page, 'Field Quest');
  await expect(changes).toContainText('background-color');
  await expect(changes).not.toContainText('flex-direction');
});

test('Every similar element edits the element at the same place in each Mission section', async ({ page }) => {
  await page.goto(`${board}&path=%2Fmission`);
  const sections = frame(page, 'Field Quest').locator('.narrow > section.section');
  await expect(sections).toHaveCount(3);
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const displays = () => sections.evaluateAll(nodes => nodes.map(node => getComputedStyle(node).display));
  const before = await displays();

  await page.getByRole('button', { name: 'Select element' }).click();
  await sections.first().getByRole('heading', { level: 2 }).click({ force: true });
  await waitForSettled(page);
  await inspector.getByRole('navigation', { name: 'Element path' }).getByRole('button', { name: 'section.section' }).click();
  await waitForSettled(page);
  // The sections have no review key: the scope comes from their repeated structure.
  await inspector.getByRole('button', { name: 'Every similar element' }).click();
  await waitForSettled(page);
  await expect(inspector.getByRole('button', { name: '3 elements in Field Quest' })).toBeVisible();

  await inspector.getByRole('group', { name: 'Flow' }).getByRole('button', { name: 'Horizontal' }).click();
  await waitForSettled(page);
  await expect.poll(displays).toEqual(['flex', 'flex', 'flex']);
  expect(before).not.toContain('flex');
  await expect((await edits(page, 'Field Quest')).getByText('every similar element').first()).toBeAttached();
  // Save writes one rule for the 3 sections.
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('review-board:changes') ?? '[]')
    .map(({ element }: { element: { selector: string; rule: string } }) => [element.selector, element.rule]));
  expect(stored).toEqual([['main > div.wrap > div.narrow > section.section.rule', '.narrow .section']]);

  // Another section's element finds the same edit and its scope.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Select element' }).click();
  await sections.nth(2).getByRole('heading', { level: 2 }).click({ force: true });
  await waitForSettled(page);
  await inspector.getByRole('navigation', { name: 'Element path' }).getByRole('button', { name: 'section.section' }).click();
  await waitForSettled(page);
  await expect(inspector.getByRole('button', { name: '3 elements in Field Quest' })).toBeVisible();
});

test('Every p.intro on this page edits the paragraphs of one class, also where they have no similar elements', async ({ page }) => {
  await page.goto(`${board}&path=%2Fmission`);
  const quest = frame(page, 'Field Quest');
  const intros = quest.locator('main p.intro');
  await expect(intros).toHaveCount(4);
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const weights = () => intros.evaluateAll(nodes => nodes.map(node => Number(getComputedStyle(node).fontWeight) >= 600));

  // The paragraph under the page title has no similar elements. Its class reaches the 3 section paragraphs too.
  await page.getByRole('button', { name: 'Select element' }).click();
  await quest.locator('header.page-heading p.intro').click({ force: true });
  await waitForSettled(page);
  await expect(inspector.getByRole('button', { name: 'Every similar element' })).toHaveCount(0);
  await inspector.getByRole('button', { name: 'Every p.intro on this page' }).click();
  await waitForSettled(page);
  await expect(inspector.getByRole('button', { name: '4 elements in Field Quest' })).toBeVisible();
  await expect(quest.locator('[data-review-selected]')).toHaveCount(4);

  await inspector.getByRole('region', { name: 'Text', exact: true }).getByRole('button', { name: 'Bold' }).click();
  await waitForSettled(page);
  await expect.poll(weights).toEqual([true, true, true, true]);
  await expect((await edits(page, 'Field Quest')).getByText('every p.intro on the page').first()).toBeAttached();
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('review-board:changes') ?? '[]')
    .map(({ element, scope }: { element: { selector: string; rule: string }; scope: { instances: string } }) => [element.selector, element.rule, scope.instances]));
  expect(stored).toEqual([['main p.intro', '.narrow .intro', 'class']]);

  // A section paragraph finds the same edit in the class scope.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Select element' }).click();
  await quest.locator('.narrow > section.section > p.intro').nth(1).click({ force: true });
  await waitForSettled(page);
  await expect(inspector.getByRole('button', { name: 'Every similar element' })).toBeVisible();
  await expect(inspector.getByRole('button', { name: '4 elements in Field Quest' })).toBeVisible();
});

test('the Text section appears only for an element with its own text, and icons have tooltips', async ({ page }) => {
  await page.goto(board);
  await selectMembersTrail(page);
  const inspector = page.getByRole('region', { name: 'Inspector' });
  await expect(inspector.getByRole('region', { name: 'Text' })).toHaveCount(0);

  await selectMembersTrail(page, 'heading');
  await expect(inspector.getByRole('region', { name: 'Text' })).toBeVisible();
  await expect(inspector.getByRole('textbox', { name: 'Font weight' })).toHaveValue('700');

  await inspector.getByRole('group', { name: 'Text alignment' }).getByRole('button', { name: 'Align center' }).hover();
  await expect(page.locator('.tip-popup', { hasText: 'Align center' })).toBeVisible();
  // A number field shows its name in the same tooltip when the pointer is on its icon.
  await inspector.getByRole('region', { name: 'Size' }).locator('.number', { has: page.getByRole('textbox', { name: 'Maximum width' }) })
    .locator('.scrub').hover();
  await expect(page.locator('.tip-popup', { hasText: 'Maximum width' })).toBeVisible();
});

test('text style buttons set bold, italic, underline, and strikethrough, and a second click removes the draft', async ({ page }) => {
  await page.goto(board + '&path=/members');
  const heading = frame(page, 'Field Quest').getByRole('heading', { name: 'Member directory' });
  const styles = () => heading.evaluate(node => {
    const { fontWeight, fontStyle, textDecorationLine } = getComputedStyle(node);
    return [fontWeight, fontStyle, textDecorationLine];
  });
  const source = await styles();
  await page.getByRole('button', { name: 'Select element' }).click();
  await heading.click({ force: true });
  await waitForSettled(page);
  const group = page.getByRole('region', { name: 'Inspector' }).getByRole('group', { name: 'Text style' });
  const press = async (name: string) => {
    await group.getByRole('button', { name }).click();
    await waitForSettled(page);
  };

  await expect(group.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', String(Number(source[0]) >= 600));
  for (const name of ['Bold', 'Italic', 'Underline', 'Strikethrough']) await press(name);
  await expect.poll(styles).toEqual([Number(source[0]) >= 600 ? '400' : '700', 'italic', 'underline line-through']);
  await expect(group.getByRole('button', { name: 'Italic' })).toHaveAttribute('aria-pressed', 'true');
  await expect(await edits(page, 'Field Quest')).toContainText('text-decoration-line');

  await press('Underline');
  await expect.poll(styles).toEqual([Number(source[0]) >= 600 ? '400' : '700', 'italic', 'line-through']);
  for (const name of ['Bold', 'Italic', 'Strikethrough']) await press(name);
  await expect.poll(styles).toEqual(source);
  await expect(page.getByRole('group', { name: 'Edits' })).toHaveCount(0);
});

test('the inspector shows Mixed when the selected variants differ, and Reset returns each to its own source value', async ({ page }) => {
  await page.goto(board + '&path=/members');
  // Give the variants different source colors, whatever their stylesheets say today.
  const heading = (variant: string) => frame(page, variant).getByRole('heading', { name: 'Member directory' });
  const colors = () => Promise.all(['Pocket Atlas', 'Field Quest'].map(variant => heading(variant).evaluate(node => getComputedStyle(node).color)));
  for (const [variant, color, weight] of [['Pocket Atlas', 'rgb(1, 2, 3)', '400'], ['Field Quest', 'rgb(4, 5, 6)', '700']]) {
    await heading(variant).evaluate((node, value) => {
      const style = node.ownerDocument.createElement('style');
      style.textContent = `main h1 { ${value} }`;
      node.ownerDocument.head.prepend(style);
    }, `color: ${color} !important; font-weight: ${weight} !important`);
  }
  const source = ['rgb(1, 2, 3)', 'rgb(4, 5, 6)'];
  await expect.poll(colors).toEqual(source);
  await page.getByRole('button', { name: 'Select element' }).click();
  await heading('Field Quest').click({ force: true });
  await waitForSettled(page);
  const inspector = page.getByRole('region', { name: 'Inspector' });
  await inspector.getByRole('button', { name: 'All variants' }).click();
  await waitForSettled(page);

  const text = inspector.getByRole('region', { name: 'Text', exact: true });
  const bold = text.getByRole('button', { name: 'Bold' });
  await expect(text.locator('.color code')).toHaveText('Mixed');
  await expect(text.getByRole('textbox', { name: 'Font weight' })).toHaveAttribute('placeholder', 'Mixed');
  await expect(bold).toHaveAttribute('aria-pressed', 'mixed');
  // A click on a mixed style turns it on for every variant.
  await bold.click();
  await waitForSettled(page);
  await expect(bold).toHaveAttribute('aria-pressed', 'true');

  const red = ['rgb(255, 0, 0)', 'rgb(255, 0, 0)'];
  await inspector.getByLabel('Text color', { exact: true }).fill('#ff0000');
  await waitForSettled(page);
  await expect.poll(colors).toEqual(red);
  await expect(text.locator('.color code')).toHaveText('#ff0000');
  await inspector.getByRole('button', { name: 'Reset text' }).click();
  await waitForSettled(page);
  await expect.poll(colors).toEqual(source);
  await expect(page.getByRole('group', { name: 'Edits' })).toHaveCount(0);
});

test('padding and margin edit in pairs or on each side, and an empty maximum width removes the limit', async ({ page }) => {
  await page.goto(board + '&path=/members');
  const heading = frame(page, 'Field Quest').getByRole('heading', { name: 'Member directory' });
  const styles = (...names: string[]) => heading.evaluate((node, list) => list.map(name => getComputedStyle(node).getPropertyValue(name)), names);
  await heading.evaluate(node => {
    const style = node.ownerDocument.createElement('style');
    style.textContent = 'main h1 { margin: 10px 0 4px !important; padding: 0 !important; max-width: 300px !important }';
    node.ownerDocument.head.prepend(style);
  });
  await page.getByRole('button', { name: 'Select element' }).click();
  await heading.click({ force: true });
  await waitForSettled(page);
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const field = (name: string) => inspector.getByRole('textbox', { name, exact: true });
  const fill = async (name: string, value: string) => {
    await field(name).fill(value);
    await waitForSettled(page);
  };

  await fill('Vertical padding', '6');
  await expect.poll(() => styles('padding-top', 'padding-bottom', 'padding-left')).toEqual(['6px', '6px', '0px']);

  // A pair with two values shows both.
  await expect(field('Vertical margin')).toHaveAttribute('placeholder', '10, 4');
  await inspector.getByRole('button', { name: 'Each side of the margin' }).click();
  await waitForSettled(page);
  await expect(field('Vertical margin')).toHaveCount(0);
  await expect(field('Margin top')).toHaveValue('10');
  await fill('Margin bottom', '-8');
  await expect.poll(() => styles('margin-top', 'margin-bottom')).toEqual(['10px', '-8px']);

  await expect(field('Maximum width')).toHaveValue('300');
  await fill('Maximum width', '');
  await expect.poll(() => styles('max-width')).toEqual(['none']);
  await expect(field('Maximum width')).toHaveAttribute('placeholder', 'None');

  await inspector.getByRole('button', { name: 'Reset space' }).click();
  await inspector.getByRole('button', { name: 'Reset size' }).click();
  await waitForSettled(page);
  await expect.poll(() => styles('padding-top', 'margin-bottom', 'max-width')).toEqual(['0px', '4px', '300px']);
  await expect(page.getByRole('group', { name: 'Edits' })).toHaveCount(0);
});

test('a plain text element shows no Layout, and a child of a grid aligns itself in its parent', async ({ page }) => {
  await page.goto(board + '&path=/members');
  const inspector = page.getByRole('region', { name: 'Inspector' });
  await page.getByRole('button', { name: 'Select element' }).click();
  await frame(page, 'Field Quest').getByRole('heading', { name: 'Member directory' }).click({ force: true });
  await waitForSettled(page);
  await expect(inspector.getByRole('region', { name: 'Size' })).toBeVisible();
  await expect(inspector.getByRole('region', { name: 'Layout' })).toHaveCount(0);

  // The trail link is a grid.
  await page.goto(board);
  await selectMembersTrail(page, 'heading');
  const heading = trails(page).filter({ hasText: 'Find members' }).locator('strong');
  const position = () => heading.evaluate(node => [getComputedStyle(node).justifySelf, getComputedStyle(node).alignSelf]);
  const source = await position();
  const parent = inspector.getByRole('region', { name: 'In parent' });
  const right = parent.getByRole('button', { name: 'Right in the parent' });
  await right.click();
  await waitForSettled(page);
  await expect.poll(position).toEqual(['end', source[1]]);
  await expect(right).toHaveAttribute('aria-pressed', 'true');
  // A second click follows the parent again.
  await right.click();
  await waitForSettled(page);
  await expect.poll(position).toEqual(['auto', source[1]]);
  await expect(right).toHaveAttribute('aria-pressed', 'false');

  // A draft layout of the parent counts too: a row aligns its children vertically only.
  await selectMembersTrail(page);
  await inspector.getByRole('group', { name: 'Flow' }).getByRole('button', { name: 'Horizontal' }).click();
  await waitForSettled(page);
  await selectMembersTrail(page, 'heading');
  await expect(parent.getByRole('button', { name: 'Middle of the parent' })).toBeVisible();
  await expect(right).toHaveCount(0);
});

test('line height and letter spacing follow a change of the font size', async ({ page }) => {
  await page.goto(board + '&path=/members');
  const heading = frame(page, 'Field Quest').getByRole('heading', { name: 'Member directory' });
  const styles = () => heading.evaluate(node => [getComputedStyle(node).lineHeight, getComputedStyle(node).letterSpacing]);
  await heading.evaluate(node => {
    const style = node.ownerDocument.createElement('style');
    style.textContent = 'main h1 { font-size: 40px !important; line-height: 1.5 !important; letter-spacing: -.05em !important }';
    node.ownerDocument.head.prepend(style);
  });
  await page.getByRole('button', { name: 'Select element' }).click();
  await heading.click({ force: true });
  await waitForSettled(page);
  const field = (name: string) => page.getByRole('region', { name: 'Inspector' }).getByRole('textbox', { name, exact: true });
  const fill = async (name: string, value: string) => {
    await field(name).fill(value);
    await waitForSettled(page);
  };
  await expect(field('Line height')).toHaveValue('1.5');
  await expect(field('Letter spacing')).toHaveValue('-5');
  // The source factor is 1.5, not 60px, so 1.5 again removes the draft.
  await fill('Line height', '1.2');
  await fill('Line height', '1.5');
  await expect(page.getByRole('group', { name: 'Edits' })).toHaveCount(0);
  await fill('Line height', '1.2');
  await fill('Letter spacing', '-2.5');
  await expect.poll(styles).toEqual(['48px', '-1px']);
  await fill('Font size', '20');
  await expect.poll(styles).toEqual(['24px', '-0.5px']);
  await expect(field('Line height')).toHaveValue('1.2');
  await fill('Line height', '');
  await expect(field('Line height')).toHaveAttribute('placeholder', 'Auto');
  await expect.poll(async () => (await styles())[0]).toBe('normal');
});

test('selection reads the normal state of an element with hover styles', async ({ page }) => {
  await page.goto(board);
  const button = frame(page, 'Pocket Atlas').getByRole('link', { name: 'Explore the landscape' });
  const hovered = () => button.evaluate(node => node.matches(':hover'));
  const background = () => button.evaluate(node => getComputedStyle(node).backgroundColor);
  expect(await background()).toBe('rgba(0, 0, 0, 0)');
  await button.hover();
  expect(await hovered()).toBe(true);
  await page.mouse.move(0, 0);
  await expect.poll(background).toBe('rgba(0, 0, 0, 0)');

  await page.getByRole('button', { name: 'Select element' }).click();
  await button.hover({ force: true });
  expect(await hovered()).toBe(false);
  await button.click({ force: true });
  await waitForSettled(page);
  const fill = page.getByRole('region', { name: 'Inspector' }).getByRole('region', { name: 'Fill' });
  await expect(fill.getByRole('button', { name: 'Add fill' })).toBeVisible();
});

const explore = (page: Page) => frame(page, 'Pocket Atlas').getByRole('link', { name: 'Explore the landscape' });
// Adds test CSS to the loaded Pocket Atlas preview. Wait for the page first, so a late load cannot drop the CSS.
async function stillPreview(page: Page, css = '') {
  await waitForSettled(page);
  await explore(page).waitFor();
  await frame(page, 'Pocket Atlas').locator('body').evaluate((body, extra) => {
    const style = body.ownerDocument.createElement('style');
    style.id = 'test-still';
    style.textContent = `*, *::before, *::after { transition: none !important; } ${extra}`;
    body.ownerDocument.head.append(style);
  }, css);
}

async function selectExplore(page: Page) {
  await page.getByRole('button', { name: 'Select element' }).click();
  await explore(page).click({ force: true });
  await waitForSettled(page);
}

test('Focus shows the keyboard focus ring, without the selection outline, and edits it', async ({ page }) => {
  await page.goto(board);
  await stillPreview(page);
  const link = explore(page);
  const ring = () => link.evaluate(node => {
    const style = getComputedStyle(node);
    return `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`;
  });
  // Keyboard focus: focus the link, leave it with Shift+Tab, and return with Tab.
  await link.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  expect(await link.evaluate(node => node.matches(':focus-visible'))).toBe(true);
  const keyboardRing = await ring();
  expect(keyboardRing).toMatch(/^solid 2px/);
  await link.evaluate(node => (node as HTMLElement).blur());

  await selectExplore(page);
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const states = inspector.getByRole('group', { name: 'State' });
  // The app has no :active rule for this link, so Pressed is not offered.
  await expect(states.getByRole('button')).toHaveCount(3);
  await expect(states.getByRole('button', { name: 'Pressed' })).toHaveCount(0);
  await expect(inspector.getByRole('region', { name: 'Focus ring' })).toHaveCount(0);
  await states.getByRole('button', { name: 'Focus' }).click();
  await waitForSettled(page);
  expect(await link.evaluate(node => node.matches(':focus'))).toBe(false);
  expect(await ring()).toBe(keyboardRing);
  const focusRing = inspector.getByRole('region', { name: 'Focus ring' });
  await focusRing.getByLabel('Focus ring color', { exact: true }).fill('#00ff00');
  await waitForSettled(page);
  await expect.poll(ring).toBe('solid 2px rgb(0, 255, 0)');
  await expect(await edits(page, 'Pocket Atlas')).toContainText('focus');

  await states.getByRole('button', { name: 'Base' }).click();
  await waitForSettled(page);
  await expect.poll(ring).toBe('solid 3px rgb(228, 87, 46)');
  await page.getByRole('button', { name: 'Clear selection' }).click();
  await link.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect.poll(ring).toBe('solid 2px rgb(0, 255, 0)');
});

test('Pressed shows the active state together with hover, and only elements that can take focus offer Focus', async ({ page }) => {
  await page.goto(board);
  await stillPreview(page, '.button-outline:active { background-color: rgb(0, 0, 255); }');
  const link = explore(page);
  const background = () => link.evaluate(node => getComputedStyle(node).backgroundColor);
  await link.hover();
  await page.mouse.down();
  await expect.poll(background).toBe('rgb(0, 0, 255)');
  await page.mouse.move(0, 0);
  await page.mouse.up();

  await selectExplore(page);
  const states = page.getByRole('region', { name: 'Inspector' }).getByRole('group', { name: 'State' });
  await states.getByRole('button', { name: 'Pressed' }).click();
  await waitForSettled(page);
  expect(await link.evaluate(node => node.matches(':active'))).toBe(false);
  expect(await background()).toBe('rgb(0, 0, 255)');

  await page.getByRole('button', { name: 'Select element' }).click();
  await frame(page, 'Pocket Atlas').getByRole('heading', { level: 1 }).click({ force: true });
  await waitForSettled(page);
  await expect(states).toHaveCount(0);
  expect(await link.evaluate(node => node.hasAttribute('data-review-force-active'))).toBe(false);
});

test('a color can come from the theme by name, and only names that every selected variant has are offered', async ({ page }) => {
  await page.goto(board + '&path=/members');
  const heading = (variant: string) => page.frameLocator(`iframe[title="${variant} at 390 px"]`).getByRole('heading', { name: 'Member directory' });
  const color = (variant: string) => heading(variant).evaluate(node => getComputedStyle(node).color);
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const theme = inspector.getByRole('combobox', { name: 'Text color from the theme' });
  await page.getByRole('button', { name: 'Select element' }).click();
  await heading('Field Quest').click({ force: true });
  await waitForSettled(page);

  // The variant's own colors come first.
  await theme.click();
  await expect(page.getByRole('option').first()).toHaveText(/^quest-/);
  await page.getByRole('option', { name: 'quest-coral' }).click();
  await waitForSettled(page);
  await expect.poll(() => color('Field Quest')).toBe('rgb(255, 152, 119)');
  await expect(inspector.getByRole('region', { name: 'Text', exact: true })).toContainText('quest-coral');
  await expect(inspector.getByLabel('Text color', { exact: true })).toHaveValue('#ff9877');
  await expect(await edits(page, 'Field Quest')).toContainText('var(--quest-coral)');

  await inspector.getByRole('button', { name: 'All variants' }).click();
  await waitForSettled(page);
  await theme.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('option', { name: 'primary', exact: true })).toBeVisible();
  await expect(page.getByRole('option', { name: 'quest-coral' })).toHaveCount(0);
  await page.getByRole('option', { name: 'primary', exact: true }).click();
  await waitForSettled(page);
  await expect.poll(() => color('Pocket Atlas')).toBe('rgb(40, 103, 73)');
  expect(await color('Field Quest')).toBe('rgb(40, 103, 73)');
});
