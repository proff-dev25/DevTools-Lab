/**
 * Demo fixture — BullMQ-style declarations:
 *  - healthy weekly pattern (kind bullmq-pattern),
 *  - interval-literal junk where cron is expected (C005, info),
 *  - healthy `repeat: { every }` interval (kind bullmq-every).
 */

// Local shims so the fixture typechecks without the real bullmq dependency.
interface WorkerOptions {
  connection?: unknown;
  concurrency?: number;
  pattern?: string;
  repeat?: { every?: number; cron?: string };
  limits?: unknown;
}

class Worker {
  constructor(_name: string, _opts: WorkerOptions = {}) {
    void _opts;
  }
}

const connection = { host: "redis.internal" };

// healthy: weekly roll-up, Saturday 06:00
new Worker("weekly-rollups", { connection, pattern: "0 6 * * 6" });

// junk: a human interval string where a cron expression is expected
new Worker("email-blasts", { connection, pattern: "every 10 minutes" });

// healthy: bullmq interval repeat — every 5 minutes
new Worker("cache-warmers", { connection, repeat: { every: 300000 } });

export {};
