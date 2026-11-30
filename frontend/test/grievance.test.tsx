import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { COMPLAINT, EVENTS, expectNoA11yViolations, mockApi, renderAt, USERS } from './utils';

describe('citizen: file a grievance', () => {
  it('validates with the shared schema, ties errors to fields and focuses the first invalid one', async () => {
    const { calls } = mockApi({}, { user: USERS.meena });
    renderAt('/citizen/new');
    const user = userEvent.setup();
    await screen.findByRole('option', { name: 'No water supply' });
    await user.click(screen.getByRole('button', { name: 'Submit grievance' }));
    const category = screen.getByLabelText(/Category/);
    await waitFor(() => expect(category.getAttribute('aria-invalid')).toBe('true'));
    // Focus moves in an effect after the error render, so wait for it rather than reading it in the same tick.
    await waitFor(() => expect(document.activeElement).toBe(category));
    const title = screen.getByLabelText(/^Title/);
    const errId = title.getAttribute('aria-describedby')!.split(' ').find((id) => id.endsWith('-error'))!;
    expect(document.getElementById(errId)?.textContent).toMatch(/Enter/);
    expect(calls.some((c) => c.method === 'POST' && c.path === '/api/complaints')).toBe(false);
  });

  it('refuses a file over 5 MB before upload', async () => {
    const { calls } = mockApi({}, { user: USERS.meena });
    renderAt('/citizen/new');
    const user = userEvent.setup();
    await screen.findByRole('option', { name: 'No water supply' });
    await user.selectOptions(screen.getByLabelText(/Category/), 'WATER_NO_SUPPLY');
    await user.type(screen.getByLabelText(/^Title/), 'No water since Monday');
    await user.type(screen.getByLabelText(/^Description/), 'Our lane has had no piped water supply since Monday morning.');
    await user.type(screen.getByLabelText(/^Location/), 'Ward 7, 110052');
    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'big.pdf', { type: 'application/pdf' });
    await user.upload(screen.getByLabelText(/Attachment/), big);
    await user.click(screen.getByRole('button', { name: 'Submit grievance' }));
    await screen.findByText('The file must be 5 MB or smaller.');
    expect(calls.some((c) => c.method === 'POST' && c.path === '/api/complaints')).toBe(false);
  });

  it('sends multipart with the fields and one attachment, then opens the new grievance and announces its ID', async () => {
    const { calls } = mockApi(
      {
        'POST /api/complaints': () => ({ status: 201, body: { referenceId: COMPLAINT.referenceId, status: 'ASSIGNED' } }),
        [`GET /api/complaints/${COMPLAINT.referenceId}`]: () => ({ body: COMPLAINT }),
        [`GET /api/complaints/${COMPLAINT.referenceId}/events`]: () => ({ body: { items: EVENTS } }),
      },
      { user: USERS.meena },
    );
    const { container } = renderAt('/citizen/new');
    const user = userEvent.setup();
    await screen.findByRole('option', { name: 'No water supply' });
    await user.selectOptions(screen.getByLabelText(/Category/), 'WATER_NO_SUPPLY');
    await user.type(screen.getByLabelText(/^Title/), 'No water since Monday');
    await user.type(screen.getByLabelText(/^Description/), 'Our lane has had no piped water supply since Monday morning.');
    await user.type(screen.getByLabelText(/^Location/), 'Ward 7, 110052');
    await user.upload(screen.getByLabelText(/Attachment/), new File(['%PDF-1.4'], 'bill.pdf', { type: 'application/pdf' }));
    await expectNoA11yViolations(container);
    await user.click(screen.getByRole('button', { name: 'Submit grievance' }));
    await screen.findByRole('heading', { level: 1, name: `Grievance ${COMPLAINT.referenceId}` });
    const post = calls.find((c) => c.method === 'POST' && c.path === '/api/complaints')!;
    const form = post.body as FormData;
    expect(form).toBeInstanceOf(FormData);
    expect(form.get('categoryCode')).toBe('WATER_NO_SUPPLY');
    expect((form.get('attachment') as File).name).toBe('bill.pdf');
    expect(post.headers['x-csrf-token']).toBe('csrf-test-token');
    await waitFor(() => expect(screen.getByTestId('live-region').textContent).toContain(COMPLAINT.referenceId));
  });
});

