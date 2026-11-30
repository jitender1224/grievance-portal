import { render } from '@testing-library/react';
import axe from 'axe-core';
import { MemoryRouter } from 'react-router';
import { expect, vi } from 'vitest';
import { AppRoutes, Providers } from '../src/App';

export interface Call {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: unknown;
}

type Handler = (call: Call) => { status?: number; body?: unknown } | undefined;

/**
 * Fake API: `routes` maps "METHOD /path" (path without query) to a handler. CSRF and an anonymous /me are built in.
 * Every request is recorded so tests can assert exactly what the page sent.
 */
export function mockApi(handlers: Record<string, Handler>, opts: { user?: Record<string, unknown> | null } = {}) {
  const calls: Call[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), 'https://portal.test');
    const method = (init.method ?? 'GET').toUpperCase();
    const headers = Object.fromEntries(Object.entries((init.headers as Record<string, string>) ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
    let body: unknown = init.body;
    if (typeof init.body === 'string') body = JSON.parse(init.body);
    const call = { method, path: url.pathname + url.search, headers, body };
    calls.push(call);
    const key = `${method} ${url.pathname}`;
    let res = handlers[key]?.(call);
    if (!res && key === 'GET /api/auth/csrf') res = { body: { csrfToken: 'csrf-test-token' } };
    if (!res && key === 'GET /api/auth/me') res = opts.user ? { body: { user: opts.user } } : { status: 401, body: { error: { code: 'UNAUTHENTICATED', message: 'Please log in.' } } };
    if (!res && key === 'GET /api/categories') res = { body: { items: CATEGORIES } };
    res ??= { status: 404, body: { error: { code: 'NOT_FOUND', message: 'Not found', requestId: 'req-404' } } };
    return new Response(res.status === 204 ? null : JSON.stringify(res.body ?? {}), {
      status: res.status ?? 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}

export const CATEGORIES = [
  { code: 'WATER_NO_SUPPLY', name: { en: 'No water supply', hi: 'पानी की आपूर्ति नहीं' } },
  { code: 'STREETLIGHT', name: { en: 'Streetlight not working', hi: 'स्ट्रीटलाइट खराब' } },
];

export const USERS = {
  meena: { id: 'u1', name: 'Meena Sharma', role: 'CITIZEN', mobileMasked: 'XXXXXX1001', preferredLanguage: 'en', departmentId: null, mustChangePassword: false },
  rakesh: { id: 'u2', name: 'Rakesh Verma', role: 'OFFICER', mobileMasked: 'XXXXXX1002', preferredLanguage: 'en', departmentId: 'd1', mustChangePassword: false },
  anita: { id: 'u3', name: 'Anita Desai', role: 'ADMIN', mobileMasked: 'XXXXXX1003', preferredLanguage: 'en', departmentId: null, mustChangePassword: false },
};

export function renderAt(path: string) {
  return render(
    <Providers>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </Providers>,
  );
}

/** axe in jsdom (no layout, so colour contrast is checked in Playwright instead). Fails on serious/critical issues. */
export async function expectNoA11yViolations(container: Element = document.body) {
  const result = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
  const serious = result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

export const COMPLAINT = {
  referenceId: 'GRV-2026-0000001-4',
  status: 'ASSIGNED',
  categoryCode: 'WATER_NO_SUPPLY',
  title: 'No water since Monday',
  departmentId: 'd1',
  isOverdue: false,
  attachmentCount: 1,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  description: 'Our lane has had no piped water supply since Monday morning.',
  location: 'Ward 7, 110052',
  assignedOfficerId: null,
  pushbackCount: 0,
  resolvedAt: null,
  autoCloseAt: null,
  attachments: [{ id: 'a1', originalName: 'water bill.pdf', mime: 'application/pdf', size: 2048 }],
};

export const EVENTS = [
  { seq: 1, type: 'CREATED', fromStatus: null, toStatus: 'SUBMITTED', actorRole: 'CITIZEN', reasonCode: null, note: null, departmentId: null, fromDepartmentId: null, attachmentId: null, createdAt: '2026-12-01T10:00:00.000Z' },
  { seq: 2, type: 'STATUS_CHANGED', fromStatus: 'SUBMITTED', toStatus: 'ASSIGNED', actorRole: 'SYSTEM', reasonCode: null, note: null, departmentId: 'd1', fromDepartmentId: null, attachmentId: null, createdAt: '2026-12-01T10:00:00.000Z' },
];
