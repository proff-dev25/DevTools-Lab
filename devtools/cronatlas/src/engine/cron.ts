/**
 * cron.ts — dependency-free 5-field cron engine implemented by hand.
 *
 * Responsibilities:
 *  - validate cron expressions (aliases + 5 fields: minute hour dom month dow)
 *    and report the FIRST bad field in a human-readable way,
 *  - humanize expressions ("every 5 minutes", "at 09:00, Mon–Fri", …),
 *  - compute upcoming run times in UTC (CronAtlas is deliberately UTC-only;
 *    DST shifts are exactly why C004 exists — see rules.ts).
 *
 * No library is used so that validation, ids and next-run math are fully
 * deterministic across environments.
 */

// ── aliases ─────────────────────────────────────────────────────────────────

export const CRON_ALIASES: Record<string, string> = {
  "@minutely": "* * * * *",
  "@hourly": "0 * * * *",
  "@daily": "0 0 * * *",
  "@midnight": "0 0 * * *",
  "@weekly": "0 0 * * 0",
  "@monthly": "0 0 1 * *",
  "@yearly": "0 0 1 1 *",
  "@annually": "0 0 1 1 *",
};

export function isCronAlias(expr: string): boolean {
  return Object.prototype.hasOwnProperty.call(CRON_ALIASES, expr.trim().toLowerCase());
}

export function expandAlias(expr: string): string {
  return CRON_ALIASES[expr.trim().toLowerCase()] ?? expr;
}

// ── interval schedules (BullMQ-style `repeat: { every: N }`) ────────────────

/** Canonical expression form for an every-N-milliseconds interval. */
export function intervalExpr(ms: number): string {
  return `every ${ms}ms`;
}

export function isIntervalExpr(expr: string): boolean {
  return /^every \d+ms$/.test(expr.trim());
}

export function intervalMsOf(expr: string): number | undefined {
  const m = /^every (\d+)ms$/.exec(expr.trim());
  return m ? Number(m[1]) : undefined;
}

// ── field parsing / validation ──────────────────────────────────────────────

interface FieldSpec {
  name: string;
  min: number;
  max: number;
}

const FIELDS: FieldSpec[] = [
  { name: "minute", min: 0, max: 59 },
  { name: "hour", min: 0, max: 23 },
  { name: "day-of-month", min: 1, max: 31 },
  { name: "month", min: 1, max: 12 },
  { name: "day-of-week", min: 0, max: 7 },
];

export interface ParsedCron {
  minutes: Set<number>;
  hours: Set<number>;
  doms: Set<number>;
  months: Set<number>;
  dows: Set<number>; // 0=Sunday, 7 normalized to 0
  domWildcard: boolean;
  dowWildcard: boolean;
  /** original (pre-expansion) field strings, for DST-risk analysis */
  hourFieldRaw: string;
}

export type ParseResult = { ok: true; parsed: ParsedCron } | { ok: false; error: string };

function parseNumericToken(token: string, spec: FieldSpec): number | string {
  if (!/^\d+$/.test(token)) return `${spec.name} field value "${token}" is not a number`;
  const n = Number(token);
  if (n < spec.min || n > spec.max) {
    return `${spec.name} field value "${token}" is out of range (${spec.min}-${spec.max})`;
  }
  return n;
}

