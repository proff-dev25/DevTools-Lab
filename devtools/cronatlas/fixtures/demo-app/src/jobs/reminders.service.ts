/**
 * Demo fixture — healthy tz-pinned reminder + first copy of the DUPLICATED
 * morning schedule (C002 — the second copy lives in weekly-reports.repo.ts).
 */

// Local shim so the fixture typechecks without the real node-cron dependency.
const cron = {
  schedule: (_expr: string, _fn: () => void, _opts?: { timeZone?: string }): void => undefined,
};

function sendStandupReminder(): void {
  // weekday stand-up ping, pinned to Asia/Dhaka
}

function sendMorningBriefing(): void {
  // weekday morning briefing
}

cron.schedule("30 7 * * 1-5", sendStandupReminder, { timeZone: "Asia/Dhaka" });
cron.schedule("0 9 * * 1-5", sendMorningBriefing);

export {};
