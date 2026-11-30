import { expect, test } from '@playwright/test';
import { expectAccessible, expectNoHorizontalScroll, login, press } from './helpers';

test('Anita (admin) assigns an unrouted grievance, moves another, and reviews the audit trail and metrics, keyboard only', async ({ page }) => {
  await login(page, 'Anita');
  await expect(page.getByRole('heading', { level: 1, name: 'All grievances' })).toBeFocused();
  await expectAccessible(page);
  await expectNoHorizontalScroll(page);

  const unrouted = page.getByRole('table', { name: 'Unrouted grievances' });
  await press(page, unrouted.getByRole('row', { name: /Noise from a construction site/ }).getByRole('link'));
  await press(page, page.getByRole('button', { name: 'Assign to a department' }));
  let dialog = page.getByRole('dialog', { name: 'Assign to a department' });
  const dept = dialog.getByLabel(/^Department/);
  await expect(dept.locator('option', { hasText: 'Sanitation Department' })).toHaveCount(1);
  await dept.selectOption({ label: 'Sanitation Department' });
  await press(page, dialog.getByRole('button', { name: 'Assign' }));
  await expect(page.getByRole('status').filter({ hasText: 'Grievance assigned.' })).toBeVisible();

  await press(page, page.getByRole('link', { name: 'Grievances' }));
  await press(page, page.getByRole('table', { name: /All grievances/ }).getByRole('row', { name: /Streetlights off/ }).getByRole('link'));
  await press(page, page.getByRole('button', { name: 'Move to another department' }));
  dialog = page.getByRole('dialog', { name: 'Move to another department' });
  await dialog.getByLabel(/^Department/).selectOption({ label: 'Roads and Public Works' });
  await dialog.getByLabel(/^Reason/).selectOption({ label: 'Wrong department' });
  await dialog.getByLabel(/^Note/).focus();
  await page.keyboard.type('Pole belongs to the road widening project.');
  await expectAccessible(page);
  await press(page, dialog.getByRole('button', { name: 'Move' }));
  await expect(page.getByRole('status').filter({ hasText: 'Grievance moved.' })).toBeVisible();

  await press(page, page.getByRole('link', { name: 'Audit trail' }));
  const audit = page.getByRole('table', { name: 'Audit events, newest first' });
  await expect(audit.getByRole('row').nth(1)).toContainText('Moved to another department');
  await expectAccessible(page);

  await press(page, page.getByRole('link', { name: 'Metrics' }));
  await expect(page.getByRole('table', { name: 'Grievances per department' })).toContainText('Water Supply Department');
  await expect(page.getByRole('table', { name: /Time taken per stage/ })).toBeVisible();
  await expectAccessible(page);
  await expectNoHorizontalScroll(page);

  await press(page, page.getByRole('link', { name: 'Officers' }));
  await expect(page.getByRole('table', { name: 'Officers' })).toContainText('Rakesh Verma');
  await expectAccessible(page);
});
