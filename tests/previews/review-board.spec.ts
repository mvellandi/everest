import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { Story } from 'effect/ui/testing';
import { type FrameLocator, type Page } from '@playwright/test';
import type { Operation, QueueView, RequestRecord } from '../../src/workspace/review/queue/protocol';
import { sendQueueOperation } from '../../src/workspace/review/queue/client';
import { MemberCard } from '../../src/ui/content';
import { programActions as actionsFor, variantActions } from '../../src/club-web/state-actions';
import { defaultCopy, programTabs } from '../../src/pages/copy';
import { expect, test, waitForSettled } from '../support/browser';
import { paddingTop } from '../support/inspector';

const board = '/review/?variants=pocket-atlas,field-quest&width=390';
// Board tests read page text from its source definitions or from the page, so a reviewer's text edit does not break them.
// Pocket Atlas uses the default text.
const programActions = actionsFor(defaultCopy);
const tabName = (value: string) => defaultCopy[programTabs.find(tab => tab.value === value)!.label];

function frame(page: Page, variant: string, width = 390) {
  return page.frameLocator(`iframe[title="${variant} at ${width} px"]`);
}

function style(frame: FrameLocator, selector: string, property: string) {
  return frame.locator(selector).first().evaluate((node, name) => getComputedStyle(node).getPropertyValue(name), property);
}

const mina = '[data-review-key="mina-rao"]';

/** Opens the Edits row and returns one variant's edits in it. */
async function edits(page: Page, variant: string) {
  const row = page.getByRole('group', { name: 'Edits' });
  await expect(row).toBeVisible();
  if (!await row.locator('details').first().evaluate(element => element.hasAttribute('open'))) await row.locator('summary').first().click();
  return row.getByRole('region', { name: `${variant} edits` });
}
const luca = '[data-review-key="luca-meyer"]';

async function selectCard(page: Page, variant: string, card = mina) {
  await page.getByRole('button', { name: 'Select element' }).click();
  await frame(page, variant).locator(card).click({ force: true });
  const key = card.match(/"(.+)"/)![1];
  await page.getByRole('navigation', { name: 'Element path' }).getByRole('button', { name: `member-card (${key})` }).click();
}

test('the preview width icons switch both frames and keep the width in the URL', async ({ page }) => {
  await page.goto(board);
  const widths = page.getByRole('group', { name: 'Preview width' });
  const phone = widths.getByRole('button', { name: 'Phone (390 px)' });
  const tablet = widths.getByRole('button', { name: 'Tablet (768 px)' });
  const desktop = widths.getByRole('button', { name: 'Desktop (1280 px)' });
  await expect(widths.getByRole('button')).toHaveCount(3);
  await expect(phone).toHaveAttribute('aria-pressed', 'true');

  await tablet.hover();
  await waitForSettled(page);
  await expect(page.locator('.tip-popup', { hasText: 'Tablet (768 px)' })).toBeVisible();
  await tablet.click();
  await waitForSettled(page);
  await expect(tablet).toHaveAttribute('aria-pressed', 'true');
  await expect(widths.getByRole('button', { pressed: true })).toHaveCount(1);
  await expect(frame(page, 'Pocket Atlas', 768).getByRole('main')).toBeVisible();
  await expect(frame(page, 'Field Quest', 768).getByRole('main')).toBeVisible();

  await tablet.press('ArrowRight');
  await waitForSettled(page);
  await expect(desktop).toBeFocused();
  await desktop.press('Enter');
  await waitForSettled(page);
  await expect(page).toHaveURL(/[?&]width=1280(?:&|$)/);
  await expect(desktop).toHaveAttribute('aria-pressed', 'true');

  await page.reload();
  await expect(desktop).toHaveAttribute('aria-pressed', 'true');
  await expect(frame(page, 'Pocket Atlas', 1280).getByRole('main')).toBeVisible();
  await expect(frame(page, 'Field Quest', 1280).getByRole('main')).toBeVisible();
});

test('the journey Home, Directory, Member profile, Back stays aligned across variants', async ({ page }) => {
  await page.goto(board);
  const pocketAtlas = frame(page, 'Pocket Atlas');
  const fieldQuest = frame(page, 'Field Quest');
  await pocketAtlas.getByRole('main').getByRole('link', { name: 'Find members' }).click();
  await expect(fieldQuest.getByRole('heading', { name: 'Member directory' })).toBeVisible();
  await expect(page).toHaveURL(/path=%2Fmembers/);
  await waitForSettled(page);
  await expect(pocketAtlas.locator('#root[data-variant="pocket-atlas"] [data-review-key="mina-rao"]')).toBeVisible();
  await expect(fieldQuest.locator('#root[data-variant="field-quest"] [data-review-key="mina-rao"]')).toBeVisible();

  await fieldQuest.getByRole('link', { name: 'Mina Rao' }).click();
  await expect(pocketAtlas.getByRole('heading', { name: 'Mina Rao' })).toBeVisible();
  await expect(page.getByRole('status').first()).toHaveText('/members/mina-rao');

  await pocketAtlas.getByRole('link', { name: 'Member directory' }).click();
  await expect(fieldQuest.getByRole('heading', { name: 'Member directory' })).toBeVisible();
});

test('an inspector edit changes only the selected instance in the selected variant', async ({ page }) => {
  await page.goto(board + '&path=/members');
  const fieldQuest = frame(page, 'Field Quest');
  const pocketAtlas = frame(page, 'Pocket Atlas');
  await expect(pocketAtlas.getByRole('link', { name: 'Mina Rao' })).toBeVisible();
  const original = await style(fieldQuest, mina, 'padding-top');
  const atlasOriginal = await style(pocketAtlas, mina, 'padding-top');

  await selectCard(page, 'Field Quest');
  await expect(page.getByLabel('Inspector')).toContainText('MemberCard');
  await expect(page.getByLabel('Inspector')).toContainText('/MemberCard[mina-rao]');
  await expect(await paddingTop(page)).toHaveValue(String(Number.parseFloat(original)));

  await (await paddingTop(page)).fill('28');
  await expect.poll(() => style(fieldQuest, mina, 'padding-top')).toBe('28px');
  expect(await style(fieldQuest, mina, 'padding-bottom')).toBe(original);
  expect(await style(fieldQuest, luca, 'padding-top')).toBe(original);
  expect(await style(pocketAtlas, mina, 'padding-top')).toBe(atlasOriginal);

  await expect(await edits(page, 'Field Quest')).toContainText(`padding-top ${original} → 28px`);

  await page.getByLabel('Show changes in previews').uncheck();
  await expect.poll(() => style(fieldQuest, mina, 'padding-top')).toBe(original);
  await page.getByLabel('Show changes in previews').check();
  await expect.poll(() => style(fieldQuest, mina, 'padding-top')).toBe('28px');

  await page.getByRole('button', { name: 'Reset space' }).click();
  await expect.poll(() => style(fieldQuest, mina, 'padding-top')).toBe(original);
  await expect(page.getByRole('group', { name: 'Edits' })).toBeHidden();
});

test('a click in another preview adds its matching element to the selection, and each edit applies to both variants', async ({ page }) => {
  await page.goto(board + '&path=/members');
  const fieldQuest = frame(page, 'Field Quest');
  const pocketAtlas = frame(page, 'Pocket Atlas');
  const atlasCaption = page.locator('figcaption').filter({ hasText: 'Pocket Atlas' });
  await expect(pocketAtlas.getByRole('link', { name: 'Mina Rao' })).toBeVisible();
  await selectCard(page, 'Field Quest');
  await waitForSettled(page);
  await expect(atlasCaption).toContainText('click to select here too');

  // A click anywhere in the other preview selects the matching element there. The layer is fixed, so click
  // at its middle, which is in the board's viewport.
  const linkLayer = pocketAtlas.locator('#review-pick');
  const middle = async () => ({ x: 20, y: (await linkLayer.boundingBox())!.height / 2 });
  await linkLayer.click({ position: await middle() });
  await waitForSettled(page);
  await expect(pocketAtlas.locator(`${mina}[data-review-selected]`)).toHaveCount(1);
  await expect(fieldQuest.locator(`${mina}[data-review-selected]`)).toHaveAttribute('data-review-selected', '');
  await expect(pocketAtlas.locator(`${mina}[data-review-selected]`)).toHaveAttribute('data-review-selected', 'additional');
  await expect(pocketAtlas.locator(`${mina}[data-review-selected]`)).toHaveCSS('outline-color', 'rgb(37, 99, 166)');
  await expect(fieldQuest.locator(`${mina}[data-review-selected]`)).toHaveCSS('outline-color', 'rgb(228, 87, 46)');
  await expect(atlasCaption).toContainText('selected');
  await expect(atlasCaption).toContainText('additional');
  await expect(page.getByLabel('Inspector')).toContainText('Field Quest and Pocket Atlas');

  await (await paddingTop(page)).fill('29');
  await expect.poll(() => style(fieldQuest, mina, 'padding-top')).toBe('29px');
  await expect.poll(() => style(pocketAtlas, mina, 'padding-top')).toBe('29px');
  await expect(pocketAtlas.locator(`${mina}[data-review-selected]`)).toHaveAttribute('data-review-selected', 'additional');
  await expect(await edits(page, 'Pocket Atlas')).toContainText('→ 29px');
  await expect(await edits(page, 'Field Quest')).toContainText('→ 29px');

  // A second click removes the variant from the selection. Escape, also inside a preview, clears the selection.
  await linkLayer.click({ position: await middle() });
  await waitForSettled(page);
  await expect(pocketAtlas.locator('[data-review-selected]')).toHaveCount(0);
  await expect(atlasCaption).toContainText('click to select here too');
  await page.keyboard.press('Escape');
  await waitForSettled(page);
  await expect(page.getByLabel('Inspector')).toHaveCount(0);
  await expect(atlasCaption).not.toContainText('click to select');
});

