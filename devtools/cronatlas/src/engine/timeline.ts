/**
 * timeline.ts — burst timeline & collision radar (v0.2.0).
 *
 * Merges every VALID schedule in a report into one minute-by-minute UTC
 * window and answers the fleet-level questions the per-schedule census
 * cannot: when do jobs fire together? Which hour is the busiest? How many
 * hours stay quiet? Which exact minutes are collision points?
 *
 * Matching rules
 *  - cron expressions and @aliases: matched minute-by-minute with
 *    cronMatches() — the same hand-rolled UTC-only parser behind nextRuns(),
 *  - intervals ≥ 60000ms ("every Nms", BullMQ repeat.every): a minute m fires
 *    when Math.floor((mMs - fromMs) / intervalMs) differs from the previous
 *    minute's value (mMs = minute start ms, fromMs = window start ms). The
 *    phase is anchored at the window start — an estimate, not the job's
 *    registration phase,
 *  - sub-minute intervals (< 60000ms): cannot be placed on the minute grid;
 *    they contribute Math.round(3600000 / intervalMs) runs to EVERY hour
 *    bucket only — never to minute collisions. Reflected in meta.windowNote.
 */

import { cronMatches, intervalMsOf, isIntervalExpr } from "./cron";
import { getVersion } from "./reporter";
import type { Collision, CronAtlasReport, ScheduleEntry, TimelineJob, TimelineResult } from "./types";

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const COLLISION_CAP = 50;

function jobOf(s: ScheduleEntry): TimelineJob {
  return { expr: s.expr, kind: s.kind, file: s.file, line: s.line };
}

function sameJob(a: TimelineJob, b: TimelineJob): boolean {
  return a.expr === b.expr && a.kind === b.kind && a.file === b.file && a.line === b.line;
}

/**
 * buildTimeline(report, hours, now) → TimelineResult
 * Deterministic apart from `now`: the same report and window parameters yield
 * identical perHour buckets, collisions and totals (windowNote included).
 */
export function buildTimeline(report: CronAtlasReport, hours: number, now: Date): TimelineResult {
  if (!Number.isInteger(hours) || hours < 1) {
    throw new Error("hours must be an integer >= 1 (the server/CLI cap is 168)");
  }

  const fromMs = Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS; // current UTC minute
  const toMs = fromMs + hours * HOUR_MS; // exclusive end
  const minuteCount = hours * 60;

  // per-minute job lists (sparse) + per-hour tallies
  const perMinute: (TimelineJob[] | undefined)[] = new Array(minuteCount);
  const perHour = Array.from({ length: hours }, (_, h) => ({
    hourIso: new Date(fromMs + h * HOUR_MS).toISOString(),
    runs: 0,
  }));
  let hasSubMinute = false;

  const addJob = (minuteIdx: number, job: TimelineJob): void => {
    perHour[Math.floor(minuteIdx / 60)].runs += 1;
    const list = perMinute[minuteIdx];
    if (list === undefined) {
      perMinute[minuteIdx] = [job];
    } else if (!list.some((j) => sameJob(j, job))) {
      list.push(job); // dedupe by expr+kind+file+line
    }
  };

  const valid = report.schedules.filter((s) => s.valid);

  for (const s of valid) {
    const intervalMs = isIntervalExpr(s.expr) ? (s.intervalMs ?? intervalMsOf(s.expr) ?? 0) : 0;
    if (intervalMs > 0 && intervalMs < MINUTE_MS) {
      // sub-minute: hourly estimates only — no minute-level matching, no collisions
      hasSubMinute = true;
      const perHourRuns = Math.round(HOUR_MS / intervalMs);
      for (const h of perHour) h.runs += perHourRuns;
      continue;
    }
    if (intervalMs >= MINUTE_MS) {
      // fires in minute m when the interval slot changes vs. the previous minute
      const job = jobOf(s);
      let prevSlot = -1;
      for (let i = 0; i < minuteCount; i += 1) {
        const slot = Math.floor((i * MINUTE_MS) / intervalMs);
        if (slot !== prevSlot) addJob(i, job);
        prevSlot = slot;
      }
      continue;
    }
    // cron / alias: minute-by-minute matching
    const job = jobOf(s);
    for (let i = 0; i < minuteCount; i += 1) {
      if (cronMatches(s.expr, new Date(fromMs + i * MINUTE_MS))) addJob(i, job);
    }
  }

  // collision minutes — ≥ 2 distinct jobs firing in the same UTC minute
  const all: Collision[] = [];
  for (let i = 0; i < minuteCount; i += 1) {
    const jobs = perMinute[i];
    if (jobs === undefined || jobs.length < 2) continue;
    all.push({ minuteIso: new Date(fromMs + i * MINUTE_MS).toISOString(), count: jobs.length, jobs });
  }
  all.sort(
    (a, b) => b.count - a.count || (a.minuteIso < b.minuteIso ? -1 : a.minuteIso > b.minuteIso ? 1 : 0),
  );

  let busiestIdx = -1;
  for (let h = 0; h < perHour.length; h += 1) {
    if (busiestIdx === -1 || perHour[h].runs > perHour[busiestIdx].runs) busiestIdx = h;
  }
  const busiest = busiestIdx >= 0 && perHour[busiestIdx].runs > 0 ? perHour[busiestIdx] : null;

  return {
    meta: {
      tool: "cronatlas",
      version: getVersion(),
      generatedAt: now.toISOString(),
      hours,
      fromIso: new Date(fromMs).toISOString(),
      toIso: new Date(toMs).toISOString(),
      windowNote: hasSubMinute
        ? "sub-minute intervals contribute hourly estimates only; all other valid schedules matched minute-by-minute in UTC"
        : "all valid schedules matched minute-by-minute in UTC",
    },
    totals: {
      schedules: report.schedules.length,
      validSchedules: valid.length,
      estimatedRuns: perHour.reduce((sum, h) => sum + h.runs, 0),
      collisionMinutes: all.length,
      busiestHourIso: busiest ? busiest.hourIso : null,
      busiestHourRuns: busiest ? busiest.runs : 0,
      quietHours: perHour.filter((h) => h.runs === 0).length,
    },
    perHour,
    collisions: all.slice(0, COLLISION_CAP),
  };
}
