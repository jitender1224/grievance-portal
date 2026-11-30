import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import { pinoHttp } from 'pino-http';
import type { AppConfig } from './config/env.js';
import { RATE_LIMITS } from './config/rate-limits.js';
import type { Clock } from './lib/clock.js';
import type { Logger } from './lib/logger.js';
import { maskMobilesInText } from './lib/mask.js';
import { createCsrf } from './middleware/csrf.js';
import { errorHandler, notFound } from './middleware/error-handler.js';
import { limiter } from './middleware/rate-limit.js';
import { requestId } from './middleware/request-id.js';
import { rejectOperatorKeys } from './middleware/sanitize.js';
import { corsAllowList, originCheck, securityHeaders } from './middleware/security.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { adminRouter } from './modules/admin/admin.routes.js';
import { catalogRouter } from './modules/catalog/catalog.routes.js';
import { complaintRouter } from './modules/complaints/complaint.routes.js';
import type { OtpSender } from './modules/auth/otp-sender.js';
import type { StorageAdapter } from './modules/attachments/storage.js';
import { devRouter } from './routes/dev.js';
import { docsRouter } from './routes/docs.js';
import { healthRouter } from './routes/health.js';

export interface AppDeps {
  config: AppConfig;
  logger: Logger;
  clock: Clock;
  otpSender: OtpSender;
  storage: StorageAdapter;
}

/**
 * Builds the Express app without listening or connecting (scaffold-backend step 4).
 * Middleware order is fixed (scaffold-backend step 5):
 *   request id -> logger -> helmet/CSP -> CORS -> parsers -> operator rejection -> global rate limit
 *   -> origin check + CSRF -> routes -> 404 -> error handler
 */
export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', deps.config.trustProxyHops);
  app.set('query parser', 'extended');

  app.use(requestId);
  app.use(
    pinoHttp({
      logger: deps.logger,
      genReqId: (req) => (req as unknown as { id: string }).id,
      serializers: {
        req: (req: { id: string; method: string; url: string }) => ({
          id: req.id,
          method: req.method,
          url: maskMobilesInText(req.url),
        }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      },
    }),
  );
  app.use(securityHeaders());
  app.use(corsAllowList(deps.config));
  app.use(express.json({ limit: '100kb', strict: true, type: 'application/json' }));
  app.use(cookieParser());
  app.use(rejectOperatorKeys);
  app.use(limiter(deps, RATE_LIMITS.global));

  const csrf = createCsrf(deps);
  app.use(originCheck(deps.config));
  app.use(csrf.protect);

  app.use('/api/health', healthRouter());
  app.use('/api/auth', authRouter(deps, csrf.issue));
  app.use('/api/categories', catalogRouter(deps));
  app.use('/api/complaints', complaintRouter(deps));
  app.use('/api/admin', adminRouter(deps));
  if (deps.config.nodeEnv === 'development' && deps.config.devOtpEndpoint) {
    app.use('/api/dev', devRouter(deps));
  }
  // API docs exist only while developing (plan 05 K1): no route, no swagger-ui-dist, in test or production.
  if (deps.config.nodeEnv === 'development') {
    app.use('/api/docs', docsRouter());
  }

  app.use(notFound);
  app.use(errorHandler(deps));
  return app;
}