test('a click selects the exact element, and the scope can include every instance', async ({ page }) => {
  await page.goto(board + '&path=/members');
  const fieldQuest = frame(page, 'Field Quest');
  await page.getByRole('button', { name: 'Select element' }).click();
  await fieldQuest.getByRole('link', { name: 'Mina Rao' }).click({ force: true });
  const path = page.getByRole('navigation', { name: 'Element path' });
  await expect(path.getByRole('button', { name: 'a', exact: true })).toHaveAttribute('aria-current', 'true');
  await expect(path.getByRole('button', { name: 'member-card (mina-rao)' })).toBeVisible();

  await page.getByRole('button', { name: 'Every member-card' }).click();
  await page.getByRole('textbox', { name: 'Font size', exact: true }).fill('31');
  const name = (key: string) => `[data-review-key="${key}"] .card-title a`;
  await expect.poll(() => style(fieldQuest, name('mina-rao'), 'font-size')).toBe('31px');
  expect(await style(fieldQuest, name('luca-meyer'), 'font-size')).toBe('31px');
});

test('opening a note for every member card selects the card that was selected, and the row shows its number', async ({ page }) => {
  await page.goto(board + '&path=/members');
  await selectCard(page, 'Field Quest', luca);
  await page.getByRole('button', { name: 'Every member-card' }).click();
  const row = await noteRow(page, 'member-card (luca-meyer)', 'Check the spacing');
  // The number is the row's pin on the Map.
  await expect(row.locator('.row-number')).toHaveText('1');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('navigation', { name: 'Element path' })).toHaveCount(0);

  await openRow(row);
  await row.getByRole('button', { name: 'member-card (luca-meyer)' }).click();
  const path = page.getByRole('navigation', { name: 'Element path' });
  await expect(path.getByRole('button', { name: 'member-card (luca-meyer)' })).toHaveAttribute('aria-current', 'true');
  await expect(page.getByRole('button', { name: 'Every member-card' })).toHaveAttribute('aria-pressed', 'true');
});

test('a width-scoped edit applies only to matching preview widths', async ({ page }) => {
  await page.goto(board + '&path=/members');
  const fieldQuest = frame(page, 'Field Quest');
  await selectCard(page, 'Field Quest');
  await page.getByRole('group', { name: 'Widths' }).getByRole('button', { name: 'Desktop (≥ 1025 px)' }).click();
  await (await paddingTop(page)).fill('28');
  await expect(await edits(page, 'Field Quest')).toContainText('Desktop');
  expect(await style(fieldQuest, mina, 'padding-top')).not.toBe('28px');
});

test('a failed local write keeps the note and reports recovery on the next save', async ({ page }) => {
  await page.goto(board + '&path=/members');
  await selectCard(page, 'Field Quest');
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key !== 'review-board:changes') return write.call(this, key, value);
      Storage.prototype.setItem = write;
      throw new DOMException('Storage full', 'QuotaExceededError');
    };
  });
  const note = page.getByRole('textbox', { name: 'Note' });
  const save = page.getByRole('button', { name: 'Save note' });
  await note.fill('Keep this draft.');
  await save.click();
  await waitForSettled(page);
  await expect(status(page)).toContainText('Could not update browser storage');
  await expect(page.locator('.changes .row')).toContainText('Keep this draft.');
  await note.fill('Save this draft.');
  await save.click();
  await waitForSettled(page);
  await expect(status(page)).toHaveText('Note saved.');
  await expect(status(page)).toHaveAttribute('data-tone', 'success');
});

test('changes accumulate across pages and survive a reload; edits and notes get separate rows', async ({ page }) => {
  await page.goto(board + '&path=/members');
  await selectCard(page, 'Field Quest');
  await (await paddingTop(page)).fill('28');

  await page.getByRole('button', { name: 'Clear selection' }).click();
  await frame(page, 'Field Quest').getByRole('link', { name: 'Mina Rao' }).click();
  await expect(frame(page, 'Field Quest').getByRole('heading', { name: 'Mina Rao' })).toBeVisible();
  await page.getByRole('button', { name: 'Select element' }).click();
  await frame(page, 'Field Quest').locator('[data-review-id="member-profile"]').click({ position: { x: 4, y: 4 }, force: true });
  await page.getByRole('navigation', { name: 'Element path' }).getByRole('button', { name: 'member-profile (mina-rao)' }).click();
  await page.getByRole('textbox', { name: 'Gap', exact: true }).fill('48');
  await page.getByRole('textbox', { name: 'Note' }).fill('Move the avatar above the name at phone width.');
  await page.getByRole('button', { name: 'Save note' }).click();
  await expect(page.getByRole('region', { name: 'Changes', exact: true }).getByRole('status')).toHaveText('Note saved.');

  await page.reload();
  const row = page.getByRole('group', { name: 'Edits' });
  await expect(row.getByText('Edits · 2')).toBeVisible();
  await expect(row.getByRole('button', { name: 'Save edits' })).toBeVisible();
  await expect((await edits(page, 'Field Quest')).getByRole('listitem')).toHaveCount(2);
  const note = page.getByRole('group', { name: 'member-profile (mina-rao)' });
  await expect(note).toContainText('not sent');
  await expect(note.getByRole('button', { name: 'Send to the agent' })).toBeVisible();
  await expect(note.locator('.row-actions .state-button')).toHaveCount(2);
  // The row names the agent that a note goes to (tests/support/agents.json).
  await note.locator('summary').click();
  await expect(note.getByText('Agent: claude-opus-5-5 · effort high · full procedure')).toBeVisible();

  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('review-board:changes') ?? '[]'));
  expect(stored.map((change: { path: string }) => change.path)).toEqual(['/members', '/members/mina-rao', '/members/mina-rao']);
  expect(stored[0]).toMatchObject({
    routeId: 'members',
    element: {
      reviewId: 'member-card', reviewKey: 'mina-rao', selector: '[data-review-id="member-card"][data-review-key="mina-rao"]',
      rule: expect.stringMatching(/^\.[\w-]/),
      source: { component: 'MemberCard', file: null, line: null, instancePath: expect.stringContaining('/MemberCard[mina-rao]') },
    },
    scope: { instances: 'one', media: '' },
    style: { property: 'padding-top', after: '28px' },
  });
  expect(stored[2]).toMatchObject({ style: null, note: 'Move the avatar above the name at phone width.' });

  // Each change records the owning instance's state. Its log entries replay to that state.
  const state = stored[0].element.state;
  expect(state).toMatchObject({
    component: 'MemberCard', path: stored[0].element.source.instancePath, seq: expect.any(Number), session: expect.any(String),
  });
  expect(state.entries.length).toBeGreaterThan(0);
  const replay = Story.fromLog(MemberCard, state.entries, { path: state.path });
  expect(replay.divergence).toBeUndefined();
  expect(replay.props.member.slug).toBe('mina-rao');
  expect(stored[1].element.state).toMatchObject({ component: 'MemberPage' });

  // Choosing a change opens its page and selects its element.
  await (await edits(page, 'Field Quest')).getByRole('button', { name: 'member-card (mina-rao)', exact: true }).click();
  await expect(page).toHaveURL(/path=%2Fmembers&|path=%2Fmembers$/);
  await expect(page.getByRole('navigation', { name: 'Element path' }).getByRole('button', { name: 'member-card (mina-rao)' })).toHaveAttribute('aria-current', 'true');
  await expect(await paddingTop(page)).toHaveValue('28');
});

