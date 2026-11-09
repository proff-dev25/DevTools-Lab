/**
 * Demo fixture — healthy: a timezone-pinned incremental sync on a sane cadence.
 */

// Local shim so the fixture typechecks without the real node-cron dependency.
const cron = {
  schedule: (_expr: string, _fn: () => void, _opts?: { timeZone?: string }): void => undefined,
};

function syncLeads(): void {
  // incremental lead sync — every 15 minutes, pinned to Asia/Dhaka
}

cron.schedule("*/15 * * * *", syncLeads, { timeZone: "Asia/Dhaka" });

export {};