function detailApi(complaint: Record<string, unknown>, user: (typeof USERS)[keyof typeof USERS], extra: Record<string, () => { status?: number; body?: unknown }> = {}) {
  return mockApi(
    {
      [`GET /api/complaints/${COMPLAINT.referenceId}`]: () => ({ body: complaint }),
      [`GET /api/complaints/${COMPLAINT.referenceId}/events`]: () => ({ body: { items: EVENTS } }),
      ...extra,
    },
    { user },
  );
}

describe('grievance detail: role actions in accessible dialogs', () => {
  it('officer starts work: the dialog takes focus, needs a note, Esc returns focus to the trigger', async () => {
    const { calls } = detailApi(COMPLAINT, USERS.rakesh, {
      [`POST /api/complaints/${COMPLAINT.referenceId}/start`]: () => ({ body: { ...COMPLAINT, status: 'IN_PROGRESS' } }),
    });
    const { container } = renderAt(`/officer/g/${COMPLAINT.referenceId}`);
    const user = userEvent.setup();
    const trigger = await screen.findByRole('button', { name: 'Start work' });
    expect(screen.queryByRole('button', { name: 'Mark resolved' })).toBeNull(); // not allowed from ASSIGNED
    await expectNoA11yViolations(container);

    trigger.focus();
    await user.keyboard('{Enter}');
    const dialog = await screen.findByRole('dialog', { name: 'Start work on this grievance' });
    const note = within(dialog).getByLabelText(/^Note/);
    expect(document.activeElement).toBe(note);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(trigger);

    await user.keyboard('{Enter}');
    const again = await screen.findByRole('dialog');
    await user.click(within(again).getByRole('button', { name: 'Start work' }));
    expect(within(again).getByLabelText(/^Note/).getAttribute('aria-invalid')).toBe('true');
    expect(calls.some((c) => c.path.endsWith('/start'))).toBe(false);

    await user.type(within(again).getByLabelText(/^Note/), 'Inspecting the main line today.');
    await user.click(within(again).getByRole('button', { name: 'Start work' }));
    await waitFor(() => expect(screen.getByTestId('live-region').textContent).toBe('Work started.'));
    expect(calls.find((c) => c.path.endsWith('/start'))!.body).toEqual({ note: 'Inspecting the main line today.' });
  });

  it('citizen sees the auto-close banner with confirm and one pushback; pushback disappears after the limit', async () => {
    const resolved = { ...COMPLAINT, status: 'RESOLVED', resolvedAt: '2026-12-02T10:00:00.000Z', autoCloseAt: '2026-12-09T10:00:00.000Z' };
    detailApi(resolved, USERS.meena);
    const first = renderAt(`/citizen/g/${COMPLAINT.referenceId}`);
    expect((await screen.findByRole('note')).textContent).toMatch(/will close automatically on/);
    expect(screen.getByRole('button', { name: 'Confirm it is fixed' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Not fixed - reopen' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Download water bill\.pdf/ }).getAttribute('href')).toBe(`/api/complaints/${COMPLAINT.referenceId}/attachments/a1`);
    first.unmount();

    detailApi({ ...resolved, pushbackCount: 1 }, USERS.meena);
    renderAt(`/citizen/g/${COMPLAINT.referenceId}`);
    await screen.findByRole('button', { name: 'Confirm it is fixed' });
    expect(screen.queryByRole('button', { name: 'Not fixed - reopen' })).toBeNull();
  });

  it('a 404 from the API (another citizen or department) shows a not-found page, not data', async () => {
    mockApi({}, { user: USERS.meena });
    renderAt('/citizen/g/GRV-2026-0000009-1');
    expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeTruthy();
  });

  it('a citizen cannot open the officer area (guard), the API remains the authority', async () => {
    mockApi({}, { user: USERS.meena });
    renderAt('/officer');
    expect(await screen.findByRole('heading', { level: 1, name: 'Not available' })).toBeTruthy();
  });
});

describe('officer queue: accessible table and filters', () => {
  it('has a caption, column and row headers, a text overdue badge, and filters by overdue', async () => {
    const { calls } = mockApi(
      { 'GET /api/complaints': () => ({ body: { items: [{ ...COMPLAINT, isOverdue: true }], nextCursor: null } }) },
      { user: USERS.rakesh },
    );
    const { container } = renderAt('/officer');
    const table = await screen.findByRole('table', { name: 'Grievances for your department, newest first' });
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Reference ID', 'Title', 'Status', 'Filed on']);
    expect(within(table).getByRole('rowheader').textContent).toBe(COMPLAINT.referenceId);
    expect(within(table).getByText('Overdue')).toBeTruthy();
    expect(screen.getByRole('region', { name: /Grievances for your department/ }).tabIndex).toBe(0);
    await expectNoA11yViolations(container);
    await userEvent.setup().click(screen.getByRole('checkbox', { name: 'Only overdue grievances' }));
    await waitFor(() => expect(calls.some((c) => c.path === '/api/complaints?overdue=true')).toBe(true));
  });
});

describe('admin', () => {
  it('shows a new officer temporary password once, in a dialog', async () => {
    mockApi(
      {
        'GET /api/admin/officers': () => ({ body: { items: [] } }),
        'GET /api/admin/departments': () => ({ body: { items: [{ id: '6b0d15177369e7338c74a84f', code: 'WATER', name: { en: 'Water', hi: 'जल' }, active: true }] } }),
        'POST /api/admin/officers': () => ({
          status: 201,
          body: { officer: { id: 'o1', name: 'Ravi Kumar', mobileMasked: 'XXXXXX0401', departmentId: '6b0d15177369e7338c74a84f', active: true, mustChangePassword: true }, temporaryPassword: 'Tmp-Pass-1234567890ab' },
        }),
      },
      { user: USERS.anita },
    );
    const { container } = renderAt('/admin/officers');
    const user = userEvent.setup();
    await screen.findByRole('option', { name: 'Water' });
    await user.type(screen.getByLabelText(/Full name/), 'Ravi Kumar');
    await user.type(screen.getByLabelText(/Mobile number/), '9000000401');
    await user.selectOptions(screen.getByLabelText(/^Department/), '6b0d15177369e7338c74a84f');
    await expectNoA11yViolations(container);
    await user.click(screen.getByRole('button', { name: 'Add officer' }));
    const dialog = await screen.findByRole('dialog', { name: 'Officer account created' });
    expect(within(dialog).getByText('Tmp-Pass-1234567890ab')).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'I have handed it over' }));
    await waitFor(() => expect(screen.queryByText('Tmp-Pass-1234567890ab')).toBeNull());
  });

  it('metrics render as captioned tables', async () => {
    mockApi(
      {
        'GET /api/admin/metrics': () => ({
          body: {
            from: '2026-11-01T00:00:00.000Z',
            to: '2026-12-01T00:00:00.000Z',
            departments: [
              { departmentId: 'd1', code: 'WATER', name: { en: 'Water', hi: 'जल' }, counts: { total: 3, open: 1, overdue: 1, byStatus: {} }, reopenRate: 0.5, pickupHours: { n: 3, median: 4, p90: 6 }, workHours: { n: 0, median: null, p90: null }, endToEndHours: { n: 0, median: null, p90: null } },
            ],
          },
        }),
      },
      { user: USERS.anita },
    );
    const { container } = renderAt('/admin/metrics');
    const times = await screen.findByRole('table', { name: /Time taken per stage/ });
    expect(within(times).getByText('4 h / 6 h (n=3)')).toBeTruthy();
    expect(screen.getByRole('table', { name: 'Grievances per department' })).toBeTruthy();
    await expectNoA11yViolations(container);
  });
});