test('a preview with a scenario opens the same state in the board and in a fresh tab', async ({ page, context }) => {
  await page.goto(board);
  await page.getByLabel('Start from').selectOption({ label: 'Long member profile' });
  await expect(page).toHaveURL(/scenario=long-profile/);
  for (const variant of ['Pocket Atlas', 'Field Quest']) {
    await expect(frame(page, variant).getByRole('heading', { name: 'Mina Rao-Lindqvist Abernathy' })).toBeVisible();
  }

  const reopened = await context.newPage();
  await reopened.goto(page.url());
  await expect(frame(reopened, 'Field Quest').getByRole('heading', { name: 'Mina Rao-Lindqvist Abernathy' })).toBeVisible();

  const href = await page.getByRole('link', { name: 'Open in tab' }).last().getAttribute('href');
  const tab = await context.newPage();
  await tab.goto(href!);
  await expect(tab.getByRole('heading', { name: 'Mina Rao-Lindqvist Abernathy' })).toBeVisible();
});

test('a route that only some variants have gives them focus and puts the others on standby', async ({ page }) => {
  await page.goto('/review/?variants=pocket-atlas,reading-room&width=390&path=/');
  const pocketAtlas = frame(page, 'Pocket Atlas');
  const readingRoom = page.locator('iframe[title="Reading Room at 390 px"]');
  await expect(readingRoom.contentFrame().getByRole('heading', { level: 1 })).toBeVisible();
  await expect(readingRoom.contentFrame().locator('#root')).toHaveAttribute('data-variant', 'reading-room');

  await pocketAtlas.getByRole('main').getByRole('link', { name: 'Find members' }).click();
  await expect(pocketAtlas.getByRole('heading', { name: 'Member directory' })).toBeVisible();
  const standby = page.getByRole('note', { name: 'Reading Room standby' });
  await expect(standby).toContainText('Reading Room has no page for this route.');
  await expect(page.getByRole('status').first()).toContainText('focus: Pocket Atlas');
  // The board sends no navigation to a variant on standby.
  expect(await readingRoom.evaluate(node => (node as HTMLIFrameElement).contentWindow!.location.hash)).toBe('#/');

  await standby.getByRole('button', { name: 'Return all variants to /' }).click();
  await expect(standby).toBeHidden();
  await expect(pocketAtlas.getByRole('heading', { name: 'Member directory' })).toBeHidden();
});

test('a variant without the record for a shared route waits on standby', async ({ page }) => {
  await page.goto(board + '&path=/members/mina-rao');
  const fieldQuest = page.locator('iframe[title="Field Quest at 390 px"]');
  await expect(fieldQuest.contentFrame().getByRole('heading', { name: 'Mina Rao' })).toBeVisible();

  // Simulate a variant whose data has no record for this page.
  await fieldQuest.evaluate(node => {
    const doc = (node as HTMLIFrameElement).contentDocument!;
    const marker = doc.createElement('div');
    marker.dataset.reviewId = 'not-found';
    marker.id = 'test-not-found';
    doc.querySelector('main')!.append(marker);
  });
  const standby = page.getByRole('note', { name: 'Field Quest standby' });
  await expect(standby).toContainText('Field Quest has no record for this page.');
  await expect(page.getByRole('status').first()).toContainText('focus: Pocket Atlas');

  await fieldQuest.evaluate(node => (node as HTMLIFrameElement).contentDocument!.getElementById('test-not-found')!.remove());
  await expect(standby).toBeHidden();
});

test('a redirect in a following variant does not move the leading variant', async ({ page }) => {
  await page.goto('/review/?variants=pocket-atlas,reading-room&width=390&path=/');
  const pocketAtlas = frame(page, 'Pocket Atlas');
  await pocketAtlas.getByRole('main').getByRole('link', { name: 'Read the book' }).first().click();
  await expect(page).toHaveURL(/path=%2Fbook/);
  // Reading Room redirects /book to its contents page. Pocket Atlas stays on /book.
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/path=%2Fbook/);
  expect(await page.locator('iframe[title="Pocket Atlas at 390 px"]').evaluate(node => (node as HTMLIFrameElement).contentWindow!.location.hash)).toBe('#/book');
});

test('the Twitter profile variants can be compared and inspected', async ({ page }) => {
  await page.goto(board);
  await page.getByLabel('App').selectOption('Twitter profile');
  const profile = frame(page, 'Profile');
  await expect(profile.getByRole('heading', { name: 'Big Tech Club', exact: true })).toBeVisible();
  await expect(frame(page, 'Live Desk').locator('body')).not.toBeEmpty();

  await page.getByLabel('Start from').selectOption({ label: 'No posts' });
  await expect(page).toHaveURL(/scenario=empty-profile/);

  await page.getByRole('button', { name: 'Select element' }).click();
  await frame(page, 'Profile').getByRole('heading', { name: 'Big Tech Club', exact: true }).click({ force: true });
  await page.getByLabel('Text color', { exact: true }).fill('#c80000');
  await expect.poll(() => style(frame(page, 'Profile'), 'h1, h2', 'color')).toBe('rgb(200, 0, 0)');

  // The default design is in shared files (no variant folder, npm run review:contract): Save says so and writes nothing.
  await waitForSettled(page);
  await page.getByRole('region', { name: 'Changes', exact: true }).getByRole('button', { name: 'Save edits' }).click();
  await expect(status(page)).toHaveText('Profile has no folder of its own, so Save cannot write its styles. Remove its style edits, or describe the change in a note for an agent.');
});

test('Save refuses an edit that would not show after Save, because a stronger source rule wins over the saved rule', async ({ page }) => {
  await page.goto(board + '&path=%2Fmission');
  const quest = frame(page, 'Field Quest');
  const section = quest.locator('.narrow > section.section').first();
  const changes = page.getByRole('region', { name: 'Changes', exact: true });
  // A source rule that is more specific than the rule that Save records for the paragraph (`:not(#id)` counts as an ID).
  await section.locator('p.intro').evaluate(node => {
    const style = node.ownerDocument.createElement('style');
    style.textContent = '.narrow p.intro:not(#review-test) { color: rgb(1, 2, 3); }';
    node.ownerDocument.head.prepend(style);
  });
  const color = (selector: string) => section.locator(selector).evaluate(node => getComputedStyle(node).color);
  for (const [selector, value] of [['p.intro', '#c80000'], ['h2', '#007a00']]) {
    await page.getByRole('button', { name: 'Select element' }).click();
    await section.locator(selector).click({ force: true });
    await waitForSettled(page);
    await page.getByLabel('Text color', { exact: true }).fill(value);
    await waitForSettled(page);
  }
  // The draft has !important, so the preview shows it anyway.
  await expect.poll(() => color('p.intro')).toBe('rgb(200, 0, 0)');

  const row = changes.getByRole('group', { name: 'Edits' });
  await row.locator('summary').first().click();
  const item = (label: string) => row.getByRole('listitem').filter({ has: page.getByRole('button', { name: label, exact: true }) });
  await expect(item('main › p.intro')).toContainText('Does not show after Save: a stronger rule wins.');
  await expect(item('main › h2')).not.toContainText('Does not show after Save');
  await row.getByRole('button', { name: 'Save edits' }).click();
  await expect(status(page)).toHaveText('1 edit would not show after Save, because a stronger rule in the source wins: main › p.intro. Remove it, or describe the change in a note for an agent.');

  // Without that edit, Save goes on (the test queue stops before it writes).
  await row.getByRole('button', { name: 'Remove change to main › p.intro' }).click();
  await waitForSettled(page);
  await row.getByRole('button', { name: 'Save edits' }).click();
  await waitForSettled(page);
  await expect(status(page)).toHaveText('The test queue does not save edits.');
});