/** Parse one field into the set of values it matches. Returns Set or an error string. */
function expandField(field: string, spec: FieldSpec): Set<number> | string {
  const values = new Set<number>();
  for (const part of field.split(",")) {
    if (part === "") return `${spec.name} field "${field}" contains an empty list item`;
    const [rangePart, stepPart] = part.split("/");
    if (stepPart !== undefined) {
      if (!/^\d+$/.test(stepPart) || Number(stepPart) < 1) {
        return `${spec.name} field step "${stepPart}" in "${field}" must be a positive integer`;
      }
      const step = Number(stepPart);
      if (rangePart === "*") {
        for (let v = spec.min; v <= spec.max; v += step) values.add(v);
        continue;
      }
      const bounds = rangePart.split("-");
      let lo: number | string;
      let hi: number | string;
      if (bounds.length === 1) {
        // "N/step" shorthand — treated as N-max/step (vixie-cron style)
        lo = parseNumericToken(bounds[0], spec);
        hi = spec.max;
      } else if (bounds.length === 2) {
        lo = parseNumericToken(bounds[0], spec);
        hi = parseNumericToken(bounds[1], spec);
      } else {
        return `${spec.name} field range "${rangePart}" is malformed`;
      }
      if (typeof lo === "string") return lo;
      if (typeof hi === "string") return hi;
      if (lo > hi) return `${spec.name} field range "${rangePart}" is descending (must be ${spec.min}-${spec.max}, low-high)`;
      for (let v = lo; v <= hi; v += step) values.add(v);
      continue;
    }
    if (rangePart === "*") {
      for (let v = spec.min; v <= spec.max; v += 1) values.add(v);
      continue;
    }
    const bounds = rangePart.split("-");
    if (bounds.length === 1) {
      const v = parseNumericToken(bounds[0], spec);
      if (typeof v === "string") return v;
      values.add(v);
      continue;
    }
    if (bounds.length === 2) {
      const lo = parseNumericToken(bounds[0], spec);
      if (typeof lo === "string") return lo;
      const hi = parseNumericToken(bounds[1], spec);
      if (typeof hi === "string") return hi;
      if (lo > hi) return `${spec.name} field range "${rangePart}" is descending (must be low-high)`;
      for (let v = lo; v <= hi; v += 1) values.add(v);
      continue;
    }
    return `${spec.name} field "${rangePart}" is malformed`;
  }
  return values;
}

/**
 * Validate + parse a cron expression (5-field) or a recognized alias.
 * Interval expressions ("every Nms") are valid by construction.
 */
export function parseCron(expr: string): ParseResult {
  const raw = expr.trim();
  if (raw === "") return { ok: false, error: "empty expression" };
  if (isIntervalExpr(raw)) {
    const ms = intervalMsOf(raw) ?? 0;
    if (ms <= 0) return { ok: false, error: "interval must be a positive number of milliseconds" };
    return { ok: true, parsed: { ...FULL_SETS, hourFieldRaw: "*" } };
  }
  const canonical = isCronAlias(raw) ? expandAlias(raw) : raw;
  const parts = canonical.trim().split(/\s+/);
  if (parts.length !== 5) {
    return {
      ok: false,
      error: `expected 5 space-separated fields (minute hour day-of-month month day-of-week), got ${parts.length}`,
    };
  }
  const expanded: Set<number>[] = [];
  for (let i = 0; i < 5; i += 1) {
    const result = expandField(parts[i], FIELDS[i]);
    if (typeof result === "string") return { ok: false, error: result };
    expanded.push(result);
  }
  const dows = new Set<number>();
  for (const d of expanded[4]) dows.add(d % 7); // 7 ≡ 0 (Sunday)
  return {
    ok: true,
    parsed: {
      minutes: expanded[0],
      hours: expanded[1],
      doms: expanded[2],
      months: expanded[3],
      dows,
      domWildcard: parts[2] === "*",
      dowWildcard: parts[4] === "*",
      hourFieldRaw: parts[1],
    },
  };
}

const ALL_MINUTES = new Set(Array.from({ length: 60 }, (_, i) => i));
const ALL_HOURS = new Set(Array.from({ length: 24 }, (_, i) => i));
const ALL_DOMS = new Set(Array.from({ length: 31 }, (_, i) => i + 1));
const ALL_MONTHS = new Set(Array.from({ length: 12 }, (_, i) => i + 1));
const ALL_DOWS = new Set(Array.from({ length: 7 }, (_, i) => i));
const FULL_SETS = {
  minutes: ALL_MINUTES,
  hours: ALL_HOURS,
  doms: ALL_DOMS,
  months: ALL_MONTHS,
  dows: ALL_DOWS,
  domWildcard: true,
  dowWildcard: true,
};

