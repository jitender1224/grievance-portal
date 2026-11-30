import { expect, test } from '@playwright/test';
import { login, press } from './helpers';

/**
 * Stored XSS end to end in Chrome (security-audit vector 7): a citizen submits payloads, which are stored as data and
 * shown as text to the citizen and the officer. Any script execution would trip the dialog trap or set window.__xss.
 */
test('payloads in a grievance are stored and displayed as text for the citizen and the officer', async ({ page, browser }) => {
  const dialogs: string[] = [];
  page.on('dialog', (d) => {
    dialogs.push(d.message());
    void d.dismiss();
  });
  await login(page, 'Meena');
  await press(page, page.getByRole('link', { name: 'File a grievance' }).first());
  await page.getByLabel(/Category/).selectOption({ label: 'Pipeline leakage' });
  const title = '<img src=x onerror=alert(1)>';
  const description = '<script>alert(2)</script> leaking pipe "><svg onload=alert(3)>';
  await page.getByLabel(/^Title/).fill(title);
  await page.getByLabel(/^Description/).fill(description);
  await page.getByLabel(/^Location/).fill('<b onmouseover=alert(4)>Ward 7</b>');
  await press(page, page.getByRole('button', { name: 'Submit grievance' }));
  await expect(page.getByRole('heading', { level: 2, name: title })).toBeVisible();
  await expect(page.getByText(description)).toBeVisible();
  expect(await page.locator('main img, main script, main b').count()).toBe(0);
  const url = page.url();

  const officerContext = await browser.newContext({ ignoreHTTPSErrors: true, baseURL: 'https://localhost:15173', viewport: { width: 360, height: 740 } });
  const officer = await officerContext.newPage();
  officer.on('dialog', (d) => {
    dialogs.push(d.message());
    void d.dismiss();
  });
  await login(officer, 'Rakesh');
  await expect(officer.getByRole('cell', { name: title })).toBeVisible();
  await officer.goto(url.replace('/citizen/', '/officer/'));
  await expect(officer.getByRole('heading', { level: 2, name: title })).toBeVisible();
  expect(await officer.locator('main img, main script, main b').count()).toBe(0);

  expect(dialogs).toEqual([]);
  expect(await page.evaluate(() => (window as unknown as { __xss?: unknown }).__xss)).toBeUndefined();
  await officerContext.close();
});

test('the production page ships a strict Content-Security-Policy', async ({ page }) => {
  await page.goto('/');
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("script-src 'self'");
  expect(csp).toContain("object-src 'none'");
  expect(csp).not.toMatch(/unsafe-inline|unsafe-eval/);
  // An injected inline script is blocked by the policy.
  const ran = await page.evaluate(() => {
    const s = document.createElement('script');
    s.textContent = 'window.__inline = 1';
    document.head.appendChild(s);
    return (window as unknown as { __inline?: number }).__inline ?? 0;
  });
  expect(ran).toBe(0);
});
