import { expect, test } from '@playwright/test';
import { expectAccessible, expectNoHorizontalScroll, press, switchTo } from './helpers';

const PUBLIC = ['/', '/login', '/register', '/forgot-password', '/privacy', '/terms', '/help', '/accessibility', '/contact', '/sitemap'];

test.describe('public pages in Chrome at 360 px: WCAG 2.1 AA (axe incl. contrast), EN + HI, no sideways scroll', () => {
  for (const path of PUBLIC) {
    test(path, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expectAccessible(page);
      await expectNoHorizontalScroll(page);
      await switchTo(page, 'hi');
      await expect(page.getByRole('contentinfo').getByRole('link', { name: 'गोपनीयता नीति' })).toBeVisible();
      await expectAccessible(page);
      await expectNoHorizontalScroll(page);
      await switchTo(page, 'en');
    });
  }

  test('the skip link is the first Tab stop, is visible when focused, and moves focus to main', async ({ page }) => {
    await page.goto('/help');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to main content' });
    await expect(skip).toBeFocused();
    const box = await skip.boundingBox();
    expect(box && box.y >= 0).toBe(true);
    await page.keyboard.press('Enter');
    await expect(page.locator('main#main')).toBeFocused();
  });

  test('the language choice survives a reload (cookie, not web storage)', async ({ page }) => {
    await page.goto('/');
    await switchTo(page, 'hi');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
    // Reading the length only, to prove nothing is stored there (A2).
    // eslint-disable-next-line no-restricted-syntax
    expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
    await press(page, page.getByRole('button', { name: 'English' }));
  });

  test('a new citizen registers with the consent checkbox and verifies the OTP, keyboard only', async ({ page }) => {
    await page.goto('/register');
    const consent = page.getByRole('checkbox', { name: /I agree to the processing/ });
    await expect(consent).not.toBeChecked();
    await page.getByLabel(/Full name/).focus();
    await page.keyboard.type('Pooja Nair');
    await page.keyboard.press('Tab');
    await page.keyboard.type('9000001099');
    await page.keyboard.press('Tab');
    await page.keyboard.type('saffron-window-quietly-58');
    await press(page, page.getByRole('button', { name: 'Create account' }));
    await expect(page.getByText('You must give consent to create an account.')).toBeVisible();
    await expect(consent).toBeFocused(); // focus moved to the first invalid field
    await page.keyboard.press('Space');
    await expect(consent).toBeChecked();
    await press(page, page.getByRole('button', { name: 'Create account' }));
    await expect(page.getByRole('heading', { level: 1, name: 'Verify your mobile number' })).toBeVisible();
    const otp = await page.request.get('/api/dev/otp?mobile=9000001099');
    const { code } = (await otp.json()) as { code: string };
    await page.getByLabel(/One-time password/).focus();
    await page.keyboard.type(code);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Log in' })).toBeVisible();
    expect(await page.content()).not.toMatch(/aadhaar/i);
  });
});
