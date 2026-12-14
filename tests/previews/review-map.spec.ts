import AxeBuilder from '@axe-core/playwright';
import { type Locator, type Page } from '@playwright/test';
import { experiences } from '../../src/workspace/experiences.dev';
import { layouts } from '../../src/workspace/review/map/map-state';
import { programActions as actionsFor } from '../../src/club-web/state-actions';
import { defaultCopy } from '../../src/pages/copy';
import { expect, test, waitForSettled } from '../support/browser';
import { paddingTop } from '../support/inspector';

const home = 'Club Web, Field Quest: Home';
const berlin = 'Club Web, Field Quest: Members in Berlin';
const noMatches = 'Club Web, Field Quest: No matches';
const tile = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** The toolbar group of the open page. */
const tools = (page: Page, name: string) => page.getByRole('group', { name, exact: true });
const zoom = (page: Page) => page.getByTitle('Zoom to 100% (0)');
const frame = (page: Page, title: string, width = 390) => page.frameLocator(`iframe[title="${title} at ${width} px"]`);
const pageFrame = (page: Page, name: string) => frame(page, name.replace('Club Web, ', '').replace(':', ','));
const mina = '[data-review-key="mina-rao"]';
const padding = (page: Page, name: string) => pageFrame(page, name).locator(mina).first().evaluate(node => getComputedStyle(node).paddingTop);

/** Waits until the tile, or the open page with `open`, is whole in the map's view. */
async function inView(page: Page, name: string, open = false) {
  await expect.poll(async () => {
    const box = await (open ? page.locator('.tile[data-open]') : tile(page, name)).boundingBox();
    const view = await page.locator('.map-view').boundingBox();
    return box && view && box.x >= view.x - 1 && box.y >= view.y - 1
      && box.x + box.width <= view.x + view.width + 1 && box.y + box.height <= view.y + view.height + 1;
  }).toBe(true);
}

async function openMap(page: Page, query = '') {
  await page.goto('/review/' + query);
  await waitForSettled(page);
}

async function open(page: Page, name: string) {
  await tile(page, name).click();
  await expect(tools(page, name)).toBeVisible();
  await waitForSettled(page);
}

/** Clicks with the real pointer. Playwright's own click misses in a scaled frame. */
async function press(page: Page, target: Locator) {
  await target.evaluate(node => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const point = await target.evaluate(node => {
    const iframe = window.frameElement as HTMLIFrameElement;
    const outer = iframe.getBoundingClientRect();
    const inner = node.getBoundingClientRect();
    const scale = outer.width / iframe.offsetWidth;
    return { x: outer.x + (inner.x + inner.width / 2) * scale, y: outer.y + (inner.y + inner.height / 2) * scale };
  });
  await page.mouse.click(point.x, point.y);
}

async function selectMina(page: Page, name: string) {
  await press(page, pageFrame(page, name).getByRole('link', { name: 'Mina Rao' }));
  await waitForSettled(page);
  await expect(page.getByRole('navigation', { name: 'Element path' })).toBeVisible();
}

test('the launcher opens a map with a live page for every named preview', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Review board' }).click();
  await waitForSettled(page);
  const names = experiences.flatMap(app => app.previews.flatMap(group => group.links.map(link => `${app.name}, ${group.name}: ${link.label}`)));
  await expect(page.locator('.tile iframe')).toHaveCount(names.length);
  for (const name of names) await inView(page, name);
  await expect(pageFrame(page, home).locator('#root')).toHaveAttribute('data-variant', 'field-quest');
  // The pages focus themselves when they load. The map keeps the keyboard.
  await expect(page.locator('.tile iframe:focus')).toHaveCount(0);
  await page.getByRole('button', { name: 'Desktop (1280 px)' }).click();
  await expect(frame(page, 'Field Quest, Home', 1280).getByRole('main')).toBeVisible();
  for (const name of names) await inView(page, name);
  await page.reload();
  await expect(page.locator('.tile iframe')).toHaveCount(names.length);
});

