/**
 * CronAtlas — shared types for the scanning engine.
 * Everything the scanners, rules, reporter, CLI and server exchange lives here.
 */

export type Severity = "critical" | "high" | "medium" | "low" | "info";

export const SEVERITY_ORDER: readonly Severity[] = ["critical", "high", "medium", "low", "info"] as const;

/** Lower rank = worse severity. Deterministic ordering helper. */
export function severityRank(sev: Severity): number {
  return SEVERITY_ORDER.indexOf(sev);
}

export function isSeverity(v: string): v is Severity {
  return (SEVERITY_ORDER as readonly string[]).includes(v);
}

/**
 * Where a schedule was found. Code kinds mirror the most common scheduling
 * libraries; workflow/crontab cover infrastructure-declared schedules.
 */
export type ScheduleKind =
  | "node-cron"
  | "cron-job"
  | "nest-decorator"
  | "node-schedule"
  | "bullmq-pattern"
  | "bullmq-every"
  | "workflow"
  | "crontab";

export const SCHEDULE_KINDS: readonly ScheduleKind[] = [
  "node-cron",
  "cron-job",
  "nest-decorator",
  "node-schedule",
  "bullmq-pattern",
  "bullmq-every",
  "workflow",
  "crontab",
] as const;

export interface ScheduleEntry {
  /**
   * The raw schedule expression: a 5-field cron string, an @alias
   * (@hourly, @daily, …), or — for BullMQ-style `repeat: { every: N }` —
   * an interval rendered as "every <N>ms".
   */
  expr: string;
  kind: ScheduleKind;
  /** Path relative to the scanned root (posix separators). */
  file: string;
  line: number;
  /** Explicit timezone option detected near the declaration, if any. */
  tz?: string;
  /** Best-effort job-name hint (variable, quoted name or call target). */
  hint?: string;
  /** Set for `repeat: { every: N }` interval schedules (milliseconds). */
  intervalMs?: number;
  /** Whether the expression parsed as a valid schedule. */
  valid: boolean;
  /** First failure description for invalid expressions (empty when valid). */
  error?: string;
  /** Next 3 UTC run times (ISO) computed at scan time; [] when invalid. */
  nextRunsIso: string[];
}

export interface Finding {
  /** Stable id, e.g. "C001:60 * * * *:src/jobs/heavy-sync.service.ts:9" */
  id: string;
  code: string;
  severity: Severity;
  title: string;
  message: string;
  fix: string;
  file?: string;
  line?: number;
}

export interface CronAtlasReport {
  meta: {
    tool: "cronatlas";
    version: string;
    generatedAt: string;
    dir: string;
    filesScanned: number;
  };
  /** Every schedule found — the census. Sorted by file → line → expr. */
  schedules: ScheduleEntry[];
  findings: Finding[];
  stats: {
    total: number;
    bySeverity: { critical: number; high: number; medium: number; low: number; info: number };
    byCode: Record<string, number>;
  };
}
