import { expect, test } from '@playwright/test';
import { expectAccessible, expectNoHorizontalScroll, login, press } from './helpers';

test('Rakesh (officer) sees the overdue item, then starts and resolves a grievance through modal dialogs, keyboard only', async ({ page }) => {
  await login(page, 'Rakesh');
  await expect(page.getByRole('heading', { level: 1, name: 'Department queue' })).toBeFocused();
  const table = page.getByRole('table', { name: /Grievances for your department/ });
  await expect(table.getByRole('row', { name: /Overflowing water tank/ })).toContainText('Overdue');
  await expectAccessible(page);
  await expectNoHorizontalScroll(page);

  await press(page, page.getByRole('checkbox', { name: 'Only overdue grievances' }), 'Space');
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await press(page, page.getByRole('checkbox', { name: 'Only overdue grievances' }), 'Space');

  await press(page, table.getByRole('row', { name: /No water supply since Monday/ }).getByRole('link'));
  const start = page.getByRole('button', { name: 'Start work' });
  await press(page, start);
  let dialog = page.getByRole('dialog', { name: 'Start work on this grievance' });
  await expect(dialog.getByLabel(/^Note/)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(start).toBeFocused(); // focus returns to the trigger

  await page.keyboard.press('Enter');
  dialog = page.getByRole('dialog', { name: 'Start work on this grievance' });
  await page.keyboard.type('Ward engineer inspecting the supply valve today.');
  await press(page, dialog.getByRole('button', { name: 'Start work' }));
  await expect(page.getByRole('status').filter({ hasText: 'Work started.' })).toBeVisible();

  await press(page, page.getByRole('button', { name: 'Mark resolved' }));
  dialog = page.getByRole('dialog', { name: 'Mark as resolved' });
  await press(page, dialog.getByRole('button', { name: 'Mark resolved' }));
  await expect(dialog.getByText('Enter a value.')).toBeVisible(); // note is mandatory
  await dialog.getByLabel(/^Note/).focus();
  await page.keyboard.type('Valve replaced; supply restored this evening.');
  await expectAccessible(page);
  await press(page, dialog.getByRole('button', { name: 'Mark resolved' }));
  await expect(page.getByRole('status').filter({ hasText: 'Marked as resolved.' })).toBeVisible();
  await expect(page.getByRole('list').filter({ hasText: 'Valve replaced; supply restored' })).toBeVisible();
});
