import { CONSENT_VERSION } from '@grievance/shared';
import { describe, expect, it } from 'vitest';
import { createLogger } from '../src/lib/logger.js';
import { maskDeep, maskMobile, maskMobilesInText } from '../src/lib/mask.js';
import { LogCapture, STRONG_PASSWORD, TestClient, buildApp, useTestDb } from './helpers.js';

useTestDb();

const MOBILE = '9876543210';

function expectNoRawMobile(text: string) {
  expect(text).not.toContain(MOBILE);
  expect(text).not.toContain(`+91${MOBILE}`);
  expect(text).not.toContain(`%2B91${MOBILE}`);
}

describe('mobile masking in server logs (P4)', () => {
  it('masks plain data only: binary is summarised, class instances (raw req/res) are left to serializers - no deep walk (DoS)', () => {
    const big = Buffer.alloc(5 * 1024 * 1024);
    class RawRequest {
      socket = { secret: 'not walked' };
    }
    const raw = new RawRequest();
    const t = performance.now();
    const out = maskDeep({ file: { buffer: big }, bytes: new Uint8Array(3), req: raw, note: 'call 9876543210', nested: [{ m: '+919876543210' }] }) as Record<string, unknown>;
    expect(performance.now() - t).toBeLessThan(50);
    expect((out.file as { buffer: unknown }).buffer).toBe('[binary 5242880 bytes]');
    expect(out.bytes).toBe('[binary 3 bytes]');
    expect(out.req).toBe(raw); // untouched; pino-http's req serializer keeps only id, method and the masked url
    expect(out.note).toBe('call XXXXXX3210');
    expect(out.nested).toEqual([{ m: 'XXXXXX3210' }]);
  });

  it('masks mobiles in every common format', () => {
    expect(maskMobile(`+91${MOBILE}`)).toBe('XXXXXX3210');
    for (const raw of [MOBILE, `+91${MOBILE}`, `+91 ${MOBILE}`, `91-${MOBILE}`, `0${MOBILE}`, `%2B91${MOBILE}`]) {
      expect(maskMobilesInText(`user ${raw} logged in`)).toBe('user XXXXXX3210 logged in');
    }
    // Not a mobile: longer digit runs, and numbers not starting 6-9.
    expect(maskMobilesInText('order 123987654321099')).toBe('order 123987654321099');
    expect(maskMobilesInText('pin 5123456789')).toBe('pin 5123456789');
  });

  it('masks mobiles in messages, structured fields and errors written by the logger', () => {
    const logs = new LogCapture();
    const logger = createLogger({ level: 'info', destination: logs });
    logger.info({ mobile: `+91${MOBILE}`, nested: { alt: MOBILE }, list: [`0${MOBILE}`] }, `lookup for ${MOBILE}`);
    logger.error({ err: new Error(`duplicate key { mobile: "+91${MOBILE}" }`) }, 'insert failed');
    expectNoRawMobile(logs.text);
    expect(logs.text).toContain('XXXXXX3210');
    expect(logs.lines).toHaveLength(2);
  });

  it('never writes raw mobiles, passwords or OTPs during register, verify, login and reset flows', async () => {
    const { app, otp, logs } = buildApp();
    const c = new TestClient(app);
    await c.post('/api/auth/register', {
      name: 'Ravi Kumar',
      mobile: MOBILE,
      password: STRONG_PASSWORD,
      consent: { accepted: true, version: CONSENT_VERSION },
    });
    const code = otp.latest(`+91${MOBILE}`)!.code;
    await c.post('/api/auth/otp/verify', { mobile: MOBILE, code });
    await c.post('/api/auth/login', { mobile: MOBILE, password: 'wrong-password-123' });
    await c.post('/api/auth/login', { mobile: MOBILE, password: STRONG_PASSWORD });
    await new TestClient(app).post('/api/auth/password/forgot', { mobile: MOBILE });

    expect(logs.lines.length).toBeGreaterThan(5);
    expectNoRawMobile(logs.text);
    expect(logs.text).not.toContain(STRONG_PASSWORD);
    expect(logs.text).not.toContain('wrong-password-123');
    expect(logs.text).not.toMatch(new RegExp(`\\b${code}\\b`));
    expect(logs.text).not.toContain('__Host-access=');
    expect(logs.text).toContain('XXXXXX3210'); // the security events are still useful
  });

  it('masks mobiles that appear in request URLs (dev OTP route)', async () => {
    const { app, logs } = buildApp({ nodeEnv: 'development', devOtpEndpoint: true });
    const c = new TestClient(app);
    await c.post('/api/auth/register', {
      name: 'Ravi Kumar',
      mobile: MOBILE,
      password: STRONG_PASSWORD,
      consent: { accepted: true, version: CONSENT_VERSION },
    });
    const res = await c.get(`/api/dev/otp?mobile=%2B91${MOBILE}`);
    expect(res.status).toBe(200);
    expect(res.body.code).toMatch(/^\d{6}$/);
    expectNoRawMobile(logs.text);
    expect(logs.text).not.toMatch(new RegExp(`\\b${res.body.code as string}\\b`));
  });
});
