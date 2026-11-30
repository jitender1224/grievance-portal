import { z } from 'zod';

const secret = (name: string) =>
  z.string({ error: `${name} is required` }).min(32, { message: `${name} must be at least 32 characters` });

const boolFlag = z
  .enum(['true', 'false'])
  .default('false')
  .transform((v) => v === 'true');

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(0).max(65535).default(8443),
    MONGODB_URI: z.string().startsWith('mongodb', { message: 'MONGODB_URI must be a mongodb:// URI' }),
    JWT_ACCESS_SECRET: secret('JWT_ACCESS_SECRET'),
    CSRF_SECRET: secret('CSRF_SECRET'),
    OTP_SECRET: secret('OTP_SECRET'),
    HASH_KEY_SECRET: secret('HASH_KEY_SECRET'),
    CORS_ORIGINS: z
      .string()
      .min(1)
      .transform((v) => v.split(',').map((o) => o.trim()).filter(Boolean))
      .refine((list) => list.every((o) => o !== '*' && /^https?:\/\/[^/]+$/.test(o)), {
        message: 'CORS_ORIGINS must be a comma-separated list of exact origins (no *)',
      }),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
    DEV_OTP_ENDPOINT: boolFlag,
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    HTTPS_KEY_PATH: z.string().optional(),
    HTTPS_CERT_PATH: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    if (env.DEV_OTP_ENDPOINT && env.NODE_ENV !== 'development') {
      ctx.addIssue({ code: 'custom', path: ['DEV_OTP_ENDPOINT'], message: 'DEV_OTP_ENDPOINT is only allowed in development' });
    }
  });

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  mongoUri: string;
  jwtAccessSecret: string;
  csrfSecret: string;
  otpSecret: string;
  hashKeySecret: string;
  corsOrigins: string[];
  trustProxyHops: number;
  devOtpEndpoint: boolean;
  logLevel: string;
  httpsKeyPath?: string;
  httpsCertPath?: string;
}

/** Parses the environment once at startup; throws (and the process exits) on any problem. */
export function loadConfig(source: Record<string, string | undefined> = process.env): AppConfig {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration - ${problems}`);
  }
  const e = parsed.data;
  return {
    nodeEnv: e.NODE_ENV,
    port: e.PORT,
    mongoUri: e.MONGODB_URI,
    jwtAccessSecret: e.JWT_ACCESS_SECRET,
    csrfSecret: e.CSRF_SECRET,
    otpSecret: e.OTP_SECRET,
    hashKeySecret: e.HASH_KEY_SECRET,
    corsOrigins: e.CORS_ORIGINS,
    trustProxyHops: e.TRUST_PROXY_HOPS,
    devOtpEndpoint: e.DEV_OTP_ENDPOINT,
    logLevel: e.LOG_LEVEL,
    ...(e.HTTPS_KEY_PATH ? { httpsKeyPath: e.HTTPS_KEY_PATH } : {}),
    ...(e.HTTPS_CERT_PATH ? { httpsCertPath: e.HTTPS_CERT_PATH } : {}),
  };
}
