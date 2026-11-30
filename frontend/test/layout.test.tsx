import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations, mockApi, renderAt } from './utils';

describe('layout: landmarks, skip link, GIGW footer, language switch (P5-P7)', () => {
  it('has one banner, navigation, main and contentinfo; the skip link is the first tab stop and targets #main', async () => {
    mockApi({});
    renderAt('/');
    await screen.findByRole('heading', { level: 1 });
    expect(screen.getAllByRole('banner')).toHaveLength(1);
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getAllByRole('contentinfo')).toHaveLength(1);
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeTruthy();
    const user = userEvent.setup();
    (document.activeElement as HTMLElement | null)?.blur();
    await user.tab();
    expect(document.activeElement?.textContent).toBe('Skip to main content');
    expect(document.activeElement?.getAttribute('href')).toBe('#main');
    expect(document.getElementById('main')?.tagName).toBe('MAIN');
    await user.keyboard('{Enter}');
    expect(document.activeElement?.id).toBe('main');
  });

  it('footer carries the GIGW pages and a Last updated date', async () => {
    mockApi({});
    renderAt('/');
    const footer = await screen.findByRole('contentinfo');
    for (const name of ['Privacy Policy', 'Terms of Use', 'Help', 'Accessibility statement', 'Contact us', 'Sitemap']) {
      expect(within(footer).getByRole('link', { name }).getAttribute('href')).toMatch(/^\//);
    }
    expect(within(footer).getByText(/Last updated/)).toBeTruthy();
    expect(footer.querySelector('time')?.getAttribute('dateTime')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('switches to Hindi from the keyboard: text, <html lang> and pressed state change, and it is announced', async () => {
    mockApi({});
    renderAt('/');
    await screen.findByRole('heading', { level: 1 });
    const user = userEvent.setup();
    const hindi = screen.getByRole('button', { name: 'हिन्दी' });
    expect(hindi.getAttribute('aria-pressed')).toBe('false');
    hindi.focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(document.documentElement.lang).toBe('hi'));
    expect(screen.getByRole('link', { name: 'गोपनीयता नीति' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'हिन्दी' }).getAttribute('aria-pressed')).toBe('true');
    await waitFor(() => expect(screen.getByTestId('live-region').textContent).toContain('हिन्दी'));
  });

  it('home page has no serious axe violations in English and Hindi', async () => {
    mockApi({});
    const { container } = renderAt('/');
    await screen.findByRole('heading', { level: 1 });
    await expectNoA11yViolations(container);
    await userEvent.setup().click(screen.getByRole('button', { name: 'हिन्दी' }));
    await waitFor(() => expect(document.documentElement.lang).toBe('hi'));
    await expectNoA11yViolations(container);
  });
});
