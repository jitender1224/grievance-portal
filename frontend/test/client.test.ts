import { describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../src/api/client';
import { changeLanguage } from '../src/i18n';
import { mockApi } from './utils';

describe('API client (knowledge/frontend.md)', () => {
  it('sends the CSRF token on state-changing requests, never on GET, and the current language', async () => {
    const { calls } = mockApi({ 'POST /api/x': () => ({ body: { ok: true } }), 'GET /api/y': () => ({ body: { ok: true } }) });
    await changeLanguage('hi');
    await api('POST', '/api/x', { body: { a: 1 } });
    await api('GET', '/api/y');
    const post = calls.find((c) => c.path === '/api/x')!;
    const get = calls.find((c) => c.path === '/api/y')!;
    expect(post.headers['x-csrf-token']).toBe('csrf-test-token');
    expect(post.headers['accept-language']).toBe('hi');
    expect(post.body).toEqual({ a: 1 });
    expect(get.headers['x-csrf-token']).toBeUndefined();
  });

  it('on 401 refreshes once and retries once', async () => {
    let n = 0;
    const { calls } = mockApi({
      'GET /api/z': () => (n++ === 0 ? { status: 401, body: { error: { code: 'UNAUTHENTICATED' } } } : { body: { ok: true } }),
      'POST /api/auth/refresh': () => ({ body: { status: 'REFRESHED' } }),
    });
    expect(await api('GET', '/api/z')).toEqual({ ok: true });
    expect(calls.filter((c) => c.path === '/api/auth/refresh')).toHaveLength(1);
    expect(calls.filter((c) => c.path === '/api/z')).toHaveLength(2);
  });

  it('surfaces the API error message, code and request id', async () => {
    mockApi({ 'GET /api/w': () => ({ status: 409, body: { error: { code: 'INVALID_TRANSITION', message: 'Not allowed now', requestId: 'r-1' } } }) });
    await expect(api('GET', '/api/w')).rejects.toMatchObject({ status: 409, code: 'INVALID_TRANSITION', message: 'Not allowed now', requestId: 'r-1' });
    await expect(api('GET', '/api/w')).rejects.toBeInstanceOf(ApiError);
  });

  it('never touches web storage (A2)', async () => {
    const set = vi.spyOn(Storage.prototype, 'setItem');
    const get = vi.spyOn(Storage.prototype, 'getItem');
    mockApi({ 'POST /api/x': () => ({ body: {} }) });
    await api('POST', '/api/x', { body: {} });
    expect(set).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });
});
