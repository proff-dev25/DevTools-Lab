/**
 * Demo fixture — C003 (medium): a heavy sync job fired EVERY minute, and
 * C001 (high): an invalid minute field ("60") on the validator.
 */

// Local shim so the fixture typechecks without the real node-cron dependency.
const cron = { schedule: (_expr: string, _fn: () => void): void => undefined };

function syncAllTheThings(): void {
  // pulls every upstream table, rebuilds reports, cleans temp files…
}

function runSyncValidator(): void {
  // sanity-checks sync state
}

cron.schedule("* * * * *", syncAllTheThings);
cron.schedule("60 * * * *", runSyncValidator);

export {};
