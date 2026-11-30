import type { LocalDiskStorage } from '../src/modules/attachments/storage.js';
import { attachmentRepository } from '../src/modules/attachments/attachment.repository.js';

/**
 * Removes stored files that have no attachment record (left behind when the DB transaction failed after the file was
 * written, DESIGN.md section 5 step 6). Only files older than `olderThanMs` are touched, so an upload still in flight is
 * never removed. `dryRun` lists what would go.
 */
export async function sweepOrphans(
  storage: LocalDiskStorage,
  opts: { dryRun: boolean; olderThanMs: number; now: Date },
): Promise<{ scanned: number; orphans: string[]; removed: number }> {
  const files = await storage.listKeys();
  const known = new Set((await attachmentRepository.findKeys(files.map((f) => f.key))).map((a) => a.storageKey));
  const cutoff = opts.now.getTime() - opts.olderThanMs;
  const orphans = files.filter((f) => !known.has(f.key) && f.mtime.getTime() < cutoff).map((f) => f.key);
  let removed = 0;
  if (!opts.dryRun) {
    for (const key of orphans) {
      await storage.removeOrphan(key);
      removed += 1;
    }
  }
  return { scanned: files.length, orphans, removed };
}
