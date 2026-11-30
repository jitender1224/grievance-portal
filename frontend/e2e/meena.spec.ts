import { expect, test } from '@playwright/test';
import { expectAccessible, expectNoHorizontalScroll, login, press, switchTo } from './helpers';

test('Meena (citizen) files a grievance with a PDF and confirms a resolved one, keyboard only', async ({ page }) => {
  await login(page, 'Meena');
  await expect(page.getByRole('heading', { level: 1, name: 'My grievances' })).toBeFocused();
  await expect(page.getByRole('table', { name: /Grievances you have filed/ })).toBeVisible();
  await expectAccessible(page);
  await expectNoHorizontalScroll(page);

  await press(page, page.getByRole('link', { name: 'File a grievance' }).first());
  await expect(page.getByRole('heading', { level: 1, name: 'File a grievance' })).toBeVisible();
  const category = page.getByLabel(/Category/);
  await expect(category.locator('option', { hasText: 'Pipeline leakage' })).toHaveCount(1);
  await category.focus();
  await category.selectOption({ label: 'Pipeline leakage' }); // native select; Chrome changes it with arrow keys
  await page.keyboard.press('Tab');
  await page.keyboard.type('Leak outside house number 14');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Clean water has been leaking from the main pipe outside our gate for two days.');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Ward 7, Shastri Nagar, 110052');
  await page.getByLabel(/Attachment/).setInputFiles({ name: 'photo-receipt.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\n%%EOF\n') });
  await expectAccessible(page);
  await press(page, page.getByRole('button', { name: 'Submit grievance' }));

  const h1 = page.getByRole('heading', { level: 1, name: /^Grievance GRV-\d{4}-\d{7}-\d$/ });
  await expect(h1).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /Your reference ID is GRV-/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Download photo-receipt\.pdf/ })).toBeVisible();
  await expectAccessible(page);

  // Confirm the seeded RESOLVED grievance from the auto-close banner.
  await press(page, page.getByRole('link', { name: 'My grievances' }));
  await press(page, page.getByRole('row', { name: /Muddy water from the tap/ }).getByRole('link'));
  await expect(page.getByRole('note')).toContainText('will close automatically');
  await switchTo(page, 'hi');
  await expect(page.getByRole('note')).toContainText('अपने आप बंद');
  await expectAccessible(page);
  await switchTo(page, 'en');
  const confirm = page.getByRole('button', { name: 'Confirm it is fixed' });
  await press(page, confirm);
  const dialog = page.getByRole('dialog', { name: 'Confirm the resolution' });
  await expect(dialog).toBeVisible();
  await expectAccessible(page);
  await press(page, dialog.getByRole('button', { name: 'Confirm and close' }));
  await expect(page.getByRole('status').filter({ hasText: 'The grievance is closed' })).toBeVisible();
  await expect(page.getByText('Closed').first()).toBeVisible();
});
