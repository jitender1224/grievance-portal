import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

export type Persona = 'Meena' | 'Rakesh' | 'Anita';

export function account(p: Persona): { mobile: string; password: string } {
  return (JSON.parse(process.env.E2E_ACCOUNTS ?? '{}') as Record<Persona, { mobile: string; password: string }>)[p];
}

/** Keyboard only: focus, type, Enter - no mouse clicks anywhere in the journeys. */
export async function press(page: Page, locator: ReturnType<Page['getByRole']>, key = 'Enter') {
  await locator.focus();
  await page.keyboard.press(key);
}

export async function login(page: Page, who: Persona) {
  const { mobile, password } = account(who);
  await page.goto('/login');
  await page.getByLabel(/Mobile number/).focus();
  await page.keyboard.type(mobile);
  await page.keyboard.press('Tab');
  await page.keyboard.type(password);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible();
}

/** WCAG 2.1 A/AA rules in a real browser, including colour contrast. Any violation fails. */
export async function expectAccessible(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(result.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

/** Mobile-first: nothing may force horizontal scrolling at 360 px. */
export async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

export async function switchTo(page: Page, lang: 'hi' | 'en') {
  await press(page, page.getByRole('button', { name: lang === 'hi' ? 'हिन्दी' : 'English' }));
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
}
