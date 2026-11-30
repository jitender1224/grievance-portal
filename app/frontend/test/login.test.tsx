import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations, mockApi, renderAt, USERS } from './utils';

describe('login', () => {
  it('shows the API error as an alert next to the form', async () => {
    mockApi({ 'POST /api/auth/login': () => ({ status: 401, body: { error: { code: 'INVALID_CREDENTIALS', message: 'Login failed.', requestId: 'r-9' } } }) });
    const { container } = renderAt('/login');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(/Mobile number/), '9000001002');
    await user.type(screen.getByLabelText(/^Password/), 'wrong-password');
    await user.keyboard('{Enter}');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Login failed.');
    expect(alert.textContent).toContain('r-9');
    await expectNoA11yViolations(container);
  });

  it.each(['//evil.example/x', '/\\evil.example/x', 'https://evil.example/x'])('never follows an off-site ?next= (%s)', async (next) => {
    mockApi({ 'POST /api/auth/login': () => ({ body: { user: USERS.meena } }), 'GET /api/complaints': () => ({ body: { items: [], nextCursor: null } }) });
    renderAt(`/login?next=${encodeURIComponent(next)}`);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(/Mobile number/), '9000001001');
    await user.type(screen.getByLabelText(/^Password/), 'river-lantern-quietly-42');
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'My grievances' })).toBeTruthy();
  });

  it('sends the officer to the department queue, and the new page title takes focus', async () => {
    mockApi({
      'POST /api/auth/login': () => ({ body: { user: USERS.rakesh } }),
      'GET /api/complaints': () => ({ body: { items: [], nextCursor: null } }),
    });
    renderAt('/login');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(/Mobile number/), '9000001002');
    await user.type(screen.getByLabelText(/^Password/), 'monsoon-ledger-harbour-77');
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    const h1 = await screen.findByRole('heading', { level: 1, name: 'Department queue' });
    expect(document.activeElement).toBe(h1);
  });
});
