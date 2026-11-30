import { randomUUID } from 'node:crypto';
import type { AppDeps } from '../../app.js';
import { acquireLease } from '../../lib/job-lock.js';
import { createComplaintService } from './complaint.service.js';

const INTERVAL_MS = 15 * 60_000;
const LEASE_MS = 10 * 60_000;

/**
 * Starts the auto-close timer (DESIGN.md section 2, G7). Started only from server.ts, never from createApp.
 * A MongoDB lease makes sure one instance runs it at a time. Returns a stop function for shutdown.
 */
export function startAutoCloseJob(deps: AppDeps, opts: { intervalMs?: number } = {}): () => void {
  const service = createComplaintService(deps);
  const owner = randomUUID();
  let running = false;

  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const now = deps.clock.now();
      if (!(await acquireLease('auto-close', owner, now, LEASE_MS))) return;
      const closed = await service.closeDue(now);
      if (closed > 0) deps.logger.info({ event: 'auto_close_run', closed }, 'auto-close run finished');
    } catch (err) {
      deps.logger.error({ err, event: 'auto_close_failed' }, 'auto-close run failed');
    } finally {
      running = false;
    }
  };

  const timer = setInterval(() => void tick(), opts.intervalMs ?? INTERVAL_MS);
  timer.unref();
  void tick();
  return () => clearInterval(timer);
}
