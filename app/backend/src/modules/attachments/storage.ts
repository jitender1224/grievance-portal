import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readdir, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Readable } from 'node:stream';

const KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Attachment storage (DESIGN.md section 5). No delete in the interface: attachments are immutable. */
export interface StorageAdapter {
  /** Stores the bytes under a new server-generated UUID key and returns that key. */
  put(data: Buffer): Promise<string>;
  getStream(key: string): Readable;
}

/**
 * Local disk at `UPLOAD_DIR` (F3): path `ab/cd/<uuid>`, directories 0700, files 0600, never overwritten.
 * Keys are validated as UUIDs, so a key can never walk out of the root.
 */
export class LocalDiskStorage implements StorageAdapter {
  constructor(readonly root: string) {}

  private pathFor(key: string): string {
    if (!KEY.test(key)) throw new Error('invalid storage key');
    return join(this.root, key.slice(0, 2), key.slice(2, 4), key);
  }

  async ensureRoot(): Promise<void> {
    await mkdir(this.root, { recursive: true, mode: 0o700 });
  }

  async put(data: Buffer): Promise<string> {
    const key = randomUUID();
    const path = this.pathFor(key);
    await mkdir(join(this.root, key.slice(0, 2), key.slice(2, 4)), { recursive: true, mode: 0o700 });
    await writeFile(path, data, { mode: 0o600, flag: 'wx' });
    return key;
  }

  getStream(key: string): Readable {
    return createReadStream(this.pathFor(key));
  }

  /** Maintenance only (orphan sweep, H5) - deliberately not part of StorageAdapter. */
  async listKeys(): Promise<{ key: string; mtime: Date }[]> {
    const out: { key: string; mtime: Date }[] = [];
    for (const entry of await readdir(this.root, { recursive: true, withFileTypes: true })) {
      if (entry.isFile() && KEY.test(entry.name)) {
        out.push({ key: entry.name, mtime: (await stat(join(entry.parentPath, entry.name))).mtime });
      }
    }
    return out;
  }

  /** Maintenance only: removes an orphaned file (no attachment record). */
  async removeOrphan(key: string): Promise<void> {
    await unlink(this.pathFor(key));
  }
}
