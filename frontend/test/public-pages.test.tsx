import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { changeLanguage } from '../src/i18n';
import { expectNoA11yViolations, mockApi, renderAt } from './utils';

const PAGES: [string, string, string][] = [
  ['/privacy', 'Privacy Policy', 'गोपनीयता नीति'],
  ['/terms', 'Terms of Use', 'उपयोग की शर्तें'],
  ['/help', 'Help', 'सहायता'],
  ['/accessibility', 'Accessibility statement', 'सुगम्यता विवरण'],
  ['/contact', 'Contact us', 'संपर्क करें'],
  ['/sitemap', 'Sitemap', 'साइट मानचित्र'],
  ['/login', 'Log in', 'लॉग इन करें'],
  ['/forgot-password', 'Reset your password', 'अपना पासवर्ड रीसेट करें'],
  ['/no-such-page', 'Page not found', 'पेज नहीं मिला'],
];

describe('public pages render in both languages without serious axe violations', () => {
  it.each(PAGES)('%s', async (path, en, hi) => {
    mockApi({});
    const { container, unmount } = renderAt(path);
    expect(await screen.findByRole('heading', { level: 1, name: en })).toBeTruthy();
    await expectNoA11yViolations(container);
    unmount();
    await changeLanguage('hi');
    renderAt(path);
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: hi })).toBeTruthy());
  });
});
