/**
 * Demo fixture — C004 (low): nightly digest pinned to the 02:00 hour with NO
 * explicit timezone. On DST-shift days 02:xx does not exist in local time.
 */

// Local shim so the fixture typechecks without the real node-cron dependency.
const cron = { schedule: (_expr: string, _fn: () => void): void => undefined };

function startNightlyDigest(): void {
  // builds and mails the daily digest — hour field "2", no timezone option
}

cron.schedule("0 2 * * *", startNightlyDigest);

export {};
