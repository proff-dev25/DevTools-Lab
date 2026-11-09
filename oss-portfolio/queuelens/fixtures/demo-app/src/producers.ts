import { Queue } from 'bullmq';
import { connection } from './connection.js';

const emailQueue = new Queue('email-queue', { connection });
const smsQueue = new Queue('sms-queue', { connection });
const typoQueue = new Queue('notificaton-queue', { connection });
const reportQueue = new Queue('report-queue', { connection });

export async function enqueueEmail(to: string) {
  await emailQueue.add('send-email', { to }, {
    attempts: 3,
    backoff: { type: 'exponential', delay: 1000 },
    removeOnComplete: { count: 1000 },
    removeOnFail: { count: 5000 },
  });
}

/** Planted bug: nobody consumes sms-queue → QL002. */
export async function enqueueSms(to: string) {
  await smsQueue.add('send-sms', { to });
}

/** Planted bug: typo of notification-queue → QL009. */
export async function notifyUser(userId: string) {
  await typoQueue.add('notify', { userId });
}

/** Planted bugs: overlapping repeat patterns → QL008; no jobId → QL007 (×2). */
export async function scheduleReports() {
  await reportQueue.add('daily-report', {}, { repeat: { pattern: '*/5 * * * *' } });
  await reportQueue.add('daily-report', {}, { repeat: { pattern: '5,35 * * * *' } });
}

/** Planted bugs: attempts 10 without backoff → QL005; no removeOnFail → QL006. */
export async function runReport() {
  await reportQueue.add('run-report', {}, { attempts: 10 });
}
