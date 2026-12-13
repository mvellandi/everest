// Batches against a temporary repository (tests/support/temporary-repository.ts): Save on the Edits row commits
// the edits at once, an agent batch gets a real worktree, Compare shows the candidate next to the accepted base with
// the open edits on both, and the check commits it. The suite's own server uses the test queue, which makes no candidates. No agent or model runs: the
// test plays the agent with queue operations and a file write.
import { appendFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { sendQueueOperation } from '../../src/workspace/review/queue/client';
import { queueChangedEvent, type AgentWork, type QueueView } from '../../src/workspace/review/queue/protocol';
import { expect, test, waitForSettled } from '../support/browser';
import { paddingTop } from '../support/inspector';
import { temporaryRepository, type TemporaryRepository } from '../support/temporary-repository';

let repository: TemporaryRepository;
const port = Number(process.env.PREVIEW_PORT ?? '4174') + 100;

test.describe.configure({ mode: 'serial', timeout: 120_000 });
test.beforeAll(async () => { repository = await temporaryRepository(port); });
test.afterAll(async () => { await repository?.close(); });

test('Save commits the style and text edits at once; the frames show the drafts until then', async ({ page }) => {
  const url = `${repository.url}/review/?variants=field-quest,pocket-atlas,reading-room&width=390&path=/book`;
  await page.goto(url);
  const frame = (title: string) => page.frameLocator(`iframe[title="${title} at 390 px"]`);
  const intro = (title: string) => frame(title).locator('.page-heading p.intro').first();
  const color = (title: string) => intro(title).evaluate(node => getComputedStyle(node).color);
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const changes = page.getByRole('region', { name: 'Changes', exact: true });
  const before = (await intro('Field Quest').textContent())!;
  const after = `${before} Saved.`;
  const select = async () => {
    await page.getByRole('button', { name: 'Select element' }).click();
    await intro('Field Quest').click({ force: true });
    await waitForSettled(page);
  };

  await select();
  await inspector.getByRole('button', { name: 'All variants' }).click();
  await inspector.getByRole('textbox', { name: 'Text', exact: true }).fill(after);
  await waitForSettled(page);
  await page.goto(url);
  await select();
  await inspector.getByLabel('Text color', { exact: true }).fill('#087d2f');
  await waitForSettled(page);
  await expect.poll(() => color('Field Quest')).toBe('rgb(8, 125, 47)');
  await expect(intro('Pocket Atlas')).toHaveText(after);

  const row = changes.getByRole('group', { name: 'Edits' });
  await expect(row).toContainText('Edits · 4');
  // The first Save of a variant adds edits.css and its import. A trial Save on main can have done that already.
  const imported = existsSync(join(repository.root, 'src/club-web/variants/field-quest/edits.css'));
  await row.locator('summary').first().click();
  await expect(row.getByRole('group', { name: `Text ${before}` })).toContainText('Saves to src/data/fixtures/book.json.');
  await row.getByRole('button', { name: 'Save edits' }).click();

  // Save writes and checks the edits, then commits them. The row shows a green check, then goes away.
  await expect(row.getByRole('button', { name: 'Saved' })).toHaveAttribute('data-state', 'accepted', { timeout: 60_000 });
  await expect(row).toHaveCount(0);
  expect(repository.git('log', '-1', '--format=%s')).toBe('Review edits (field-quest, pocket-atlas, reading-room): 1 style, 1 text');
  expect(repository.git('show', '--name-only', '--format=', 'HEAD').split('\n').sort()).toEqual([
    'src/club-web/variants/field-quest/edits.css', ...(imported ? [] : ['src/club-web/variants/field-quest/mount.ts']), 'src/data/fixtures/book.json',
  ]);
  expect(repository.git('show', 'HEAD:src/club-web/variants/field-quest/edits.css')).toContain('.field-quest .book-hero .intro');
  await expect(intro('Pocket Atlas')).toHaveText(after, { timeout: 15_000 });
  await expect.poll(() => color('Field Quest'), { timeout: 15_000 }).toBe('rgb(8, 125, 47)');
  // The selection stays. The inspector reads the element's values again from the committed source.
  await expect(inspector.getByLabel('Text color', { exact: true })).toHaveValue('#087d2f');
  await page.getByLabel('Show changes in previews').count().then(count => expect(count).toBe(0));
});

test('A saved edit gives the previewed result from source alone: the element changes, its neighbor and another variant do not', async ({ page }) => {
  await page.goto(`${repository.url}/review/?variants=field-quest,pocket-atlas&width=390&path=/mission`);
  const headings = (title: string) => page.frameLocator(`iframe[title="${title} at 390 px"]`).locator('.narrow > section.section > h2');
  const colors = (title: string) => headings(title).evaluateAll(nodes => nodes.map(node => getComputedStyle(node).color));
  await expect(headings('Field Quest')).toHaveCount(3);
  const quest = await colors('Field Quest');
  const atlas = await colors('Pocket Atlas');
  const purple = 'rgb(122, 31, 156)';
  expect(quest[1]).not.toBe(purple);

  await page.getByRole('button', { name: 'Select element' }).click();
  await headings('Field Quest').nth(1).click({ force: true });
  await waitForSettled(page);
  await page.getByLabel('Text color', { exact: true }).fill('#7a1f9c');
  await waitForSettled(page);
  const expected = quest.map((color, index) => index === 1 ? purple : color);
  await expect.poll(() => colors('Field Quest')).toEqual(expected);

  const row = page.getByRole('group', { name: 'Edits' });
  await row.getByRole('button', { name: 'Save edits' }).click();
  await expect(row.getByRole('button', { name: 'Saved' })).toHaveAttribute('data-state', 'accepted', { timeout: 60_000 });
  await expect(row).toHaveCount(0);
  expect(repository.git('show', 'HEAD:src/club-web/variants/field-quest/edits.css')).toMatch(/nth-of-type\(2\) > h2 \{\s*color: #7a1f9c/);
  await expect.poll(() => colors('Field Quest'), { timeout: 15_000 }).toEqual(expected);
  expect(await colors('Pocket Atlas')).toEqual(atlas);

  // The variant page outside the board, with no board and no drafts, shows the same result.
  await page.goto(`${repository.url}/club-web/?variant=field-quest#/mission`);
  const standalone = page.locator('.narrow > section.section > h2');
  await expect(standalone).toHaveCount(3);
  await expect.poll(() => standalone.evaluateAll(nodes => nodes.map(node => getComputedStyle(node).color))).toEqual(expected);
});

test('A saved position reads back from the source: Center and Hug stay pressed after Save and after a reload', async ({ page }) => {
  await page.goto(`${repository.url}/review/?variants=field-quest,pocket-atlas&width=390&path=/live`);
  const list = page.frameLocator('iframe[title="Field Quest at 390 px"]').locator('.tabs-list');
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const center = inspector.getByRole('region', { name: 'In parent' }).getByRole('button', { name: 'Center in the parent' });
  const hug = inspector.getByRole('group', { name: 'Width mode' }).getByRole('button', { name: 'Hug contents' });
  const select = async () => {
    await page.getByRole('button', { name: 'Select element' }).click();
    await list.click({ force: true });
    await waitForSettled(page);
    await page.getByRole('navigation', { name: 'Element path' }).getByRole('button', { name: 'div.tabs-list' }).click();
    await waitForSettled(page);
  };
  await select();
  await expect(center).toHaveAttribute('aria-pressed', 'false');
  await center.click();
  await waitForSettled(page);
  await expect(center).toHaveAttribute('aria-pressed', 'true');

  const row = page.getByRole('group', { name: 'Edits' });
  await row.getByRole('button', { name: 'Save edits' }).click();
  await expect(row.getByRole('button', { name: 'Saved' })).toHaveAttribute('data-state', 'accepted', { timeout: 60_000 });
  await expect(row).toHaveCount(0);
  expect(repository.git('show', 'HEAD:src/club-web/variants/field-quest/edits.css')).toMatch(/margin-left: auto/);
  // The inspector reads the committed source again. Its keywords press the same choices, with no draft.
  await expect(center).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
  await expect(hug).toHaveAttribute('aria-pressed', 'true');

  await page.reload();
  await select();
  await expect(center).toHaveAttribute('aria-pressed', 'true');
  await expect(hug).toHaveAttribute('aria-pressed', 'true');
  await expect(row).toHaveCount(0);
});

test('A note goes to an agent: one button shows its state, Watch shows its worktree live, and the check commits the result', async ({ page }) => {
  // The page loses the dev server's queue event, as a preview tab does after a server restart. Hot updates still
  // arrive. The board must see each queue change by polling while the batch waits.
  await page.routeWebSocket(/^ws:\/\/[^/]+\/\?token=/, ws => {
    const server = ws.connectToServer();
    server.onMessage(message => { if (!String(message).includes(queueChangedEvent)) ws.send(message); });
    ws.onMessage(message => server.send(message));
  });
  await page.goto(`${repository.url}/review/?variants=field-quest,pocket-atlas&width=390&path=/book`);
  const frame = (title: string) => page.frameLocator(`iframe[title="${title} at 390 px"]`);
  const intro = (title: string) => frame(title).locator('.page-heading p.intro').first();
  const fontStyle = (title: string) => intro(title).evaluate(node => getComputedStyle(node).fontStyle);
  const desired = await fontStyle('Field Quest') === 'italic' ? 'normal' : 'italic';
  const padding = (title: string) => intro(title).evaluate(node => getComputedStyle(node).paddingTop);
  const note = `Set the introduction font style to ${desired}.`;
  const stylesheet = 'src/club-web/variants/field-quest/field-quest.css';
  const rule = `\n.field-quest .page-heading p.intro { font-style: ${desired}; }\n`;

  await page.getByRole('button', { name: 'Select element' }).click();
  await intro('Field Quest').click({ force: true });
  await waitForSettled(page);
  // An open edit: Compare shows it in both panes.
  await (await paddingTop(page)).fill('40');
  await page.getByRole('textbox', { name: 'Note' }).fill(note);
  await page.getByRole('button', { name: 'Save note' }).click();
  await waitForSettled(page);
  // The box clears for the next note.
  await expect(page.getByRole('textbox', { name: 'Note' })).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Save note' })).toBeDisabled();
  const row = page.locator('.changes .row').filter({ hasText: note });
  await row.getByRole('button', { name: 'Send to the agent' }).click();
  await waitForSettled(page);
  await expect(row).toContainText('waiting for the agent');

  // The test plays the agent: it claims the batch and edits the stylesheet in the worktree that the queue made.
  const view = await sendQueueOperation(repository.url, { type: 'history' }) as QueueView;
  const queued = view.batches.find(entry => entry.kind === 'agent' && entry.status === 'queued')!;
  expect(queued.scope).toBe('variant/club-web/field-quest');
  const ref = { id: queued.id, revision: queued.revision };
  const work = await sendQueueOperation(repository.url, { type: 'claimBatch', ref, worker: 'test' }) as AgentWork;
  await expect(row).toContainText('agent working');
  // Two buttons, as on the Edits row: the state button and Withdraw. Withdraw is off while the agent works.
  await expect(row.locator('.row-actions .state-button')).toHaveCount(2);
  await expect(row.getByRole('button', { name: 'The agent is working' })).toHaveAttribute('data-state', 'agent');
  await expect(row.getByRole('button', { name: 'Withdraw' })).toHaveAttribute('aria-disabled', 'true');

  await row.locator('summary').first().click();
  await row.getByRole('button', { name: 'Watch' }).click();
  await expect(intro('Field Quest current')).toBeVisible({ timeout: 60_000 });
  const before = await fontStyle('Field Quest previous');
  expect(await fontStyle('Field Quest current')).toBe(before);
  expect(await padding('Field Quest previous')).toBe('40px');
  expect(await padding('Field Quest current')).toBe('40px');

  // Each file the agent saves shows at once in the candidate pane. The main checkout does not change.
  appendFileSync(join(work.path, stylesheet), rule);
  await expect.poll(() => fontStyle('Field Quest current'), { timeout: 15_000 }).toBe(desired);
  expect(await fontStyle('Field Quest previous')).toBe(before);
  expect(repository.git('status', '--porcelain')).toBe('');

  // The report freezes the worktree as the candidate. The board opens Compare on it by itself.
  await row.getByRole('button', { name: 'Watch' }).click();
  await expect(page.getByRole('group', { name: 'Compare' })).toHaveCount(0);
  await sendQueueOperation(repository.url, { type: 'reportBatch', ref, token: work.token, note: `The introduction font style is ${desired}.` });
  await expect(row).toContainText('ready to accept');
  await expect(page.getByRole('group', { name: 'Compare' })).toBeVisible();
  await expect(row).toContainText(`The introduction font style is ${desired}.`);
  await expect(row.getByRole('button', { name: 'Compare' })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => fontStyle('Field Quest current').catch(() => ''), { timeout: 60_000 }).toBe(desired);
  // Accept is a save: the spinner while the queue commits, then a green check, then the row goes.
  const accept = row.getByRole('button', { name: 'Accept and commit' });
  await expect(accept).toHaveAttribute('data-state', 'idle');
  await accept.click();
  await expect(row.getByRole('button', { name: 'Committed' })).toHaveAttribute('data-state', 'accepted', { timeout: 60_000 });
  await expect(page.getByRole('group', { name: 'Compare' })).toHaveCount(0);
  await expect(row).toHaveCount(0);
  expect(repository.git('log', '-1', '--format=%B')).toContain(`Review batch (note, variant/club-web/field-quest): 1 request for field-quest`);
  expect(repository.git('show', '--name-only', '--format=', 'HEAD')).toBe(stylesheet);
  await expect.poll(() => fontStyle('Field Quest'), { timeout: 15_000 }).toBe(desired);
  const paragraph = intro('Field Quest');
  const picker = page.locator('button[aria-keyshortcuts]');
  for (const method of ['shortcut', 'button']) {
    if (method === 'shortcut') await page.keyboard.press('Meta+Shift+C');
    else await picker.click();
    await expect(picker).toHaveAttribute('aria-pressed', 'true');
    await paragraph.click({ force: true });
    await waitForSettled(page);
    await expect(picker).toHaveAttribute('aria-pressed', 'false');
    await expect(paragraph).toHaveAttribute('data-review-selected', '');
    await expect(paragraph).toHaveCSS('outline-style', 'solid');
  }
});

test('On the Map, Save reaches the tile and an agent result previews in place before acceptance', async ({ page }) => {
  await page.goto(`${repository.url}/review/`);
  await waitForSettled(page);
  const name = 'Club Web, Field Quest: Home';
  const tile = page.getByRole('button', { name, exact: true });
  const iframe = page.locator('iframe[title="Field Quest, Home at 390 px"]');
  const heading = iframe.contentFrame().getByRole('heading', { level: 1 });
  const color = () => heading.evaluate(node => getComputedStyle(node).color);
  await tile.click();
  await expect(page.getByRole('group', { name, exact: true })).toBeVisible();
  await waitForSettled(page);
  // The pointer position in the scaled page.
  const point = await heading.evaluate(node => {
    const outer = window.frameElement!.getBoundingClientRect();
    const inner = node.getBoundingClientRect();
    const scale = outer.width / (window.frameElement as HTMLIFrameElement).offsetWidth;
    return { x: outer.x + (inner.x + inner.width / 2) * scale, y: outer.y + (inner.y + inner.height / 2) * scale };
  });
  await page.mouse.click(point.x, point.y);
  await waitForSettled(page);
  await page.getByRole('combobox', { name: 'Text color from the theme' }).click();
  await page.getByRole('option', { name: 'quest-coral' }).click();
  await expect.poll(color).toBe('rgb(255, 152, 119)');
  const edits = page.getByRole('group', { name: 'Edits' });
  await edits.getByRole('button', { name: 'Save edits' }).click();
  await expect(edits.getByRole('button', { name: 'Saved' })).toBeVisible({ timeout: 60_000 });
  await expect(edits).toHaveCount(0);
  expect(repository.git('log', '-1', '--format=%s')).toBe('Review edits (field-quest): 1 style, 0 text');
  // A theme color stays a name in the source.
  expect(repository.git('show', 'HEAD:src/club-web/variants/field-quest/edits.css')).toContain('color: var(--quest-coral)');
  await expect.poll(color, { timeout: 15_000 }).toBe('rgb(255, 152, 119)');

  const note = 'Make the heading calmer.';
  await page.getByRole('textbox', { name: 'Note' }).fill(note);
  await page.getByRole('button', { name: 'Save note' }).click();
  const row = page.locator('.changes .row').filter({ hasText: note });
  await row.getByRole('button', { name: 'Send to the agent' }).click();
  await expect(row).toContainText('waiting for the agent');
  const view = await sendQueueOperation(repository.url, { type: 'history' }) as QueueView;
  const queued = view.batches.find(entry => entry.kind === 'agent' && entry.status === 'queued')!;
  const ref = { id: queued.id, revision: queued.revision };
  const work = await sendQueueOperation(repository.url, { type: 'claimBatch', ref, worker: 'test' }) as AgentWork;
  appendFileSync(join(work.path, 'src/club-web/variants/field-quest/field-quest.css'), '\n.field-quest h1 { font-style: italic; }\n');
  await sendQueueOperation(repository.url, { type: 'reportBatch', ref, token: work.token, note: 'Done.' });
  await expect(row).toContainText('ready to accept');
  await waitForSettled(page);
  await expect(page.getByRole('group', { name, exact: true })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Compare', exact: true })).toHaveCount(0);

  const proposed = page.frameLocator('iframe[title="Field Quest, Home proposed at 390 px"]').getByRole('heading', { level: 1 });
  await expect(proposed).toHaveCSS('font-style', 'italic', { timeout: 60_000 });
  await expect(heading).not.toHaveCSS('font-style', 'italic');
  await expect(page.getByRole('region', { name: 'Inspector' })).toHaveCount(0);
  await expect(page.getByText('Agent proposal', { exact: false })).toBeVisible();
  await expect(page.locator('.tile iframe[src*="/__candidate/"]')).toHaveCount(1);
  expect(repository.git('status', '--porcelain')).toBe('');

  await page.getByRole('button', { name: 'Show original' }).click();
  await waitForSettled(page);
  await expect(proposed).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Inspector' })).toBeVisible();
  await row.locator('summary').first().click();
  await row.getByRole('button', { name: 'Show proposal' }).click();
  await waitForSettled(page);
  await expect(proposed).toHaveCSS('font-style', 'italic', { timeout: 60_000 });
  await row.getByRole('button', { name: 'Compare' }).click();
  await expect(page.getByRole('group', { name: 'Compare', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  await expect(tile).toBeVisible();
  await tile.click();
  await waitForSettled(page);
  if (!await row.locator('details').first().evaluate(details => details.hasAttribute('open'))) await row.locator('summary').first().click();
  await row.getByRole('button', { name: 'Show proposal' }).click();
  await waitForSettled(page);
  await expect(proposed).toHaveCSS('font-style', 'italic', { timeout: 60_000 });
  await row.getByRole('button', { name: 'Accept and commit' }).click();
  await expect(row.getByRole('button', { name: 'Committed' })).toBeVisible({ timeout: 60_000 });
  await waitForSettled(page);
  await expect(page.locator('.tile .proposal')).toHaveCount(0);
  await expect(heading).toHaveCSS('font-style', 'italic', { timeout: 15_000 });
  await expect(row).toHaveCount(0);
});
