import { createHmac } from 'node:crypto';
import type { Request, RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit, type IncrementResponse, type Options, type Store } from 'express-rate-limit';
import mongoose from 'mongoose';
import { mobileSchema } from '@grievance/shared';
import type { AppDeps } from '../app.js';
import { Errors } from '../lib/errors.js';

const COLLECTION = 'rate_limits';

/**
 * Shared counter store in MongoDB (P8): atomic `$inc`-style upsert with a fixed window,
 * expired windows cleaned by a TTL index. Works across API instances; no extra infrastructure.
 */
export class MongoRateLimitStore implements Store {
  readonly localKeys = false;
  private windowMs = 60_000;

  constructor(
    readonly prefix: string,
    private readonly now: () => Date,
  ) {}

  init(options: Options): void {
    this.windowMs = options.windowMs;
  }

  private get collection() {
    return mongoose.connection.collection<{ _id: string; hits: number; resetAt: Date }>(COLLECTION);
  }

  async increment(key: string): Promise<IncrementResponse> {
    const now = this.now();
    const newReset = new Date(now.getTime() + this.windowMs);
    const expired = { $lte: [{ $ifNull: ['$resetAt', new Date(0)] }, now] };
    const doc = await this.collection.findOneAndUpdate(
      { _id: this.prefix + key },
      [
        {
          $set: {
            hits: { $cond: [expired, 1, { $add: [{ $ifNull: ['$hits', 0] }, 1] }] },
            resetAt: { $cond: [expired, newReset, '$resetAt'] },
          },
        },
      ],
      { upsert: true, returnDocument: 'after' },
    );
    return { totalHits: doc?.hits ?? 1, resetTime: doc?.resetAt ?? newReset };
  }

  async decrement(key: string): Promise<void> {
    await this.collection.updateOne({ _id: this.prefix + key }, { $inc: { hits: -1 } });
  }

  async resetKey(key: string): Promise<void> {
    await this.collection.deleteOne({ _id: this.prefix + key });
  }
}

export type KeyKind = 'ip' | 'mobile' | 'user';

export interface LimitSpec {
  name: string;
  windowMs: number;
  limit: number;
  key: KeyKind;
}

/** Keyed HMAC so the rate_limits collection never holds a raw mobile number (P4). */
export function hashKey(secret: string, value: string): string {
  return createHmac('sha256', secret).update(value).digest('base64url').slice(0, 32);
}

function keyFor(req: Request, kind: KeyKind, secret: string): string | undefined {
  switch (kind) {
    case 'ip':
      return ipKeyGenerator(req.ip ?? 'unknown', 64);
    case 'mobile': {
      // Normalise first so "9876543210", "09876543210" and "+919876543210" share one counter.
      const parsed = mobileSchema.safeParse((req.body as { mobile?: unknown } | undefined)?.mobile);
      return parsed.success ? hashKey(secret, parsed.data) : undefined;
    }
    case 'user':
      return req.auth?.userId;
  }
}

export function limiter(deps: AppDeps, spec: LimitSpec): RequestHandler {
  return rateLimit({
    windowMs: spec.windowMs,
    limit: spec.limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    store: new MongoRateLimitStore(`${spec.name}:`, () => deps.clock.now()),
    skip: (req) => keyFor(req, spec.key, deps.config.hashKeySecret) === undefined,
    keyGenerator: (req) => keyFor(req, spec.key, deps.config.hashKeySecret) ?? 'none',
    handler: (req, res, next) => {
      const resetTime = (req as Request & { rateLimit?: { resetTime?: Date } }).rateLimit?.resetTime;
      const seconds = resetTime ? Math.max(1, Math.ceil((resetTime.getTime() - deps.clock.now().getTime()) / 1000)) : 60;
      res.setHeader('Retry-After', String(seconds));
      deps.logger.warn(
        { event: 'rate_limited', limiter: spec.name, key: keyFor(req, spec.key, deps.config.hashKeySecret), requestId: req.id },
        'rate limit exceeded',
      );
      next(Errors.rateLimited());
    },
  });
}
