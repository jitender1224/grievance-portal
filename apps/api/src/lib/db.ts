import mongoose from 'mongoose';

/**
 * Connects with injection-safe query settings (S2) and refuses to run without a replica set
 * (transactions, DESIGN.md section 3).
 */
export async function connectDb(uri: string): Promise<typeof mongoose> {
  mongoose.set('strictQuery', true);
  mongoose.set('sanitizeFilter', true);
  const conn = await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000 });
  const hello = (await conn.connection.db!.admin().command({ hello: 1 })) as { setName?: string };
  if (!hello.setName) {
    await mongoose.disconnect();
    throw new Error('MongoDB must run as a replica set (transactions are required). See docker-compose.yml.');
  }
  return conn;
}

export async function disconnectDb(): Promise<void> {
  await mongoose.disconnect();
}

/** Builds unique and TTL indexes for every registered model, plus the rate-limit TTL index. */
export async function ensureIndexes(): Promise<void> {
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  await mongoose.connection.collection('rate_limits').createIndex({ resetAt: 1 }, { expireAfterSeconds: 0 });
}

/** Host part of a Mongo URI, for printing before risky scripts (standing rule 3). Never prints credentials. */
export function mongoHosts(uri: string): string[] {
  const withoutScheme = uri.replace(/^mongodb(\+srv)?:\/\//, '');
  const afterCreds = withoutScheme.includes('@') ? withoutScheme.slice(withoutScheme.lastIndexOf('@') + 1) : withoutScheme;
  const hostPart = afterCreds.split(/[/?]/)[0] ?? '';
  return hostPart.split(',').map((h) => h.replace(/:\d+$/, '').replace(/^\[|\]$/g, '').toLowerCase());
}

export function isLocalMongo(uri: string): boolean {
  if (uri.startsWith('mongodb+srv://')) return false;
  const local = new Set(['localhost', '127.0.0.1', '::1']);
  const hosts = mongoHosts(uri);
  return hosts.length > 0 && hosts.every((h) => local.has(h));
}
