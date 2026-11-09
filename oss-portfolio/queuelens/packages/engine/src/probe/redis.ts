import type { ProbeQueueStats, ProbeReport } from '../types.js';

export class ProbeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProbeError';
  }
}

/**
 * Live BullMQ stats via Redis. ioredis is imported lazily so static-only users
 * never need the dependency at runtime. Output contains no timestamps → deterministic.
 */
export async function runRedisProbe(redisUrl: string): Promise<ProbeReport> {
  let Redis: any;
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    Redis = ((await import('ioredis')) as any).default ?? (await import('ioredis') as any);
  } catch (err) {
    throw new ProbeError(
      `ioredis is required for the runtime probe (install it in the CLI package): ${(err as Error).message}`,
    );
  }

  const redis = new Redis(redisUrl, {
    connectTimeout: 1500,
    maxRetriesPerRequest: 1,
    retryStrategy: () => null,
    enableOfflineQueue: false,
  });

  const fail = (err: Error) => {
    try {
      redis.disconnect();
    } catch {
      /* ignore */
    }
    throw new ProbeError(`Cannot reach Redis at ${redisUrl} — start Redis or skip --redis (${err.message})`);
  };
  redis.on('error', fail);

  try {
    // Discover BullMQ queues via bull:<name>:meta
    const queueNames = new Set<string>();
    let cursor = '0';
    for (;;) {
      const [next, keys] = (await redis.scan(cursor, 'MATCH', 'bull:*:meta', 'COUNT', 500)) as [string, string[]];
      cursor = next;
      for (const key of keys) {
        const m = /^bull:(.+):meta$/.exec(key);
        if (m && m[1] && !m[1].includes(':')) queueNames.add(m[1]);
      }
      if (cursor === '0') break;
    }

    const queues: ProbeQueueStats[] = [];
    for (const q of [...queueNames].sort()) {
      const [waiting, active, failed, completed, delayed, repeat] = (await Promise.all([
        redis.llen(`bull:${q}:wait`),
        redis.llen(`bull:${q}:active`),
        redis.zcard(`bull:${q}:failed`),
        redis.zcard(`bull:${q}:completed`),
        redis.zcard(`bull:${q}:delayed`),
        redis.zcard(`bull:${q}:repeat`),
      ])) as number[];
      queues.push({ queue: q, waiting, active, failed, completed, delayed, repeat });
    }

    redis.disconnect();
    return { redisUrl, queues };
  } catch (err) {
    if (err instanceof ProbeError) throw err;
    fail(err as Error);
    throw err; // unreachable
  }
}