/**
 * C004 helper: does the hour field pin a specific window that covers the
 * 02:00–02:59 hour (exactly `2`, or a range/step whose expansion contains 2)?
 * Wildcard hours (`*`) are excluded on purpose — flagging every hourly job
 * would drown the signal in noise.
 */
export function hourFieldHitsTwoOclock(hourFieldRaw: string): boolean {
  if (hourFieldRaw === "*") return false;
  const expanded = expandField(hourFieldRaw, FIELDS[1]);
  if (typeof expanded === "string") return false;
  return expanded.has(2);
}

// ── humanization ────────────────────────────────────────────────────────────

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function listJoin(values: Iterable<number>, render: (v: number) => string): string {
  return [...values].sort((a, b) => a - b).map(render).join(", ");
}

function humanizeInterval(ms: number): string {
  if (ms % 3_600_000 === 0 && ms >= 3_600_000) {
    const h = ms / 3_600_000;
    return h === 1 ? "every hour" : `every ${h} hours`;
  }
  if (ms % 60_000 === 0 && ms >= 60_000) {
    const m = ms / 60_000;
    return m === 1 ? "every minute" : `every ${m} minutes`;
  }
  const s = Math.round(ms / 1000);
  return s === 1 ? "every second" : `every ${s} seconds`;
}

function humanizeStep(minutes: Set<number>, step: number): string {
  const sorted = [...minutes].sort((a, b) => a - b);
  const wraps = sorted[sorted.length - 1] + step > 59; // e.g. "*/10" → 0,10,…,50 then wraps
  if (wraps) return step === 1 ? "every minute" : `every ${step} minutes`;
  return `at minutes ${listJoin(minutes, (v) => String(v))}`;
}

function humanizeDayPart(p: ParsedCron): string | null {
  const dayNames = listJoin(p.dows, (d) => DAY_NAMES[d]);
  if (!p.domWildcard && !p.dowWildcard) {
    return `on day ${listJoin(p.doms, (d) => String(d))} of the month or ${dayNames}`;
  }
  if (!p.domWildcard) return `on day ${listJoin(p.doms, (d) => String(d))} of the month`;
  if (!p.dowWildcard) return `on ${dayNames}`;
  if (p.months.size !== 12) return `in ${listJoin(p.months, (m) => MONTH_NAMES[m - 1])}`;
  return null;
}

/** Humanize any supported schedule expression (cron, alias or interval). */
export function describeCron(expr: string): string {
  const raw = expr.trim();
  if (isIntervalExpr(raw)) return humanizeInterval(intervalMsOf(raw) ?? 0);
  const canonical = isCronAlias(raw) ? expandAlias(raw) : raw;
  const result = parseCron(canonical);
  if (!result.ok) return "unparseable";
  const p = result.parsed;

  const timePart = (() => {
    if (p.hours.size === 24 && p.minutes.size === 60) return "every minute";
    if (p.minutes.size === 60) return "every hour (at all minutes)";
    if (p.hours.size === 24) {
      const step = minuteStep(p.minutes);
      if (step) return humanizeStep(p.minutes, step);
      return `at minutes ${listJoin(p.minutes, (v) => String(v))} past every hour`;
    }
    const times = [...p.hours]
      .sort((a, b) => a - b)
      .map((h) => [...p.minutes].sort((a, b) => a - b).map((m) => `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`))
      .flat();
    if (times.length <= 6) return `at ${times.join(", ")}`;
    return `at ${times.length} distinct times (hh:mm grid)`;
  })();

  const dayPart = humanizeDayPart(p);
  return dayPart ? `${timePart}, ${dayPart}` : timePart;
}

// Detect a pure "star-slash-n"-style minute step (returns n) or null.
function minuteStep(minutes: Set<number>): number | null {
  if (minutes.size <= 1) return null;
  const sorted = [...minutes].sort((a, b) => a - b);
  const step = sorted[1] - sorted[0];
  if (step <= 0) return null;
  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i] - sorted[i - 1] !== step) return null;
  }
  if (sorted[sorted.length - 1] + step <= 59) return null; // doesn't wrap — a range, not a step
  return step;
}

