import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations, mockApi, renderAt } from './utils';

async function fill() {
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText(/Full name/), 'Meena Sharma');
  await user.type(screen.getByLabelText(/Mobile number/), '9000001001');
  await user.type(screen.getByLabelText(/New password/), 'river-lantern-quietly-42');
  return user;
}

describe('citizen sign-up with DPDP consent (P1-P3)', () => {
  it('the consent checkbox is unticked by default, required, and explains the purpose', async () => {
    mockApi({});
    renderAt('/register');
    const box = (await screen.findByRole('checkbox', { name: /I agree to the processing/ })) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(box.required).toBe(true);
    expect(box.getAttribute('aria-describedby')).toContain('consent-purpose');
    expect(document.getElementById('consent-purpose')?.textContent).toMatch(/only to register and handle your grievances/);
    expect(screen.getByRole('group', { name: /Digital Personal Data Protection Act, 2023/ })).toBeTruthy();
  });

  it('refuses to submit without consent: the error is tied to the checkbox and nothing is sent', async () => {
    const { calls } = mockApi({});
    renderAt('/register');
    const user = await fill();
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    const box = screen.getByRole('checkbox', { name: /I agree/ });
    await waitFor(() => expect(box.getAttribute('aria-invalid')).toBe('true'));
    expect(document.getElementById('consent-error')?.textContent).toBe('You must give consent to create an account.');
    expect(box.getAttribute('aria-describedby')).toContain('consent-error');
    expect(calls.some((c) => c.path === '/api/auth/register')).toBe(false);
  });

  it('with consent, sends {accepted: true, version} and moves to OTP verification', async () => {
    const { calls } = mockApi({ 'POST /api/auth/register': () => ({ status: 202, body: { status: 'ACCEPTED' } }) });
    renderAt('/register');
    const user = await fill();
    await user.click(screen.getByRole('checkbox', { name: /I agree/ }));
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    await screen.findByRole('heading', { level: 1, name: 'Verify your mobile number' });
    const sent = calls.find((c) => c.path === '/api/auth/register')!;
    expect(sent.body).toMatchObject({ name: 'Meena Sharma', mobile: '9000001001', consent: { accepted: true, version: 'v0-draft' } });
    expect(Object.keys(sent.body as object).sort()).toEqual(['consent', 'mobile', 'name', 'password', 'preferredLanguage']);
  });

  it('has no Aadhaar field or text, and no serious axe violations', async () => {
    mockApi({});
    const { container } = renderAt('/register');
    await screen.findByRole('checkbox', { name: /I agree/ });
    expect(container.innerHTML).not.toMatch(/aadhaar|आधार/i);
    await expectNoA11yViolations(container);
  });
});
