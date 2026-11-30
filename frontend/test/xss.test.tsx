import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { COMPLAINT, EVENTS, mockApi, renderAt, USERS } from './utils';

/** Stored XSS (S3, security-audit vector 7): citizen- and officer-supplied text must render as inert text. */
const PAYLOADS = ['<img src=x onerror="window.__xss=1">', '<script>window.__xss=2</script>', '"><svg onload=window.__xss=3>', 'javascript:window.__xss=4'];

describe('stored XSS payloads render as text, never as markup', () => {
  it.each(PAYLOADS)('%s in title, description, location, note and file name', async (payload) => {
    const evil = { ...COMPLAINT, title: payload, description: payload, location: payload, attachments: [{ ...COMPLAINT.attachments[0]!, originalName: `${payload}.pdf` }] };
    const events = [...EVENTS, { ...EVENTS[1]!, seq: 3, note: payload }];
    mockApi(
      {
        [`GET /api/complaints/${COMPLAINT.referenceId}`]: () => ({ body: evil }),
        [`GET /api/complaints/${COMPLAINT.referenceId}/events`]: () => ({ body: { items: events } }),
        'GET /api/complaints': () => ({ body: { items: [{ ...COMPLAINT, title: payload }], nextCursor: null } }),
      },
      { user: USERS.rakesh },
    );
    const detail = renderAt(`/officer/g/${COMPLAINT.referenceId}`);
    await screen.findByRole('heading', { level: 2, name: payload });
    const main = document.querySelector('main')!;
    expect(main.querySelectorAll('main img, main script, main svg:not(.emblem)').length).toBe(0);
    expect(main.querySelector('[onerror], [onload]')).toBeNull();
    expect(main.textContent).toContain(payload); // shown literally
    for (const a of main.querySelectorAll('a')) expect(a.getAttribute('href') ?? '').not.toMatch(/^javascript:/i);
    expect((window as unknown as { __xss?: number }).__xss).toBeUndefined();
    detail.unmount();

    renderAt('/officer');
    await screen.findByRole('cell', { name: payload });
    expect(document.querySelector('main img, main script')).toBeNull();
    expect((window as unknown as { __xss?: number }).__xss).toBeUndefined();
  });
});
