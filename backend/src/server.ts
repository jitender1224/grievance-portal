import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { createApp } from './app.js';
import { loadConfig } from './config/env.js';
import { systemClock } from './lib/clock.js';
import { connectDb, disconnectDb, ensureIndexes } from './lib/db.js';
import { createLogger } from './lib/logger.js';
import { MemoryOtpSender, UnconfiguredOtpSender } from './modules/auth/otp-sender.js';
import { startAutoCloseJob } from './modules/complaints/auto-close.job.js';
import { LocalDiskStorage } from './modules/attachments/storage.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const logger = createLogger({ level: config.logLevel });

  await connectDb(config.mongoUri);
  await ensureIndexes();

  // SMS gateway is deferred (DESIGN.md section 7): development keeps OTPs in memory, production fails closed.
  const otpSender = config.nodeEnv === 'development' ? new MemoryOtpSender() : new UnconfiguredOtpSender();
  const storage = new LocalDiskStorage(config.uploadDir);
  await storage.ensureRoot();
  const deps = { config, logger, clock: systemClock, otpSender, storage };
  const app = createApp(deps);
  const stopAutoClose = startAutoCloseJob(deps);

  const tls = config.httpsKeyPath && config.httpsCertPath;
  const server = tls
    ? https.createServer({ key: readFileSync(config.httpsKeyPath!), cert: readFileSync(config.httpsCertPath!) }, app)
    : http.createServer(app);
  if (!tls) logger.warn('serving plain HTTP: Secure cookies need a TLS-terminating proxy in front (set TRUST_PROXY_HOPS)');

  server.listen(config.port, () => logger.info({ port: config.port, tls: Boolean(tls) }, 'api listening'));

  const shutdown = (signal: string) => {
    logger.info({ signal }, 'shutting down');
    stopAutoClose();
    server.close(() => void disconnectDb().then(() => process.exit(0)));
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err: unknown) => {
  console.error(`startup failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