// ── next-run computation (UTC only) ─────────────────────────────────────────

function dayMatches(p: ParsedCron, dom: number, dow: number): boolean {
  if (p.domWildcard && p.dowWildcard) return true;
  if (p.domWildcard) return p.dows.has(dow);
  if (p.dowWildcard) return p.doms.has(dom);
  return p.doms.has(dom) || p.dows.has(dow); // standard cron OR semantics
}

/**
 * Next `n` run times at or after `from`, computed in UTC.
 * Invalid expressions yield []. Minute-jumping with month/day/hour skips —
 * a guard caps pathological never-matching expressions (e.g. Feb 30).
 */
export function nextRuns(expr: string, n: number, from: Date = new Date()): Date[] {
  const raw = expr.trim();
  if (isIntervalExpr(raw)) {
    const ms = intervalMsOf(raw) ?? 0;
    if (ms <= 0) return [];
    const out: Date[] = [];
    const base = Math.ceil((from.getTime() + 1) / ms) * ms;
    for (let i = 0; i < n; i += 1) out.push(new Date(base + i * ms));
    return out;
  }
  const result = parseCron(raw);
  if (!result.ok) return [];
  const p = result.parsed;
  const t = new Date(Math.floor(from.getTime() / 60_000) * 60_000 + 60_000);
  const out: Date[] = [];
  let guard = 0;
  while (out.length < n && guard < 2_000_000) {
    guard += 1;
    if (!p.months.has(t.getUTCMonth() + 1)) {
      t.setUTCMonth(t.getUTCMonth() + 1, 1);
      t.setUTCHours(0, 0, 0, 0);
      continue;
    }
    if (!dayMatches(p, t.getUTCDate(), t.getUTCDay())) {
      t.setUTCDate(t.getUTCDate() + 1);
      t.setUTCHours(0, 0, 0, 0);
      continue;
    }
    if (!p.hours.has(t.getUTCHours())) {
      t.setUTCHours(t.getUTCHours() + 1, 0, 0, 0);
      continue;
    }
    if (!p.minutes.has(t.getUTCMinutes())) {
      t.setUTCMinutes(t.getUTCMinutes() + 1, 0, 0);
      continue;
    }
    out.push(new Date(t));
    t.setUTCMinutes(t.getUTCMinutes() + 1);
  }
  return out;
}

/** "2026-06-01 09:00 UTC (Mon)" — stable display form for terminals. */
export function formatRun(d: Date): string {
  const pad = (v: number): string => String(v).padStart(2, "0");
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ` +
    `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC (${days[d.getUTCDay()]})`
  );
}

// ── minute matching (v0.2.0 — burst timeline helper) ────────────────────────

/**
 * Memoized parse results for cronMatches(). parseCron is pure, so caching is
 * behavior-neutral; the timeline evaluates up to 168·60 minutes × schedules.
 */
const MATCH_CACHE = new Map<string, ParsedCron | null>();

/**
 * Does `expr` fire at minute `date` (UTC, minute granularity)?
 * Pure additive helper for the burst timeline — reuses the exact parser behind
 * nextRuns()/describeCron(), so it supports the same syntax: 5-field cron
 * (lists, ranges, steps) and the @aliases. Interval expressions ("every Nms")
 * are deliberately NOT matched here — the timeline places interval runs
 * arithmetically. Invalid expressions never match.
 */
export function cronMatches(expr: string, date: Date): boolean {
  const raw = expr.trim();
  if (raw === "" || isIntervalExpr(raw)) return false;
  let parsed = MATCH_CACHE.get(raw);
  if (parsed === undefined) {
    const result = parseCron(raw);
    parsed = result.ok ? result.parsed : null;
    MATCH_CACHE.set(raw, parsed);
  }
  if (!parsed) return false;
  if (!parsed.months.has(date.getUTCMonth() + 1)) return false;
  if (!dayMatches(parsed, date.getUTCDate(), date.getUTCDay())) return false;
  if (!parsed.hours.has(date.getUTCHours())) return false;
  return parsed.minutes.has(date.getUTCMinutes());
}