test('changing Map widths keeps the exact selection, scope and unfinished note', async ({ page }) => {
  await openMap(page);
  await open(page, berlin);
  await selectMina(page, berlin);
  await page.getByRole('navigation', { name: 'Element path' }).getByRole('button', { name: 'member-card (mina-rao)' }).click();
  const scope = page.getByRole('group', { name: 'Widths', exact: true });
  await scope.getByRole('button').last().click();
  const note = page.getByRole('textbox', { name: 'Note' });
  await note.fill('Keep this unfinished.');
  for (const [device, width] of [['Tablet', 768], ['Desktop', 1280], ['Phone', 390]] as const) {
    await page.getByRole('button', { name: `${device} (${width} px)` }).click();
    await waitForSettled(page);
    const card = frame(page, 'Field Quest, Members in Berlin', width).locator(mina).first();
    await expect(card).toHaveAttribute('data-review-selected', '');
    await expect(note).toHaveValue('Keep this unfinished.');
    await expect(scope.getByRole('button').last()).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.changes .row')).toHaveCount(0);
    await expect(page.locator('.inspector')).toContainText(`${width} ×`);
  }
});

test('Shift-click on a Map page builds a group that stays across widths and into Compare', async ({ page }) => {
  const mission = 'Club Web, Field Quest: Mission';
  await openMap(page);
  await open(page, mission);
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const picked = inspector.getByRole('list', { name: 'Selected elements' });
  const sectionIn = (width: number) => frame(page, 'Field Quest, Mission', width).locator('.narrow > section.section').first();
  await press(page, sectionIn(390).locator(':scope > svg'));
  await waitForSettled(page);
  await page.keyboard.down('Shift');
  await press(page, sectionIn(390).getByRole('heading', { level: 2 }));
  await page.keyboard.up('Shift');
  await waitForSettled(page);
  await expect(picked.getByRole('listitem')).toHaveText(['section.section › svg.lucide', 'section.section › h2']);
  const note = page.getByRole('textbox', { name: 'Note' });
  await note.fill('Keep this unfinished.');

  await page.getByRole('button', { name: 'Tablet (768 px)' }).click();
  await waitForSettled(page);
  await expect(picked.getByRole('listitem')).toHaveText(['section.section › svg.lucide', 'section.section › h2']);
  await expect(sectionIn(768).locator('[data-review-selected]')).toHaveCount(2);
  await expect(note).toHaveValue('Keep this unfinished.');

  // All variants selects one element in each variant, so a group does not offer it.
  await expect(inspector.getByRole('button', { name: 'All variants in Compare' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Compare variants' }).click();
  await waitForSettled(page);
  await expect(picked.getByRole('listitem')).toHaveText(['section.section › svg.lucide', 'section.section › h2']);
  await expect(frame(page, 'Field Quest', 768).locator('.narrow > section.section').first().locator('[data-review-selected]')).toHaveCount(2);

  // Shift-click on a selected element removes it. One element left: the full inspector returns.
  await frame(page, 'Field Quest', 768).locator('.narrow > section.section').first().locator(':scope > svg').click({ modifiers: ['Shift'], force: true });
  await waitForSettled(page);
  await expect(picked).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Element path' }).locator('[aria-current="true"]')).toHaveText('h2');
});

test('a page opens in place without a reload, and an edit stays visible after it closes', async ({ page }) => {
  await openMap(page);
  const before = await zoom(page).innerText();
  await pageFrame(page, berlin).locator('body').evaluate(() => { (window as { marker?: boolean }).marker = true; });
  await open(page, berlin);
  expect(await pageFrame(page, berlin).locator('body').evaluate(() => (window as { marker?: boolean }).marker)).toBe(true);
  await expect(page).toHaveURL(/preview=club-web-field-quest-members-in-berlin/);

  await selectMina(page, berlin);
  await page.getByRole('navigation', { name: 'Element path' }).getByRole('button', { name: 'member-card (mina-rao)' }).click();
  await (await paddingTop(page)).fill('41');
  await expect.poll(() => padding(page, berlin)).toBe('41px');

  // Select stays on: the next click selects another element and does not follow the link.
  await press(page, pageFrame(page, berlin).getByRole('heading', { name: 'Member directory' }));
  await waitForSettled(page);
  await expect(page.locator('.board-state')).toContainText('/members?place=Berlin');

  // Escape clears the selection, then closes the page. It works inside the page and on the board.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('navigation', { name: 'Element path' })).toHaveCount(0);
  await expect(tools(page, berlin)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tile(page, berlin)).toBeFocused();
  await expect(zoom(page)).toHaveText(before);
  await expect(page).not.toHaveURL(/preview=/);
  expect(await padding(page, berlin)).toBe('41px');
  expect(await padding(page, 'Club Web, Pocket Atlas: Members in Berlin')).not.toBe('41px');
  expect(await pageFrame(page, berlin).locator('body').evaluate(() => (window as { marker?: boolean }).marker)).toBe(true);
});

test('space controls remain inside the inspector after an edit on the map', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await openMap(page);
  await open(page, berlin);
  await selectMina(page, berlin);
  await page.getByRole('navigation', { name: 'Element path' }).getByRole('button', { name: 'member-card (mina-rao)' }).click();
  await (await paddingTop(page)).fill('41');
  await waitForSettled(page);
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const margin = inspector.getByRole('textbox', { name: 'Vertical margin' });
  await expect(inspector.getByRole('button', { name: 'Reset space' })).toBeVisible();
  const bounds = await inspector.boundingBox();
  const fieldBounds = await margin.boundingBox();
  expect(bounds && fieldBounds && fieldBounds.y + fieldBounds.height <= bounds.y + bounds.height).toBe(true);
});

test('Play uses the page, navigation clears the selection, and the tile shows its named page again', async ({ page }) => {
  await openMap(page);
  await open(page, berlin);
  await selectMina(page, berlin);
  await page.getByRole('textbox', { name: 'Note' }).fill('Use a larger name.');
  await tools(page, berlin).getByRole('button', { name: /^Play/ }).click();
  await press(page, pageFrame(page, berlin).getByRole('link', { name: 'Mina Rao' }));
  await expect(page.locator('.board-state')).toContainText('/members/mina-rao');
  await expect(page.getByRole('navigation', { name: 'Element path' })).toHaveCount(0);
  // The unsaved note is a draft now.
  await expect(page.locator('.changes .row').filter({ hasText: 'Use a larger name.' })).toHaveCount(1);

  // The keys change the mode from inside the page.
  await page.keyboard.press('ControlOrMeta+Shift+C');
  await expect(tools(page, berlin).getByRole('button', { name: /^Select elements/ })).toHaveAttribute('aria-pressed', 'true');
  await tools(page, berlin).getByRole('button', { name: 'Close page' }).click();
  await expect(tile(page, berlin)).toBeFocused();
  await expect(pageFrame(page, berlin).getByRole('heading', { name: 'Member directory' })).toBeVisible();
});

test('in Play, Escape belongs to the page', async ({ page }) => {
  const atlas = 'Club Web, Pocket Atlas: Home';
  await openMap(page);
  await open(page, atlas);
  await tools(page, atlas).getByRole('button', { name: /^Play/ }).click();
  await press(page, pageFrame(page, atlas).getByRole('button', { name: 'Open navigation' }));
  await expect(pageFrame(page, atlas).getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(pageFrame(page, atlas).getByRole('dialog')).toBeHidden();
  await expect(tools(page, atlas)).toBeVisible();
});

test('another tile of the same variant opens with no selection, and keeps the note as a draft', async ({ page }) => {
  await openMap(page);
  await open(page, berlin);
  await selectMina(page, berlin);
  await page.getByRole('textbox', { name: 'Note' }).fill('Check this card.');
  await tile(page, noMatches).click();
  await expect(tools(page, noMatches)).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Element path' })).toHaveCount(0);
  await expect(page.locator('.board-state')).toContainText('specialty=Retrieval');
  const row = page.locator('.changes .row').filter({ hasText: 'Check this card.' });
  await expect(row).toHaveCount(1);

  // The change opens its own tile again, with its element selected.
  await row.locator('summary').first().click();
  await row.getByRole('button', { name: /member-card/ }).first().click();
  await expect(tools(page, berlin)).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Element path' })).toBeVisible();
});

test('Compare keeps the route and the selected element, and Map opens the page with the element selected', async ({ page }) => {
  await openMap(page);
  await open(page, berlin);
  await selectMina(page, berlin);
  await page.getByRole('button', { name: 'Compare variants' }).click();
  await waitForSettled(page);
  await expect(page).toHaveURL(/variants=pocket-atlas%2Cfield-quest&path=%2Fmembers%3Fplace%3DBerlin/);
  await expect(frame(page, 'Field Quest').locator('[data-review-selected]')).toHaveCount(1);
  await expect(page.getByRole('navigation', { name: 'Element path' })).toBeVisible();

  // Map opens the selected variant's page, fitted to the view, and selects the element there again.
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  await waitForSettled(page);
  await expect(page).not.toHaveURL(/variants=/);
  await expect(tools(page, berlin)).toBeVisible();
  await inView(page, berlin, true);
  const selected = pageFrame(page, berlin).locator('[data-review-selected]');
  await expect(selected).toHaveCount(1);
  await expect(selected).toHaveText('Mina Rao');
  await expect(page.getByRole('navigation', { name: 'Element path' })).toBeVisible();

  // Escape clears the selection, then closes the page.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(tools(page, berlin)).toHaveCount(0);
  await expect(tile(page, berlin)).toBeVisible();

  // Without a selection, Map shows the map as it was.
  await page.getByRole('button', { name: 'Compare variants' }).click();
  await waitForSettled(page);
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  await expect(tile(page, berlin)).toBeVisible();
  await expect(tools(page, berlin)).toHaveCount(0);
});

test('All variants on a Map page opens Compare with the element selected in every variant', async ({ page }) => {
  await openMap(page);
  await open(page, berlin);
  await selectMina(page, berlin);
  await page.getByRole('button', { name: 'All variants in Compare' }).click();
  await waitForSettled(page);
  await expect(page).toHaveURL(/variants=pocket-atlas%2Cfield-quest&path=%2Fmembers%3Fplace%3DBerlin/);
  await expect(frame(page, 'Field Quest').locator('[data-review-selected=""]')).toHaveCount(1);
  await expect(frame(page, 'Pocket Atlas').locator('[data-review-selected="additional"]')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'All variants', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('a change on a page without a tile opens in Compare', async ({ page }) => {
  await openMap(page);
  await open(page, home);
  await tools(page, home).getByRole('button', { name: /^Play/ }).click();
  await press(page, pageFrame(page, home).getByRole('main').getByRole('link', { name: 'Find members' }));
  await expect(page.locator('.board-state')).toHaveText('/members');
  await tools(page, home).getByRole('button', { name: /^Select elements/ }).click();
  await selectMina(page, home);
  await page.getByRole('textbox', { name: 'Note' }).fill('A note on the directory.');
  await page.getByRole('button', { name: 'Save note' }).click();
  await tools(page, home).getByRole('button', { name: 'Close page' }).click();
  const row = page.locator('.changes .row').filter({ hasText: 'A note on the directory.' });
  await row.locator('summary').first().click();
  await row.getByRole('button', { name: /member-card/ }).first().click();
  await expect(page).toHaveURL(/variants=field-quest&path=%2Fmembers/);
  await expect(frame(page, 'Field Quest').locator('[data-review-selected]')).toHaveCount(1);
});

test('Email opens for viewing only and leaves the app as it is', async ({ page }) => {
  await openMap(page);
  const email = 'Email, Chapter announcement: Frame the problem';
  await open(page, email);
  await expect(page.locator('.panel')).toContainText('The board cannot edit this page.');
  await expect(tools(page, email).getByRole('button', { name: /^Play/ })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Changes · Club Web' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tile(page, email)).toBeFocused();
});

test('typing in the inspector stays exact while every page loads again', async ({ page }) => {
  await openMap(page);
  await open(page, berlin);
  await selectMina(page, berlin);
  await page.getByRole('textbox', { name: 'Note' }).click();
  await page.locator('.tile iframe').evaluateAll(nodes => nodes.forEach(node => (node as HTMLIFrameElement).contentWindow!.location.reload()));
  const text = 'The quick brown fox jumps over the lazy dog. '.repeat(2).trim();
  await page.keyboard.type(text, { delay: 25 });
  await expect(page.getByRole('textbox', { name: 'Note' })).toHaveValue(text);
});

test('a drag pans without opening a tile, and the wheel pans and zooms, also over an open page', async ({ page }) => {
  await openMap(page);
  const start = (await tile(page, home).boundingBox())!;
  const x = start.x + start.width / 2;
  const y = start.y + start.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 40, { steps: 4 });
  await page.mouse.up();
  await waitForSettled(page);
  const dragged = (await tile(page, home).boundingBox())!;
  expect(dragged.x - start.x).toBeCloseTo(60, 0);
  expect(dragged.y - start.y).toBeCloseTo(40, 0);
  await page.mouse.wheel(30, 20);
  await expect.poll(async () => Math.round((await tile(page, home).boundingBox())!.x - dragged.x)).toBe(-30);
  await expect(page).toHaveURL(/camera=/);
  await waitForSettled(page);
  const placed = (await tile(page, home).boundingBox())!;
  await page.reload();
  await waitForSettled(page);
  expect((await tile(page, home).boundingBox())!.x).toBeCloseTo(placed.x, -1);

  await open(page, home);
  const iframe = page.locator('.tile[data-open] iframe');
  const box = (await iframe.boundingBox())!;
  const percent = parseInt(await zoom(page).innerText());
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 200);
  await expect.poll(() => pageFrame(page, home).locator('html').evaluate(() => window.scrollY)).toBeGreaterThan(0);
  expect(parseInt(await zoom(page).innerText())).toBe(percent);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, 40);
  await page.keyboard.up('Control');
  await expect.poll(async () => parseInt(await zoom(page).innerText())).toBeLessThan(percent);
  // The browser zoom did not change.
  expect(await page.evaluate(() => window.visualViewport!.scale * window.devicePixelRatio)).toBe(1);
});

test('the keyboard moves between tiles, and the camera follows', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1200 });
  await openMap(page);
  await page.keyboard.press('0');
  await expect(zoom(page)).toHaveText('100%');
  await page.keyboard.press('ArrowRight');
  const [first, second] = experiences[0].previews[0].links.map(link => `Club Web, ${experiences[0].previews[0].name}: ${link.label}`);
  await expect(tile(page, first)).toBeFocused();
  await inView(page, first);
  await page.keyboard.press('ArrowRight');
  await expect(tile(page, second)).toBeFocused();
  await inView(page, second);
  await page.keyboard.press('Enter');
  await expect(tools(page, second)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(tools(page, second).getByRole('button', { name: /^Select elements/ })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(tools(page, second).getByRole('button', { name: /^Play/ })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(tile(page, second)).toBeFocused();
});

for (const width of [390, 1280]) {
  test(`the map has no horizontal overflow in a ${width} px window, and passes the accessibility scan`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openMap(page);
    const scan = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .exclude('iframe').analyze()).violations.map(violation => ({ rule: violation.id, targets: violation.nodes.map(node => node.target) }));
    expect(await scan()).toEqual([]);
    await open(page, home);
    expect(await scan()).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
}

test('a change of app finds the source of its text drafts, so Save can run', async ({ page }) => {
  await openMap(page);
  await open(page, berlin);
  await press(page, pageFrame(page, berlin).getByRole('heading', { name: 'Member directory' }));
  await waitForSettled(page);
  await page.getByRole('textbox', { name: 'Text', exact: true }).fill('Member directory, edited');
  await waitForSettled(page);
  // A board URL from before 2026-12-13 names the app. It still opens the app; new URLs have the app ID.
  await openMap(page, '?app=Twitter+profile');
  await expect(page.getByRole('heading', { name: 'Changes · Twitter profile' })).toBeVisible();
  await page.getByLabel('App').selectOption('Club Web');
  await waitForSettled(page);
  // Any answer of the queue counts: the source of this text can change.
  await expect(page.locator('.changes .text-group .plan')).toHaveText(/^(Saves|Needs an agent)/);
});

test('a note shows as a numbered pin on its closed tile, follows its element, and opens its page with the element selected', async ({ page }) => {
  await openMap(page);
  await open(page, berlin);
  await selectMina(page, berlin);
  await page.getByRole('navigation', { name: 'Element path' }).getByRole('button', { name: 'member-card (mina-rao)' }).click();
  await page.getByRole('textbox', { name: 'Note' }).fill('More room for the name');
  await page.getByRole('button', { name: 'Save note' }).click();
  await waitForSettled(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(tile(page, berlin)).toBeVisible();

  const pin = page.getByRole('button', { name: 'Note 1, Club Web, Members in Berlin: member-card (mina-rao), not sent' });
  await expect(pin).toHaveText('1');
  await expect(pin).toHaveAttribute('data-state', 'idle');
  // The point of the pin is at the top right corner of the card, inside it.
  const corner = async () => {
    const card = await pageFrame(page, berlin).locator(mina).evaluate(node => {
      const iframe = window.frameElement as HTMLIFrameElement;
      const outer = iframe.getBoundingClientRect();
      const box = node.getBoundingClientRect();
      const scale = outer.width / iframe.offsetWidth;
      return { x: outer.x + box.right * scale, y: outer.y + box.top * scale };
    });
    const box = (await pin.boundingBox())!;
    return Math.abs(box.x + box.width - card.x) < 4 && Math.abs(box.y - card.y) < 4;
  };
  await expect.poll(corner).toBe(true);
  const violations = (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).exclude('iframe').analyze())
    .violations.map(violation => ({ rule: violation.id, targets: violation.nodes.map(node => node.target) }));
  expect(violations).toEqual([]);
  // The page changes without a reload: the pin follows the card.
  await pageFrame(page, berlin).locator('body').evaluate(body => { body.style.paddingTop = '120px'; });
  await expect.poll(corner).toBe(true);
  const top = (await pin.boundingBox())!.y;
  await pageFrame(page, berlin).locator('body').evaluate(body => { body.style.paddingTop = ''; });
  await expect.poll(async () => (await pin.boundingBox())!.y).toBeLessThan(top - 5);
  await expect.poll(corner).toBe(true);

  // Pins of a tile are Tab stops only while the tile is the current one.
  await tile(page, home).focus();
  await expect(pin).toHaveAttribute('tabindex', '-1');
  await tile(page, berlin).focus();
  await expect(pin).not.toHaveAttribute('tabindex', '-1');
  await page.keyboard.press('Tab');
  await expect(pin).toBeFocused();
  await expect(page.locator('.tip-popup', { hasText: 'More room for the name' })).toBeVisible();

  await page.keyboard.press('Enter');
  await expect(tools(page, berlin)).toBeVisible();
  await expect(pin).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Element path' }).getByRole('button', { name: 'member-card (mina-rao)' }))
    .toHaveAttribute('aria-current', 'true');
  await expect(page.getByRole('group', { name: 'member-card (mina-rao)' })).toHaveAttribute('data-pinned', '');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('group', { name: 'member-card (mina-rao)' })).not.toHaveAttribute('data-pinned');
  await expect(pin).toBeVisible();
});

/** A stored note draft on a tile's page. */
function storedNote(tileName: string, id: string, element: { anchor: string; reviewId?: string; reviewKey?: string; label: string },
  options: { width?: number; action?: unknown } = {}) {
  const [app, rest] = [tileName.split(', ')[0]!, tileName.split(', ').slice(1).join(', ')];
  const [variantName, label] = rest.split(': ') as [string, string];
  const found = layouts[390].tiles.find(entry => entry.appName === app && entry.variant === variantName && entry.label === label)!;
  return {
    id, updatedAt: '2026-12-14T10:00:00Z', app: found.app, variant: found.id, variantName, routeId: null, path: found.path, url: '',
    scenario: found.scenario || null, theme: 'light', viewport: { width: options.width ?? 390, height: 844 },
    scope: { instances: 'one', media: '', interaction: 'base' }, action: options.action ?? null, style: null, text: null, group: null,
    note: `Note ${id}`,
    element: {
      reviewId: element.reviewId ?? null, reviewKey: element.reviewKey ?? null, anchor: element.anchor, path: '', similar: null, classed: null,
      selector: element.anchor, rule: '', label: element.label, text: '', source: null, state: null,
    },
  };
}

async function seedNotes(page: Page, notes: readonly unknown[], query = '') {
  await openMap(page, query);
  await page.evaluate(value => localStorage.setItem('review-board:changes', JSON.stringify(value)), notes);
  await page.reload();
  await waitForSettled(page);
}

const pinOf = (page: Page, number: number) => page.getByRole('button', { name: new RegExp(`^Note ${number}, `) });

test('a pin whose element does not show sits at the tile edge or in its corner, and opens the element where it is', async ({ page }) => {
  const live = 'Club Web, Pocket Atlas: Live';
  const recording = actionsFor(defaultCopy).find(action => action.id.startsWith('program.recording.'))!;
  await seedNotes(page, [
    storedNote(berlin, 'below', { anchor: '[data-review-id="member-card"][data-review-key="luca-meyer"]', reviewId: 'member-card', reviewKey: 'luca-meyer', label: 'member-card (luca-meyer)' }),
    storedNote(berlin, 'gone', { anchor: '[data-review-id="gone"]', reviewId: 'gone', label: 'gone' }),
    storedNote(home, 'desktop', { anchor: 'main', label: 'main' }, { width: 1280 }),
    storedNote(live, 'archive', { anchor: '#archive-player', label: 'archive player' }, { action: recording }),
  ]);
  // Numbers: Club Web rows in Changes order.
  await expect(pinOf(page, 1)).toHaveAttribute('data-place', 'below');
  await expect(pinOf(page, 1)).toHaveAccessibleName(/below the visible part$/);
  await expect(pinOf(page, 2)).toHaveAttribute('data-place', 'corner');
  await expect(pinOf(page, 2)).toHaveAccessibleName(/not on the page$/);
  await expect(pinOf(page, 3)).toHaveAttribute('data-place', 'corner');
  await expect(pinOf(page, 3)).toHaveAccessibleName(/made at desktop width$/);
  await expect(pinOf(page, 4)).toHaveAttribute('data-place', 'corner');
  await expect(pinOf(page, 4)).toHaveAccessibleName(`Note 4, Club Web, Live: archive player, not sent, in ${recording.label}`);
  // Each pin stays inside its tile.
  for (const [number, name] of [[1, berlin], [2, berlin], [3, home], [4, live]] as const) {
    const pin = (await pinOf(page, number).boundingBox())!;
    const box = (await page.locator('.tile', { has: tile(page, name) }).boundingBox())!;
    expect(pin.x >= box.x - 1 && pin.x + pin.width <= box.x + box.width + 1, `pin ${number} inside ${name}`).toBe(true);
  }

  // The closed frame never opens a state: the Live tile still shows its first tab.
  await expect(pageFrame(page, live).locator('#archive-player')).toHaveCount(0);
  await pinOf(page, 4).click();
  await expect(tools(page, live)).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Element path' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  await pinOf(page, 2).click();
  await expect(tools(page, berlin)).toBeVisible();
  await expect(page.getByRole('region', { name: /^Changes/ }).getByRole('status'))
    .toHaveText('The element of this change is not on the page. The source may have changed.', { timeout: 10_000 });
  await page.keyboard.press('Escape');

  await pinOf(page, 1).click();
  await expect(page.getByRole('navigation', { name: 'Element path' }).getByRole('button', { name: 'member-card (luca-meyer)' }))
    .toHaveAttribute('aria-current', 'true');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  // A note made at another width opens at its own width.
  await pinOf(page, 3).click();
  await expect(page.getByRole('button', { name: 'Desktop (1280 px)' })).toHaveAttribute('aria-pressed', 'true');
  await expect(tools(page, home)).toBeVisible();
});

test('pins: Shift+Tab returns to the tile, a drag from a pin pans, and a pin of the other app switches the app and keeps a typed note', async ({ page }) => {
  await seedNotes(page, [
    storedNote(berlin, 'mina', { anchor: mina, reviewId: 'member-card', reviewKey: 'mina-rao', label: 'member-card (mina-rao)' }),
  ]);
  const pin = pinOf(page, 1);
  await tile(page, berlin).focus();
  await page.keyboard.press('Tab');
  await expect(pin).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(tile(page, berlin)).toBeFocused();

  // A drag that starts on a pin pans the map and does not open the page.
  const before = await page.locator('.world').evaluate(node => node.style.transform);
  const box = (await pin.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 80, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => page.locator('.world').evaluate(node => node.style.transform)).not.toBe(before);
  await expect(page.locator('.tile[data-open]')).toHaveCount(0);

  // On a Twitter page, a typed note stays as a draft when a Club Web pin opens its page.
  await page.getByRole('combobox', { name: 'App' }).selectOption('twitter');
  await open(page, 'Twitter profile, Profile: With posts');
  await press(page, frame(page, 'Profile, With posts').getByRole('heading').first());
  await page.getByRole('textbox', { name: 'Note' }).fill('Keep this');
  // The open page fills the view. Fit all shows the Club Web tiles again.
  await page.getByRole('button', { name: 'Fit all (1)' }).click();
  await pin.click();
  await expect(tools(page, berlin)).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'App' })).toHaveValue('club-web');
  await page.getByRole('combobox', { name: 'App' }).selectOption('twitter');
  await expect(page.getByRole('region', { name: /^Changes/ })).toContainText('Keep this');
});
