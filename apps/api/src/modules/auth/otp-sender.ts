import { Errors } from '../../lib/errors.js';

export type OtpPurpose = 'VERIFY_MOBILE' | 'RESET_PASSWORD';

/** Delivery channel for OTPs. The real SMS gateway is deferred (DESIGN.md section 7). */
export interface OtpSender {
  send(mobileE164: string, code: string, purpose: OtpPurpose): Promise<void>;
}

/** In-memory sender for tests and local development. Never logs the code (A5). */
export class MemoryOtpSender implements OtpSender {
  private readonly sent = new Map<string, { code: string; purpose: OtpPurpose }[]>();

  async send(mobile: string, code: string, purpose: OtpPurpose): Promise<void> {
    const list = this.sent.get(mobile) ?? [];
    list.push({ code, purpose });
    this.sent.set(mobile, list);
  }

  latest(mobile: string, purpose?: OtpPurpose): { code: string; purpose: OtpPurpose } | undefined {
    const list = (this.sent.get(mobile) ?? []).filter((m) => !purpose || m.purpose === purpose);
    return list.at(-1);
  }

  count(mobile: string, purpose?: OtpPurpose): number {
    return (this.sent.get(mobile) ?? []).filter((m) => !purpose || m.purpose === purpose).length;
  }
}

/** Production placeholder until an SMS gateway is chosen: fails closed with 503. */
export class UnconfiguredOtpSender implements OtpSender {
  async send(): Promise<void> {
    throw Errors.otpDeliveryUnavailable();
  }
}
