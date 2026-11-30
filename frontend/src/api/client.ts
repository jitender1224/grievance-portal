import i18n from '../i18n';

/** API failure carrying the server's localised, generic message and request id (standing rules 6, S9). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId?: string,
    readonly fields?: { path: string; issue: string }[],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

let csrfToken: string | null = null;
let onUnauthenticated: (() => void) | undefined;

export function setOnUnauthenticated(fn: () => void): void {
  onUnauthenticated = fn;
}

/** New CSRF token after login, logout and refresh (plan 01 P7). */
export async function renewCsrf(): Promise<string> {
  const res = await fetch('/api/auth/csrf', { credentials: 'include', headers: { Accept: 'application/json' } });
  const body = (await res.json()) as { csrfToken: string };
  csrfToken = body.csrfToken;
  return csrfToken;
}

async function refreshSession(): Promise<boolean> {
  try {
    const res = await fetch('/api/auth/refresh', {
      method: 'POST',
      credentials: 'include',
      headers: { Accept: 'application/json', 'X-CSRF-Token': csrfToken ?? (await renewCsrf()) },
    });
    if (!res.ok) return false;
    await renewCsrf();
    return true;
  } catch {
    return false;
  }
}

type Method = 'GET' | 'POST' | 'PATCH';
interface Options {
  body?: unknown;
  form?: FormData;
  retried?: boolean;
}

/**
 * The only HTTP entry point (knowledge/frontend.md). Cookies carry the session - no token is ever read or stored here.
 * Unsafe methods send the CSRF header; a 401 triggers one silent refresh and one retry.
 */
export async function api<T>(method: Method, path: string, opts: Options = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json', 'Accept-Language': i18n.language };
  if (method !== 'GET') headers['X-CSRF-Token'] = csrfToken ?? (await renewCsrf());
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }

  let res: Response;
  try {
    res = await fetch(path, { method, headers, body, credentials: 'include' });
  } catch {
    throw new ApiError(0, 'NETWORK', i18n.t('errors.network'));
  }

  if (!opts.retried && res.status === 401 && !path.startsWith('/api/auth/')) {
    if (await refreshSession()) return api<T>(method, path, { ...opts, retried: true });
    onUnauthenticated?.();
  }
  const data = res.status === 204 ? null : ((await res.json().catch(() => null)) as unknown);
  if (!opts.retried && res.status === 403 && method !== 'GET' && (data as { error?: { code?: string } } | null)?.error?.code === 'CSRF_INVALID') {
    await renewCsrf();
    return api<T>(method, path, { ...opts, retried: true });
  }
  if (!res.ok) {
    const e = (data as { error?: { code?: string; message?: string; requestId?: string; fields?: { path: string; issue: string }[] } } | null)?.error;
    throw new ApiError(res.status, e?.code ?? 'INTERNAL_ERROR', e?.message ?? i18n.t('errors.generic'), e?.requestId, e?.fields);
  }
  return data as T;
}
