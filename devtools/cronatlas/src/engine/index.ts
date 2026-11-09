import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { isIntervalExpr, nextRuns, parseCron } from "./cron";
import { walk } from "./walk";
import { isCodeFile, scanCodeFile } from "./scanners/code";
import { isWorkflowFile, scanWorkflowFile } from "./scanners/workflows";
import { isCrontabFile, scanCrontabFile } from "./scanners/crontab";
import { applyRules } from "./rules";
import { getVersion } from "./reporter";
import type { CronAtlasReport, ScheduleEntry } from "./types";
import type { WalkFile } from "./walk";

/**
 * scan(dir) → CronAtlasReport
 * Orchestrates: walk → scanners (code, workflows, crontabs) → validation →
 * rules → stats.
 * Deterministic: same input directory ⇒ same schedules, findings, ids and
 * order. (meta.generatedAt and nextRunsIso are wall-clock by design.)
 */
export function scan(dirInput: string): CronAtlasReport {
  const dir = resolve(dirInput);
  if (!existsSync(dir)) throw new Error(`scan target does not exist: ${dir}`);
  const st = statSync(dir);
  if (!st.isDirectory()) throw new Error(`scan target is not a directory: ${dir}`);

  const files = walk(dir);

  const extracted: Array<{ entry: Omit<ScheduleEntry, "file">; rel: string }> = [];
  for (const f of files) {
    if (isCodeFile(f.rel)) collect(extracted, f, scanCodeFile(f));
    if (isWorkflowFile(f.rel)) collect(extracted, f, scanWorkflowFile(f));
    if (isCrontabFile(f.rel)) collect(extracted, f, scanCrontabFile(f));
  }

  const schedules: ScheduleEntry[] = extracted
    .map(({ entry, rel }) => ({ ...entry, file: rel }))
    .sort(
      (a, b) =>
        (a.file < b.file ? -1 : a.file > b.file ? 1 : 0) ||
        a.line - b.line ||
        (a.expr < b.expr ? -1 : a.expr > b.expr ? 1 : 0) ||
        (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0),
    );

  const findings = applyRules(schedules);

  const bySeverity = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  const byCode: Record<string, number> = {};
  for (const f of findings) {
    bySeverity[f.severity] += 1;
    byCode[f.code] = (byCode[f.code] ?? 0) + 1;
  }

  return {
    meta: {
      tool: "cronatlas",
      version: getVersion(),
      generatedAt: new Date().toISOString(),
      dir,
      filesScanned: files.length,
    },
    schedules,
    findings,
    stats: { total: findings.length, bySeverity, byCode },
  };
}

function collect(
  into: Array<{ entry: Omit<ScheduleEntry, "file">; rel: string }>,
  f: WalkFile,
  found: ReturnType<typeof scanCodeFile>,
): void {
  for (const e of found) {
    into.push({ entry: enrich(e), rel: f.rel });
  }
}

/** Validate one extracted declaration and enrich it into a census entry. */
function enrich(e: {
  expr: string;
  kind: ScheduleEntry["kind"];
  line: number;
  tz?: string;
  hint?: string;
  intervalMs?: number;
}): Omit<ScheduleEntry, "file"> {
  if (isIntervalExpr(e.expr)) {
    return {
      expr: e.expr,
      kind: e.kind,
      line: e.line,
      tz: e.tz,
      hint: e.hint,
      intervalMs: e.intervalMs,
      valid: true,
      nextRunsIso: nextRuns(e.expr, 3).map((d) => d.toISOString()),
    };
  }
  const result = parseCron(e.expr);
  return {
    expr: e.expr,
    kind: e.kind,
    line: e.line,
    tz: e.tz,
    hint: e.hint,
    intervalMs: e.intervalMs,
    valid: result.ok,
    error: result.ok ? undefined : result.error,
    nextRunsIso: result.ok ? nextRuns(e.expr, 3).map((d) => d.toISOString()) : [],
  };
}
