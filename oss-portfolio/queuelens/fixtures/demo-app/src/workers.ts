import { Worker } from 'bullmq';
import { connection } from './connection.js';

/** Planted bug: nothing publishes to invoice-queue → QL001 (handlers are healthy). */
const invoiceWorker = new Worker(
  'invoice-queue',
  async (job: unknown) => {
    await Promise.resolve(job);
  },
  { connection, concurrency: 5, removeOnFail: { count: 1000 } },
);
invoiceWorker.on('failed', async (job: unknown, err: unknown) => {
  await Promise.resolve({ job, err });
});
invoiceWorker.on('error', (err: unknown) => {
  void err;
});

/** Planted bugs: no 'failed' handler → QL003; no 'error' handler → QL004. */
const emailWorker = new Worker(
  'email-queue',
  async (job: unknown) => {
    await Promise.resolve(job);
  },
  { connection },
);
void emailWorker;

/** Healthy consumer — the typo'd producer should have targeted this queue. */
const notificationWorker = new Worker(
  'notification-queue',
  async (job: unknown) => {
    await Promise.resolve(job);
  },
  { connection, removeOnFail: { count: 1000 } },
);
notificationWorker.on('error', (err: unknown) => {
  void err;
});
notificationWorker.on('failed', async (job: unknown, err: unknown) => {
  await Promise.resolve({ job, err });
});

/** Healthy consumer for report-queue (so report-queue is not a black hole). */
const reportWorker = new Worker(
  'report-queue',
  async (job: unknown) => {
    await Promise.resolve(job);
  },
  { connection },
);
reportWorker.on('error', (err: unknown) => {
  void err;
});
reportWorker.on('failed', async (job: unknown, err: unknown) => {
  await Promise.resolve({ job, err });
});