for (const width of [390, 1280]) {
  test(`the board has no horizontal overflow in a ${width} px window`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/review/?variants=pocket-atlas,field-quest&width=1280');
    await expect(frame(page, 'Field Quest', 1280).getByRole('heading', { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}

test('the inspector resolves member ownership again after a preview remount', async ({ page }) => {
  await page.goto(board + '&path=/members');
  const preview = (width: number) => page.locator(`iframe[title="Field Quest at ${width} px"]`);
  const select = async (width: number) => {
    await page.getByRole('button', { name: 'Select element' }).click();
    await preview(width).contentFrame().locator(mina).click({ position: { x: 4, y: 4 }, force: true });
    await expect(page.getByLabel('Inspector')).toContainText('/MemberCard[mina-rao]');
    return preview(width).evaluate((element: HTMLIFrameElement) => element.contentWindow?.workspaceBridge?.root.session);
  };
  const first = await select(390);
  expect(first).toBeTruthy();
  await page.getByRole('button', { name: 'Tablet (768 px)' }).click();
  await waitForSettled(page);
  await expect(preview(390)).toHaveCount(0);
  const second = await select(768);
  expect(second).toBeTruthy();
  expect(second).not.toBe(first);
});

function queueCli<T>(baseURL: string, type: Operation['type'], input?: unknown, expectedExit = 0): T {
  const result = spawnSync(process.execPath, ['--experimental-strip-types', 'scripts/review-queue.ts', type], {
    input: input === undefined ? undefined : JSON.stringify(input),
    env: { ...process.env, EVEREST_REVIEW_URL: baseURL, NODE_NO_WARNINGS: '1' },
    encoding: 'utf8', timeout: 10_000,
  });
  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(expectedExit);
  return JSON.parse(expectedExit ? result.stderr : result.stdout);
}

const status = (page: Page) => page.getByRole('region', { name: 'Changes', exact: true }).getByRole('status');

/** Saves a note on the selection and returns its row, which waits for Send. */
async function noteRow(page: Page, label: string, note: string) {
  await page.getByRole('textbox', { name: 'Note' }).fill(note);
  await page.getByRole('button', { name: 'Save note' }).click();
  await waitForSettled(page);
  const row = page.getByRole('group', { name: label }).filter({ hasText: note });
  await expect(row).toContainText('not sent');
  return row;
}

async function openRow(row: ReturnType<Page['getByRole']>) {
  const details = row.locator('details').first();
  if (!await details.evaluate(element => element.hasAttribute('open'))) await details.locator('summary').first().click();
}

/** Opens History and the request with the text. */
async function historyRequest(page: Page, text: string) {
  const history = page.getByRole('region', { name: 'History' });
  const summary = history.locator('details').first();
  if (!await summary.evaluate(element => element.hasAttribute('open'))) await summary.locator('summary').first().click();
  const request = history.locator('details.request:not(.batch)').filter({ hasText: text }).last();
  await request.locator('summary').click();
  return request;
}

const fieldDirectory = '/club-web/?variant=field-quest#/members';

test('Send gives a note to the agent as its own batch; Withdraw moves it to History; Edit and resubmit brings it back', async ({ page, baseURL }) => {
  const base = baseURL!;
  await page.goto(board + '&path=/members');
  await selectCard(page, 'Field Quest');
  await page.getByRole('group', { name: 'Widths' }).getByRole('button', { name: 'Phone (≤ 480 px)' }).click();
  const note = 'Give the card more room at phone width.';
  const row = await noteRow(page, 'member-card (mina-rao)', note);
  await expect(row.locator('.row-actions .state-button')).toHaveCount(2);

  await row.getByRole('button', { name: 'Send to the agent' }).click();
  await waitForSettled(page);
  await expect(status(page)).toHaveText('Sent to the agent.');
  await expect(row).toContainText('waiting for the agent');
  await expect(row.getByRole('button', { name: 'Waiting for the agent' })).toHaveAttribute('data-state', 'processing');
  const view = queueCli<QueueView>(base, 'history');
  const [batch] = view.batches;
  expect(batch).toMatchObject({ kind: 'agent', status: 'queued', scope: 'variant/club-web/field-quest', input: { kind: 'note', variants: ['field-quest'] } });
  const request = view.requests.find(record => batch.kind === 'agent' && record.id === batch.input.requests[0].id)!;
  expect(request.submission.changes[0]).toMatchObject({
    url: fieldDirectory, theme: 'light', routeId: 'members', viewport: { width: 390, height: 844 },
    scope: { instances: 'one', media: '(max-width: 480px)' }, element: { reviewKey: 'mina-rao', state: { component: 'MemberCard' } }, note,
  });
  expect(queueCli<RequestRecord>(base, 'submit', { submission: request.submission })).toEqual(request);
  // The test queue gives out no worktrees.
  const ref = { id: batch.id, revision: batch.revision };
  expect(queueCli<{ error: string }>(base, 'claimBatch', { ref, worker: 'test' }, 1).error).toContain('does not give out worktrees');

  // Withdraw closes the batch. The note does not come back to Changes, also after a reload.
  await row.getByRole('button', { name: 'Withdraw' }).click();
  await waitForSettled(page);
  await expect(page.getByRole('group', { name: 'member-card (mina-rao)' })).toHaveCount(0);
  await page.reload();
  await waitForSettled(page);
  await expect(page.getByRole('group', { name: 'member-card (mina-rao)' })).toHaveCount(0);
  const item = await historyRequest(page, note);
  await expect(item).toContainText('withdrawn');
  await item.getByRole('button', { name: 'Edit and resubmit' }).click();
  await waitForSettled(page);
  const again = page.getByRole('group', { name: 'member-card (mina-rao)' });
  await expect(again).toContainText('not sent');
  await again.getByRole('button', { name: 'Send to the agent' }).click();
  await waitForSettled(page);
  expect(queueCli<QueueView>(base, 'history').requests.find(record => record.id === request.id)?.revision).toBe(2);
  const [next] = queueCli<{ batch: { id: string; revision: number } }[]>(base, 'list');
  await sendQueueOperation(base, { type: 'withdrawBatch', ref: { id: next.batch.id, revision: next.batch.revision } });
});

test('both Field Quest trail links can be selected and sent as one scope', async ({ page, context, baseURL }) => {
  await page.goto(board);
  const fieldQuest = frame(page, 'Field Quest');
  const trails = fieldQuest.locator('.quest-trails > a');
  const book = trails.filter({ hasText: 'Read the book' });
  const members = trails.filter({ hasText: 'Find members' });
  await expect(trails).toHaveCount(2);

  await page.getByRole('button', { name: 'Select element' }).click();
  await members.click({ position: { x: 5, y: 5 }, force: true });
  await waitForSettled(page);
  await expect(members).toHaveAttribute('data-review-selected', '');
  await expect(book).not.toHaveAttribute('data-review-selected', '');

  await page.getByRole('button', { name: 'Every trail-link' }).click();
  await waitForSettled(page);
  await expect(page.getByLabel('Inspector')).toContainText('2 elements in Field Quest');
  await expect(fieldQuest.locator('[data-review-selected]')).toHaveCount(2);
  await expect(frame(page, 'Pocket Atlas').locator('[data-review-selected]')).toHaveCount(0);

  const note = 'Place the icon and heading on the same line in both links.';
  const row = await noteRow(page, 'trail-link (members)', note);
  await row.getByRole('button', { name: 'Send to the agent' }).click();
  await waitForSettled(page);
  await openRow(row);
  await expect(row.getByRole('listitem').filter({ hasText: note })).toContainText('every trail-link');
  const request = queueCli<QueueView>(baseURL!, 'history').requests.find(record => record.submission.changes.some(change => change.note === note));
  expect(request?.submission.changes).toEqual([expect.objectContaining({
    variant: 'field-quest',
    note,
    scope: { instances: 'all', media: '', interaction: 'base' },
    element: expect.objectContaining({ selector: '[data-review-id="trail-link"]', rule: '.quest-home a' }),
  })]);

  const change = request!.submission.changes[0];
  const preview = await context.newPage();
  await preview.goto(change.url);
  await waitForSettled(preview);
  await expect(preview.locator(change.element.selector)).toHaveText([/Read the book/, /Find members/]);
  await expect(preview.locator('.field-quest ' + change.element.rule)).toHaveCount(2);
  await preview.close();
  for (const listed of queueCli<{ batch: { id: string; revision: number } }[]>(baseURL!, 'list')) {
    await sendQueueOperation(baseURL!, { type: 'withdrawBatch', ref: { id: listed.batch.id, revision: listed.batch.revision } });
  }
});

test('each note is its own row, and Send sends only that note', async ({ page, baseURL }) => {
  await page.goto(board + '&path=/members');
  const notes = { 'Field Quest': 'A note for Field Quest.', 'Pocket Atlas': 'A note for Pocket Atlas.' };
  const rows = [];
  for (const [variant, note] of Object.entries(notes)) {
    await selectCard(page, variant);
    rows.push(await noteRow(page, 'member-card (mina-rao)', note));
  }
  await rows[0].getByRole('button', { name: 'Send to the agent' }).click();
  await waitForSettled(page);
  await expect(rows[0]).toContainText('waiting for the agent');
  await expect(rows[1]).toContainText('not sent');
  const sent = queueCli<QueueView>(baseURL!, 'history').requests.filter(request =>
    Object.values(notes).includes(request.submission.changes[0].note ?? ''));
  expect(sent.map(request => request.submission.variant)).toEqual(['field-quest']);
  for (const listed of queueCli<{ batch: { id: string; revision: number } }[]>(baseURL!, 'list')) {
    await sendQueueOperation(baseURL!, { type: 'withdrawBatch', ref: { id: listed.batch.id, revision: listed.batch.revision } });
  }
});

test('Base and Hover drafts of one property stay separate edits and reopen in their state', async ({ page }) => {
  await page.goto(board);
  const atlas = frame(page, 'Pocket Atlas');
  const button = atlas.getByRole('link', { name: 'Explore the landscape' });
  const background = () => button.evaluate(node => getComputedStyle(node).backgroundColor);
  const realHover = () => button.evaluate(node => node.matches(':hover'));
  // Turn off transitions in the preview, so each value is final when the test reads it.
  const still = () => atlas.locator('body').evaluate(body => {
    const sheet = body.ownerDocument.createElement('style');
    sheet.textContent = '*, *::before, *::after { transition: none !important; }';
    body.ownerDocument.head.append(sheet);
  });
  await still();
  await button.hover();
  // The style applies after the next frame, which can be late when other tests use the machine. A value with an
  // alpha below 1 is a frame of the hover fade: wait for the opaque end value.
  await expect.poll(background).toMatch(/^rgb\(/);
  const hovered = await background();
  await page.mouse.move(0, 0);
  await expect.poll(background).toBe('rgba(0, 0, 0, 0)');

  await page.getByRole('button', { name: 'Select element' }).click();
  await button.click({ force: true });
  await waitForSettled(page);
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const states = inspector.getByRole('group', { name: 'State' });
  const fill = inspector.getByRole('region', { name: 'Fill' });
  await expect(states.getByRole('button', { name: 'Base' })).toHaveAttribute('aria-pressed', 'true');
  await expect(fill.getByRole('button', { name: 'Add fill' })).toBeVisible();

  // The forced Hover shows the same fill as a real pointer hover.
  await states.getByRole('button', { name: 'Hover' }).click();
  await waitForSettled(page);
  expect(await realHover()).toBe(false);
  expect(await background()).toBe(hovered);
  await fill.getByLabel('Fill color', { exact: true }).fill('#ff0000');
  await waitForSettled(page);
  await expect.poll(background).toBe('rgb(255, 0, 0)');

  await states.getByRole('button', { name: 'Base' }).click();
  await waitForSettled(page);
  await expect.poll(background).toBe('rgba(0, 0, 0, 0)');
  await fill.getByRole('button', { name: 'Add fill' }).click();
  await waitForSettled(page);
  await expect.poll(background).toBe('rgb(255, 255, 255)');

  const drafts = await edits(page, 'Pocket Atlas');
  await expect(drafts.locator('li')).toHaveCount(2);
  await expect(drafts.locator('li').filter({ hasText: 'hover' })).toContainText('#ff0000');
  await button.hover();
  await expect.poll(background).toBe('rgb(255, 0, 0)');
  await page.mouse.move(0, 0);
  await expect.poll(background).toBe('rgb(255, 255, 255)');
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('review-board:changes')!));
  expect(Object.fromEntries(stored.map((change: { scope: { interaction: string }; style: unknown }) => [change.scope.interaction, change.style]))).toEqual({
    base: { property: 'background-color', before: 'rgba(0, 0, 0, 0)', after: '#ffffff' },
    hover: { property: 'background-color', before: hovered, after: '#ff0000' },
  });

  // After a reload, each edit reopens in its state.
  await page.reload();
  await waitForSettled(page);
  await still();
  const reopened = await edits(page, 'Pocket Atlas');
  await reopened.locator('li').filter({ hasText: 'hover' }).getByRole('button', { name: 'main › a.button', exact: true }).click();
  await waitForSettled(page);
  await expect(states.getByRole('button', { name: 'Hover' })).toHaveAttribute('aria-pressed', 'true');
  await expect(fill.getByLabel('Fill color', { exact: true })).toHaveValue('#ff0000');
  await expect.poll(background).toBe('rgb(255, 0, 0)');
  await reopened.locator('li').filter({ hasNotText: 'hover' }).getByRole('button', { name: 'main › a.button', exact: true }).click();
  await waitForSettled(page);
  await expect(states.getByRole('button', { name: 'Base' })).toHaveAttribute('aria-pressed', 'true');
  await expect(fill.getByLabel('Fill color', { exact: true })).toHaveValue('#ffffff');
  await expect.poll(background).toBe('rgb(255, 255, 255)');
});

test('an element in the Archive tab records its declared state, reopens it, and reports a missing tab', async ({ page }) => {
  await page.goto(board + '&path=/live');
  const atlas = frame(page, 'Pocket Atlas');
  const tabs = atlas.getByRole('tablist', { name: defaultCopy.liveTabsLabel });
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const shownIn = inspector.locator('.component-state');
  const archiveHeading = atlas.getByRole('tabpanel', { name: tabName('archive') }).getByRole('heading', { level: 2 }).first();
  const pick = async (target: ReturnType<FrameLocator['getByRole']>) => {
    await page.getByRole('button', { name: 'Select element' }).click();
    await target.click({ force: true });
    await waitForSettled(page);
  };

  // Mouse: the reviewer opens Archive in the preview, then selects an element in its panel.
  await tabs.getByRole('tab', { name: tabName('archive') }).click();
  await waitForSettled(page);
  await pick(archiveHeading);
  await expect(shownIn).toHaveText('Shows in Archive tab');
  // The page heading outside the tabs shows without a component state.
  await pick(atlas.getByRole('heading', { level: 1 }));
  await expect(shownIn).toHaveCount(0);

  // Keyboard: return to Live, select in its panel, then open Archive again.
  await tabs.getByRole('tab', { name: tabName('archive') }).focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await waitForSettled(page);
  await expect(tabs.getByRole('tab', { name: tabName('live') })).toHaveAttribute('aria-selected', 'true');
  await pick(atlas.getByRole('tabpanel', { name: tabName('live') }).getByRole('heading', { level: 2 }).first());
  await expect(shownIn).toHaveText('Shows in Live tab');
  await tabs.getByRole('tab', { name: tabName('live') }).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await waitForSettled(page);
  await pick(archiveHeading);
  await expect(shownIn).toHaveText('Shows in Archive tab');

  await inspector.getByLabel('Text color', { exact: true }).fill('#ff0000');
  await waitForSettled(page);
  const color = () => archiveHeading.evaluate(node => getComputedStyle(node).color);
  await expect.poll(color).toBe('rgb(255, 0, 0)');
  const drafts = await edits(page, 'Pocket Atlas');
  await expect(drafts.locator('li')).toHaveCount(1);
  await expect(drafts.locator('li')).toContainText('Archive tab');

  // A new board session starts on the Live tab. Opening the change opens Archive before it selects the heading.
  await page.reload();
  await waitForSettled(page);
  await expect(tabs.getByRole('tab', { name: tabName('live') })).toHaveAttribute('aria-selected', 'true');
  await (await edits(page, 'Pocket Atlas')).locator('li').getByRole('button', { name: 'main › h2', exact: true }).click();
  await waitForSettled(page);
  await expect(tabs.getByRole('tab', { name: tabName('archive') })).toHaveAttribute('aria-selected', 'true');
  await expect(shownIn).toHaveText('Shows in Archive tab');
  await expect.poll(color).toBe('rgb(255, 0, 0)');
  expect((await page.evaluate(() => JSON.parse(localStorage.getItem('review-board:changes')!)))[0].action).toEqual(programActions[2]);

  // A draft from before 2026-12-13 names the app. It still loads as a draft of the app ID.
  await page.evaluate(() => {
    const [change] = JSON.parse(localStorage.getItem('review-board:changes')!);
    localStorage.setItem('review-board:changes', JSON.stringify([{ ...change, app: 'Club Web' }]));
  });
  await page.reload();
  await waitForSettled(page);
  await expect((await edits(page, 'Pocket Atlas')).locator('li')).toHaveCount(1);

  // A draft from before 2026-12-14 has one `step`. It still opens its state.
  await page.evaluate(() => {
    const [change] = JSON.parse(localStorage.getItem('review-board:changes')!);
    const { steps: [step], ...action } = change.action;
    localStorage.setItem('review-board:changes', JSON.stringify([{ ...change, action: { ...action, step } }]));
  });
  await page.reload();
  await waitForSettled(page);
  await (await edits(page, 'Pocket Atlas')).locator('li').getByRole('button', { name: 'main › h2', exact: true }).click();
  await waitForSettled(page);
  await expect(tabs.getByRole('tab', { name: tabName('archive') })).toHaveAttribute('aria-selected', 'true');
  await expect(shownIn).toHaveText('Shows in Archive tab');

  // A change whose declared state is gone fails with a message instead of selecting a hidden element.
  await page.evaluate(([step]) => {
    const [change] = JSON.parse(localStorage.getItem('review-board:changes')!);
    change.action = { id: 'program.gone', label: 'Gone tab', steps: [{ ...step, tab: 'Gone' }] };
    localStorage.setItem('review-board:changes', JSON.stringify([change]));
  }, programActions[2]!.steps);
  await page.reload();
  await waitForSettled(page);
  await (await edits(page, 'Pocket Atlas')).locator('li').getByRole('button', { name: 'main › h2', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Changes', exact: true }).getByRole('status'))
    .toHaveText('The Gone tab of this change could not be opened. The page may have changed.', { timeout: 10_000 });
  await expect(shownIn).toHaveCount(0);
});

test('an agent can repeat a declared state step on the plain preview with accessible roles', async ({ page }) => {
  await page.goto('/club-web/#/live');
  const [step] = programActions.find(action => action.id === 'program.archive')!.steps;
  if (step._tag !== 'SelectTab') throw new Error('The Archive state is a tab.');
  const tab = page.getByRole('tablist', { name: step.list }).getByRole('tab', { name: step.tab });
  await tab.click();
  await waitForSettled(page);
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel', { name: step.tab }).getByRole('heading', { level: 2 }).first()).toBeVisible();
});

test('an element in the recording player records two steps, and opening the change opens the tab, then the recording', async ({ page }) => {
  await page.goto(board + '&path=/live');
  const atlas = frame(page, 'Pocket Atlas');
  const recording = programActions.find(action => action.id.startsWith('program.recording.'))!;
  const [tabStep, playStep] = recording.steps;
  if (tabStep._tag !== 'SelectTab' || playStep?._tag !== 'Expand') throw new Error('A recording is a tab, then a play button.');
  const tab = atlas.getByRole('tablist', { name: tabStep.list }).getByRole('tab', { name: tabStep.tab });
  const play = atlas.getByRole('button', { name: playStep.button });
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const shownIn = inspector.locator('.component-state');
  const title = atlas.locator('#archive-player').getByRole('heading', { level: 2 });

  // The reviewer opens Archive, plays the recording, then selects the player's title.
  await tab.click();
  await play.click();
  await waitForSettled(page);
  await expect(play).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: 'Select element' }).click();
  await title.click({ force: true });
  await waitForSettled(page);
  await expect(shownIn).toHaveText(`Shows in ${recording.label}`);
  await inspector.getByLabel('Text color', { exact: true }).fill('#ff0000');
  await waitForSettled(page);
  const color = () => title.evaluate(node => getComputedStyle(node).color);
  await expect.poll(color).toBe('rgb(255, 0, 0)');
  await expect((await edits(page, 'Pocket Atlas')).locator('li')).toContainText(recording.label);

  // A new board session starts on the Live tab with no player. Opening the change repeats both steps in order.
  await page.reload();
  await waitForSettled(page);
  await expect(tab).toHaveAttribute('aria-selected', 'false');
  await (await edits(page, 'Pocket Atlas')).locator('li').getByRole('button').first().click();
  await waitForSettled(page);
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  await expect(play).toHaveAttribute('aria-expanded', 'true');
  await expect(shownIn).toHaveText(`Shows in ${recording.label}`);
  await expect.poll(color).toBe('rgb(255, 0, 0)');
  const [stored] = await page.evaluate(() => JSON.parse(localStorage.getItem('review-board:changes')!));
  expect(stored.action).toEqual(recording);
});

test('an agent can repeat the two recording steps on the plain preview with accessible roles', async ({ page }) => {
  await page.goto('/club-web/#/live');
  for (const action of programActions.filter(entry => entry.id.startsWith('program.recording.'))) {
    for (const step of action.steps) {
      if (step._tag === 'SelectTab') await page.getByRole('tablist', { name: step.list }).getByRole('tab', { name: step.tab }).click();
      else if (step._tag === 'Expand') await page.getByRole('button', { name: step.button }).click();
      else throw new Error(`A recording has no ${step._tag} step.`);
    }
    const [, play] = action.steps;
    const button = page.getByRole('button', { name: play._tag === 'Expand' ? play.button : '' });
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    // The button names the player that it shows, and the player shows the recording's title.
    const player = page.locator(`#${await button.getAttribute('aria-controls')}`);
    await expect(player.getByRole('heading', { level: 2 })).toHaveText(action.label.replace(/ recording$/, ''));
  }
});

test('an element in the navigation menu records the Dialog state, and opening the change opens the menu first', async ({ page }) => {
  await page.goto(board + '&path=/');
  const atlas = frame(page, 'Pocket Atlas');
  const menu = atlas.getByRole('dialog', { name: 'Where to next?' });
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const shownIn = inspector.locator('.component-state');
  const title = menu.getByRole('heading', { name: 'Where to next?' });

  // The reviewer opens the menu in the preview, then selects its title.
  await atlas.getByRole('button', { name: 'Open navigation' }).click();
  await expect(menu).toBeVisible();
  await page.getByRole('button', { name: 'Select element' }).click();
  await title.click({ force: true });
  await waitForSettled(page);
  await expect(shownIn).toHaveText('Shows in Navigation menu');
  await inspector.getByLabel('Text color', { exact: true }).fill('#ff0000');
  await waitForSettled(page);
  const color = () => title.evaluate(node => getComputedStyle(node).color);
  await expect.poll(color).toBe('rgb(255, 0, 0)');
  const drafts = await edits(page, 'Pocket Atlas');
  await expect(drafts.locator('li')).toContainText('Navigation menu');

  // A new board session starts with the menu closed. Opening the change opens the menu before it selects the title.
  await page.reload();
  await waitForSettled(page);
  await expect(menu).toHaveCount(0);
  await (await edits(page, 'Pocket Atlas')).locator('li').getByRole('button').first().click();
  await waitForSettled(page);
  await expect(menu).toBeVisible();
  await expect(shownIn).toHaveText('Shows in Navigation menu');
  await expect.poll(color).toBe('rgb(255, 0, 0)');
  const [stored] = await page.evaluate(() => JSON.parse(localStorage.getItem('review-board:changes')!));
  expect(stored.action).toEqual(variantActions['pocket-atlas']![0]);
});

test('an agent can repeat the Dialog step on the plain preview with accessible roles', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/club-web/#/');
  const [step] = variantActions['pocket-atlas']![0].steps;
  if (step._tag !== 'OpenDialog') throw new Error('The menu state is a dialog.');
  await page.getByRole('button', { name: step.trigger }).click();
  await expect(page.getByRole('dialog', { name: step.dialog })).toBeVisible();
});

test('an option in an open directory filter records the Select state, and opening the change opens the list first', async ({ page }) => {
  await page.goto(board + '&path=/members');
  const atlas = frame(page, 'Pocket Atlas');
  const place = defaultCopy.membersFilterPlace;
  const filter = atlas.getByRole('combobox', { name: place });
  const options = atlas.getByRole('listbox');
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const shownIn = inspector.locator('.component-state');
  const option = options.getByRole('option').nth(1);

  // The reviewer opens the filter in the preview, then selects an option.
  await filter.click();
  await expect(options).toBeVisible();
  await page.getByRole('button', { name: 'Select element' }).click();
  await option.click({ force: true });
  await waitForSettled(page);
  await expect(shownIn).toHaveText(`Shows in ${place} list`);
  // An option is a layout box with no text of its own: the test changes its corner radius.
  await inspector.getByLabel('Corner radius', { exact: true }).fill('13');
  await waitForSettled(page);
  const radius = () => option.evaluate(node => getComputedStyle(node).borderTopLeftRadius);
  await expect.poll(radius).toBe('13px');
  await expect((await edits(page, 'Pocket Atlas')).locator('li')).toContainText(`${place} list`);

  // A new board session starts with the list closed. Opening the change opens the list before it selects the option.
  await page.reload();
  await waitForSettled(page);
  await expect(options).toHaveCount(0);
  await (await edits(page, 'Pocket Atlas')).locator('li').getByRole('button').first().click();
  await waitForSettled(page);
  await expect(options).toBeVisible();
  await expect(shownIn).toHaveText(`Shows in ${place} list`);
  await expect.poll(radius).toBe('13px');
  const [stored] = await page.evaluate(() => JSON.parse(localStorage.getItem('review-board:changes')!));
  expect(stored.action).toEqual({ id: 'members.filter.place', label: `${place} list`, steps: [{ _tag: 'OpenSelect', select: place }] });
});

test('an agent can repeat the Select step on the plain preview with accessible roles', async ({ page }) => {
  await page.goto('/club-web/#/members');
  await page.getByRole('combobox', { name: defaultCopy.membersFilterPlace }).click();
  await expect(page.getByRole('listbox')).toBeVisible();
});

test('Request change saves the note and sends it at once; value edits stay in Edits', async ({ page, baseURL }) => {
  await page.goto(board + '&path=/members');
  await selectCard(page, 'Field Quest', luca);
  await (await paddingTop(page)).fill('31');
  await waitForSettled(page);
  await selectCard(page, 'Field Quest');
  await (await paddingTop(page)).fill('33');
  await waitForSettled(page);
  const note = 'Make this card feel lighter.';
  await page.getByRole('textbox', { name: 'Note' }).fill(note);
  await page.getByRole('button', { name: 'Request change' }).click();
  await waitForSettled(page);
  await expect(status(page)).toHaveText('Sent to the agent.');
  const listed = queueCli<{ batch: { id: string; revision: number; input: { kind: string } }; requests: RequestRecord[] }[]>(baseURL!, 'list');
  expect(listed.map(entry => [entry.batch.input.kind, entry.requests[0].submission.changes[0].note])).toEqual([['note', note]]);
  // The agent gets the owning instance's state record, and its log entries replay to that state.
  const { element } = listed[0].requests[0].submission.changes[0];
  expect(element.state).toMatchObject({ component: 'MemberCard', path: element.source!.instancePath, model: expect.anything() });
  // The queue stores entries as JSON; Story.fromLog decodes them.
  const replay = Story.fromLog(MemberCard, element.state!.entries as Parameters<typeof Story.fromLog>[1], { path: element.state!.path });
  expect(replay.divergence).toBeUndefined();
  expect(replay.props.member.slug).toBe('mina-rao');
  await expect(page.getByRole('group', { name: 'member-card (mina-rao)' })).toContainText('waiting for the agent');
  const drafts = await edits(page, 'Field Quest');
  await expect(drafts.locator('li')).toHaveCount(2);
  await expect(drafts).toContainText('31px');
  await expect(drafts).toContainText('33px');
  for (const entry of listed) await sendQueueOperation(baseURL!, { type: 'withdrawBatch', ref: { id: entry.batch.id, revision: entry.batch.revision } });
});

test('the Text field drafts one change per selected variant, and Changes shows how the source changes', async ({ page }) => {
  await page.goto(board + '&path=/live');
  const atlas = frame(page, 'Pocket Atlas');
  const quest = frame(page, 'Field Quest');
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const changes = page.getByRole('region', { name: 'Changes', exact: true });
  // The first archive entry's details line is a template string, so it is never a string literal in source.
  const details = (variant: FrameLocator) => variant.locator('.archive-item p.fine').first();
  for (const variant of [atlas, quest]) await variant.getByRole('tab', { name: tabName('archive') }).click();
  await waitForSettled(page);
  const source = { atlas: await details(atlas).textContent(), quest: await details(quest).textContent() };
  const draft = `${source.atlas} (draft)`;
  await page.getByRole('button', { name: 'Select element' }).click();
  await details(atlas).click({ force: true });
  await waitForSettled(page);

  const text = inspector.getByRole('textbox', { name: 'Text', exact: true });
  await expect(text).toHaveValue(source.atlas!);
  await text.fill(draft);
  await waitForSettled(page);
  await expect(details(atlas)).toHaveText(draft);
  await expect(details(quest)).toHaveText(source.quest!);

  // The draft stays when the page renders again.
  await atlas.getByRole('tab', { name: tabName('live') }).click();
  await atlas.getByRole('tab', { name: tabName('archive') }).click();
  await waitForSettled(page);
  await expect(details(atlas)).toHaveText(draft);

  // Changes asks the queue where the text is. A template string can only be requested: the text gets an agent row.
  const group = changes.getByRole('group', { name: `Text ${source.atlas}` });
  await expect(group).toContainText('Needs an agent');
  await expect(group).toContainText('not a string literal');
  await expect(group.getByRole('button', { name: 'Send to the agent' })).toBeVisible();

  // All variants selects the matching element in the other preview, and it gets the same draft.
  await inspector.getByRole('button', { name: 'All variants' }).click();
  await waitForSettled(page);
  await expect(page.locator('figcaption').filter({ hasText: 'Field Quest' })).toContainText('selected');
  await expect(details(quest)).toHaveText(draft);
  await expect(changes.getByRole('group', { name: `Text ${source.atlas}` }).first()).toContainText('Field Quest and Pocket Atlas');

  // Turning drafts off shows the source text.
  await page.getByLabel('Show changes in previews').uncheck();
  await waitForSettled(page);
  await expect(details(atlas)).toHaveText(source.atlas!);
  await expect(details(quest)).toHaveText(source.quest!);
});

test('All variants finds the same text in a variant with another structure, and a shared data text saves as one edit for every variant', async ({ page }) => {
  await page.goto('/review/?variants=field-quest,pocket-atlas,reading-room&width=390&path=/book');
  const quest = frame(page, 'Field Quest');
  const room = frame(page, 'Reading Room');
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const changes = page.getByRole('region', { name: 'Changes', exact: true });
  const intro = (await quest.locator('.page-heading p.intro').first().textContent())!;
  await page.getByRole('button', { name: 'Select element' }).click();
  await quest.locator('.page-heading p.intro').first().click({ force: true });
  await waitForSettled(page);
  await expect(page.locator('figcaption').filter({ hasText: 'Reading Room' })).toContainText('click to select here too');

  await inspector.getByRole('button', { name: 'All variants' }).click();
  await waitForSettled(page);
  for (const name of ['Pocket Atlas', 'Reading Room']) await expect(page.locator('figcaption').filter({ hasText: name })).toContainText('selected');
  await expect(room.locator('[data-review-selected]')).toHaveText(intro);

  await inspector.getByRole('textbox', { name: 'Text', exact: true }).fill(`${intro} Today.`);
  await waitForSettled(page);
  await expect(room.locator('[data-review-selected]')).toHaveText(`${intro} Today.`);
  await edits(page, 'Field Quest');
  const group = changes.getByRole('group', { name: 'Edits' }).getByRole('group', { name: `Text ${intro}` });
  await expect(group).toContainText('Saves to src/data/fixtures/book.json. Changes Field Quest, Pocket Atlas, and Reading Room.');
  // The test queue stops before it saves.
  await changes.getByRole('button', { name: 'Save edits' }).click();
  await waitForSettled(page);
  await expect(status(page)).toHaveText('The test queue does not save edits.');
  await expect(status(page)).toHaveAttribute('data-tone', 'error');

  // One variant only: the text is shared data, which is the same in every variant, so Save edits the data and says so.
  await group.getByRole('button', { name: `Remove text change ${intro}` }).click();
  await inspector.getByRole('button', { name: 'This variant' }).click();
  await inspector.getByRole('textbox', { name: 'Text', exact: true }).fill(`${intro} Now.`);
  await waitForSettled(page);
  await edits(page, 'Field Quest');
  const saved = changes.getByRole('group', { name: 'Edits' }).getByRole('group', { name: `Text ${intro}` });
  await expect(saved).toContainText('The text is shared data in src/data/fixtures/book.json, so it changes in every variant. Saves to src/data/fixtures/book.json. Changes Field Quest, Pocket Atlas, and Reading Room.');
  await expect(saved.getByRole('button', { name: /instead/ })).toHaveCount(0);
  await expect(changes.getByRole('button', { name: 'Save edits' })).toBeVisible();
});

test('All variants shows some variants after a click in one other preview, and a second click selects all', async ({ page }) => {
  await page.goto('/review/?variants=field-quest,pocket-atlas,reading-room&width=390&path=/book');
  const intro = (variant: string) => frame(page, variant).locator('.page-heading p.intro').first();
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const all = inspector.getByRole('button', { name: /^(All variants|Some variants selected\. Select all variants\.)$/ });
  await page.getByRole('button', { name: 'Select element' }).click();
  await intro('Field Quest').click({ force: true });
  await waitForSettled(page);
  await expect(all).toHaveAttribute('data-selection', 'this');

  await intro('Pocket Atlas').click({ force: true });
  await waitForSettled(page);
  await expect(page.locator('figcaption').filter({ hasText: 'Pocket Atlas' })).toContainText('selected');
  await expect(all).toHaveAttribute('data-selection', 'some');
  await expect(all).toHaveAccessibleName('Some variants selected. Select all variants.');
  await expect(all).toHaveAttribute('aria-pressed', 'mixed');
  const color = (property: string) => all.evaluate((node, name) => getComputedStyle(node).getPropertyValue(name), property);
  await all.hover();
  await expect(inspector.locator('.tip-popup').filter({ hasText: 'Some variants selected. Select all variants.' })).toBeVisible();
  await expect.poll(() => color('color')).toBe('rgb(91, 143, 232)');

  await all.focus();
  await page.keyboard.press('Enter');
  await waitForSettled(page);
  await expect(page.locator('figcaption').filter({ hasText: 'Reading Room' })).toContainText('selected');
  await expect(all).toHaveAttribute('data-selection', 'all');
  await expect(all).toHaveAccessibleName('All variants');
  await expect(all).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(0, 0);
  await expect.poll(() => color('background-color')).toBe('rgb(143, 182, 245)');
  await expect.poll(() => color('color')).toBe('rgb(58, 56, 66)');
});

test('All variants is disabled when no other focused preview has a matching element', async ({ page }) => {
  await page.goto('/review/?variants=reading-room,field-quest,pocket-atlas&width=390&path=/book');
  const room = frame(page, 'Reading Room');
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const all = inspector.getByRole('button', { name: 'All variants' });
  for (const selector of ['.rr-overline', '.rr-overline', '.rr-edition span:first-child']) {
    await page.getByRole('button', { name: 'Select element' }).click();
    await room.locator(selector).click({ force: true });
    await waitForSettled(page);
    await expect(page.locator('figcaption').filter({ hasText: 'Field Quest' })).toContainText('no matching element');
    await expect(page.locator('figcaption').filter({ hasText: 'Pocket Atlas' })).toContainText('no matching element');
    await expect(all).toBeDisabled();
    await expect(all).toHaveAccessibleDescription('No other variants found.');
    await expect(all.locator('..')).toHaveAttribute('title', 'No other variants found.');
  }
  await page.getByRole('button', { name: 'Select element' }).click();
  await room.locator('.rr-book-intro > p').click({ force: true });
  await waitForSettled(page);
  await expect(all).toBeEnabled();
});

test('All variants is disabled with one focused variant', async ({ page }) => {
  await page.goto('/review/?variants=reading-room&width=390&path=/book');
  await page.getByRole('button', { name: 'Select element' }).click();
  await frame(page, 'Reading Room').locator('.rr-book-intro > p').click({ force: true });
  await waitForSettled(page);
  await expect(page.getByRole('button', { name: 'All variants' })).toBeDisabled();
});

test('variant selection follows a Quint-generated action trace', async ({ page }) => {
  const trace: Array<{ action: string; scope: 'this' | 'some' | 'all'; selected: string[] }> = JSON.parse(
    await readFile('specs/traces/variant-selection.json', 'utf8'),
  );
  await page.goto('/review/?variants=field-quest,pocket-atlas,reading-room&width=390&path=/book');
  const intro = (variant: string) => frame(page, variant).locator('.page-heading p.intro').first();
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const all = inspector.getByRole('button', { name: /^(All variants|Some variants selected\. Select all variants\.)$/ });
  await page.getByRole('button', { name: 'Select element' }).click();
  for (const step of trace) {
    if (step.action === 'init') await intro('Field Quest').click({ force: true });
    else if (step.action === 'toggleSecond') await intro('Pocket Atlas').click({ force: true });
    else if (step.action === 'toggleThird') await frame(page, 'Reading Room').locator('.rr-book-intro > p').first().click({ force: true });
    else if (step.action === 'selectAll') await all.click();
    else if (step.action === 'selectOne') await inspector.getByRole('button', { name: 'This variant' }).click();
    else throw new Error(`Unknown model action: ${step.action}`);
    await waitForSettled(page);
    await expect(all).toHaveAttribute('data-selection', step.scope);
    await expect(all).toHaveAttribute('aria-pressed', { this: 'false', some: 'mixed', all: 'true' }[step.scope]!);
    for (const [id, variant] of [['second', 'Pocket Atlas'], ['third', 'Reading Room']]) {
      const caption = page.locator('figcaption').filter({ hasText: variant });
      if (step.selected.includes(id)) await expect(caption).toContainText('selected');
      else await expect(caption).not.toContainText('selected');
    }
  }
});

test('Cmd/Ctrl+Shift+C toggles Select element, and Escape ends it, on the board and inside a preview', async ({ page }) => {
  await page.goto(board + '&path=/live');
  await waitForSettled(page);
  const button = page.getByRole('button', { name: 'Select element', exact: true });
  const bounds = await button.boundingBox();
  await page.keyboard.press('ControlOrMeta+Shift+C');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.board-state')).toContainText('Press Escape');
  expect(await button.boundingBox()).toEqual(bounds);
  await page.keyboard.press('Escape');
  await expect(button).toHaveAttribute('aria-pressed', 'false');

  // Inside a preview: focus a control in the page, then use the same keys.
  await frame(page, 'Pocket Atlas').getByRole('tab', { name: tabName('live') }).focus();
  await page.keyboard.press('ControlOrMeta+Shift+C');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(button).toHaveAttribute('aria-pressed', 'false');
});

test('A group of paragraphs shows the Text section, and a text style goes to each paragraph', async ({ page }) => {
  await page.goto(board + '&path=%2Fmission');
  const quest = frame(page, 'Field Quest');
  const hero = quest.locator('header.page-heading p.intro');
  const intros = quest.locator('.narrow > section.section > p.intro');
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const picked = inspector.getByRole('list', { name: 'Selected elements' });

  await page.getByRole('button', { name: 'Select element' }).click();
  await intros.nth(0).click({ force: true });
  await waitForSettled(page);
  await intros.nth(1).click({ modifiers: ['Shift'], force: true });
  await waitForSettled(page);
  // Two similar paragraphs have the same label in their parent: the chips add their place.
  await expect(inspector.locator('.summary')).toHaveText('2 elements in Field Quest');
  await expect(picked.getByRole('listitem')).toHaveText(['section.section › p.intro (1)', 'section.section › p.intro (2)']);

  // Both elements have text, so the group shows the Text section. A style goes to each element.
  const text = inspector.getByRole('region', { name: 'Text', exact: true });
  const bold = text.getByRole('button', { name: 'Bold' });
  await expect(bold).toHaveAttribute('aria-pressed', 'false');
  await bold.click();
  await waitForSettled(page);
  await expect(bold).toHaveAttribute('aria-pressed', 'true');
  const weights = () => intros.evaluateAll(nodes => nodes.map(node => Number(getComputedStyle(node).fontWeight) >= 600));
  await expect.poll(weights).toEqual([true, true, false]);

  // Every similar element reaches all section paragraphs. A paragraph without similar elements counts once.
  await intros.nth(1).click({ modifiers: ['Shift'], force: true });
  await waitForSettled(page);
  await hero.click({ modifiers: ['Shift'], force: true });
  await waitForSettled(page);
  await inspector.getByRole('button', { name: 'Every similar element' }).click();
  await waitForSettled(page);
  await expect(inspector.locator('.summary')).toHaveText('4 elements in Field Quest');
  await expect(picked.getByRole('listitem')).toHaveText(['section.section › p.intro × 3', 'header.page-heading › p.intro']);
  await expect(quest.locator('[data-review-selected]')).toHaveCount(4);
});

test('Shift-click selects the icon and the heading of a Mission section, and Request change sends one note for both', async ({ page, baseURL }) => {
  await page.goto(board + '&path=%2Fmission');
  const quest = frame(page, 'Field Quest');
  const section = quest.locator('.narrow > section.section').first();
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const picked = inspector.getByRole('list', { name: 'Selected elements' });

  // An older note on the heading stays a draft when the group's request goes.
  await page.getByRole('button', { name: 'Select element' }).click();
  await section.getByRole('heading', { level: 2 }).click({ force: true });
  await waitForSettled(page);
  await noteRow(page, 'main › h2', 'Older note on the heading.');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Select element' }).click();
  // A click on the icon's stroke selects the icon, not one of its shapes.
  await section.locator('svg path').first().click({ force: true });
  await waitForSettled(page);
  await expect(page.getByRole('navigation', { name: 'Element path' }).locator('[aria-current="true"]')).toHaveText('svg.lucide');
  // Compare ends picking after a selection. Shift-click in the same preview still adds.
  await section.getByRole('heading', { level: 2 }).click({ modifiers: ['Shift'], force: true });
  await waitForSettled(page);
  await expect(inspector.getByText('2 elements')).toBeVisible();
  await expect(inspector.locator('.summary')).toHaveText('2 elements in Field Quest');
  await expect(picked.getByRole('listitem')).toHaveText(['section.section › svg.lucide', 'section.section › h2']);
  await expect(page.getByRole('navigation', { name: 'Element path' })).toHaveCount(0);
  await expect(page.locator('figcaption', { hasText: 'Pocket Atlas' })).not.toContainText('click to select here too');

  await inspector.getByRole('button', { name: 'Every similar element' }).click();
  await waitForSettled(page);
  await expect(inspector.locator('.summary')).toHaveText('6 elements in Field Quest');
  await expect(picked.getByRole('listitem')).toHaveText(['section.section › svg.lucide × 3', 'section.section › h2 × 3']);
  await expect(quest.locator('[data-review-selected]')).toHaveCount(6);

  const note = 'In each section, put the icon and the heading in a row with a small gap.';
  await page.getByRole('textbox', { name: 'Note' }).fill(note);
  await page.getByRole('button', { name: 'Request change' }).click();
  await waitForSettled(page);
  await expect(status(page)).toHaveText('Sent to the agent.');
  const listed = queueCli<{ batch: { id: string; revision: number }; requests: RequestRecord[] }[]>(baseURL!, 'list');
  expect(listed).toHaveLength(1);
  const changes = listed[0].requests[0].submission.changes;
  expect(changes.map(change => [change.note, change.element.selector])).toEqual([
    [note, 'main > div.wrap > div.narrow > section.section.rule > svg.lucide'],
    [note, 'main > div.wrap > div.narrow > section.section.rule > h2'],
  ]);
  expect(changes[0].group).not.toBeNull();
  expect(changes[1].group).toBe(changes[0].group);
  await expect(page.getByRole('group', { name: 'main › svg.lucide and 1 more' })).toContainText('waiting for the agent');
  await expect(page.getByRole('group', { name: 'main › h2' })).toContainText('not sent');
  for (const entry of listed) await sendQueueOperation(baseURL!, { type: 'withdrawBatch', ref: { id: entry.batch.id, revision: entry.batch.revision } });
});
