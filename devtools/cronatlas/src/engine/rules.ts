import { hourFieldHitsTwoOclock, isCronAlias, isIntervalExpr, expandAlias, parseCron } from "./cron";
import { severityRank } from "./types";
import type { Finding, ScheduleEntry, Severity } from "./types";

/**
 * Heavy-work patterns — C003 fires when a hot-loop schedule's job hint or file
 * path matches this regex (sync jobs, report builders, digests, cleanup, mail,
 * backups, search indexing, migrations …).
 */
export const HEAVY_JOB_RE = /sync|report|digest|clean|email|backup|index|migrat/i;

/**
 * Cron-character-set strings (digits, *, -, /, ,, whitespace) are validated
 * field-by-field → C001 when broken. Anything with other characters passed
 * where cron is expected (e.g. 'every 10 minutes') is interval-literal junk →
 * C005.
 */
const CRON_CHARSET_RE = /^[0-9*\-,/\s]+$/;

export function isJunkString(expr: string): boolean {
  const raw = expr.trim();
  if (isCronAlias(raw) || isIntervalExpr(raw)) return false;
  return !CRON_CHARSET_RE.test(raw);
}

function isEveryMinuteCron(entry: ScheduleEntry): boolean {
  if (isIntervalExpr(entry.expr)) return (entry.intervalMs ?? Infinity) <= 60_000;
  const canonical = isCronAlias(entry.expr) ? expandAlias(entry.expr) : entry.expr;
  const result = parseCron(canonical);
  if (!result.ok) return false;
  const p = result.parsed;
  return p.minutes.size === 60 && p.hours.size === 24 && p.domWildcard && p.dowWildcard && p.months.size === 12;
}

function locationList(entries: ScheduleEntry[]): string {
  return entries
    .map((e) => `${e.file}:${e.line}`)
    .sort()
    .join(", ");
}

/**
 * All finding rules — pure functions over the validated schedule census.
 * Same input ⇒ same findings, same ids, same order (severity → code → file → line → id).
 */
export function applyRules(schedules: ScheduleEntry[]): Finding[] {
  const findings: Finding[] = [];

  // ── C001 (high) — invalid/unparseable cron expressions ───────────────────
  for (const s of schedules) {
    if (s.valid) continue;
    if (isJunkString(s.expr)) continue; // → C005 instead
    findings.push({
      id: `C001:${s.expr}:${s.file}:${s.line}`,
      code: "C001",
      severity: "high",
      title: "Invalid cron expression",
      message: `expression "${s.expr}" failed validation: ${s.error ?? "unparseable"}`,
      fix: "Correct the expression — CronAtlas prints the first bad field.",
      file: s.file,
      line: s.line,
    });
  }

  // ── C002 (medium) — duplicate schedules: identical expression, 2+ locations ─
  const byExpr = new Map<string, ScheduleEntry[]>();
  for (const s of schedules) {
    const arr = byExpr.get(s.expr) ?? [];
    arr.push(s);
    byExpr.set(s.expr, arr);
  }
  for (const [expr, entries] of [...byExpr.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    if (entries.length < 2) continue;
    findings.push({
      id: `C002:${expr}`,
      code: "C002",
      severity: "medium",
      title: "Duplicate schedule",
      message: `"${expr}" is declared in ${entries.length} locations (${locationList(entries)}) — when the cadence changes, some copies will inevitably be missed`,
      fix: "Declare one schedule in a shared module and import it everywhere.",
    });
  }

  // ── C003 (medium) — hot loops: every-minute heavy jobs ───────────────────
  for (const s of schedules) {
    if (!s.valid || !isEveryMinuteCron(s)) continue;
    const heavyHint = s.hint !== undefined && HEAVY_JOB_RE.test(s.hint);
    const heavyFile = HEAVY_JOB_RE.test(s.file);
    if (!heavyHint && !heavyFile) continue;
    const where = heavyHint ? `job hint "${s.hint}"` : `file "${s.file}"`;
    findings.push({
      id: `C003:${s.file}:${s.line}`,
      code: "C003",
      severity: "medium",
      title: "Hot-loop heavy job",
      message: `"${s.expr}" fires every minute and the ${where} matches a heavy-work pattern (${HEAVY_JOB_RE.source})`,
      fix: "Batch it — every-minute heavy jobs thrash the CPU; use a queue or a wider interval.",
      file: s.file,
      line: s.line,
    });
  }

  // ── C004 (low) — DST risk: hour-2 window without an explicit timezone ────
  for (const s of schedules) {
    if (!s.valid || s.tz) continue;
    if (isIntervalExpr(s.expr)) continue;
    const canonical = isCronAlias(s.expr) ? expandAlias(s.expr) : s.expr;
    const result = parseCron(canonical);
    if (!result.ok) continue;
    if (!hourFieldHitsTwoOclock(result.parsed.hourFieldRaw)) continue;
    findings.push({
      id: `C004:${s.file}:${s.line}`,
      code: "C004",
      severity: "low",
      title: "DST risk — hour-2 schedule without a timezone",
      message: `"${s.expr}" covers 02:00–02:59 and has no explicit timezone option — 02:xx does not exist on DST-shift days in local time`,
      fix: "Pin a timezone — 02:xx doesn't exist on DST-shift days in local time.",
      file: s.file,
      line: s.line,
    });
  }

  // ── C005 (info) — interval-literal junk passed where cron is expected ────
  for (const s of schedules) {
    if (s.valid || !isJunkString(s.expr)) continue;
    findings.push({
      id: `C005:${s.file}:${s.line}`,
      code: "C005",
      severity: "info",
      title: "Interval-literal junk string",
      message: `"${s.expr}" is not valid cron syntax and not a recognized @alias — most schedulers will throw or silently never run it`,
      fix: "Use a real cron expression (*/10 * * * *), an @alias (@hourly), or a native interval option (repeat: { every: 60000 }).",
      file: s.file,
      line: s.line,
    });
  }

  // ── C006 (info) — census zero ─────────────────────────────────────────────
  if (schedules.length === 0) {
    findings.push({
      id: "C006:repo",
      code: "C006",
      severity: "info",
      title: "No schedules found",
      message: "this repository declares no scheduled jobs at all — nothing to audit",
      fix: "No schedules found — if this repo should have jobs, check the scanner patterns.",
    });
  }

  const sevOf = (f: Finding): number => severityRank(f.severity as Severity);
  return findings.sort(
    (a, b) =>
      sevOf(a) - sevOf(b) ||
      (a.code < b.code ? -1 : a.code > b.code ? 1 : 0) ||
      (a.file ?? "").localeCompare(b.file ?? "") ||
      (a.line ?? 0) - (b.line ?? 0) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}
