import { type Page } from '@playwright/test';

/** The inspector's field for one padding side. It shows the four sides first. */
export async function paddingTop(page: Page) {
  const sides = page.getByRole('button', { name: 'Each side of the padding' });
  if (await sides.getAttribute('aria-pressed') === 'false') await sides.click();
  return page.getByRole('textbox', { name: 'Padding top', exact: true });
}
