import { getVersion } from "./reporter";
import type { CronAtlasReport, ScheduleEntry } from "./types";

/**
 * codegen.ts — emits a typed schedule manifest (`cron-atlas.ts`): every
 * schedule CronAtlas found, plus a dependency-free humanizer and UTC
 * next-run calculator. The generated file is valid, standalone TypeScript.
 */

function sortEntries(entries: ScheduleEntry[]): ScheduleEntry[] {
  return [...entries].sort(
    (a, b) =>
      (a.file < b.file ? -1 : a.file > b.file ? 1 : 0) ||
      a.line - b.line ||
      (a.expr < b.expr ? -1 : a.expr > b.expr ? 1 : 0) ||
      (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0),
  );
}

function scheduleLiteral(s: ScheduleEntry): string {
  const parts = [
    `expr: ${JSON.stringify(s.expr)}`,
    `kind: ${JSON.stringify(s.kind)}`,
    ...(s.tz ? [`tz: ${JSON.stringify(s.tz)}`] : []),
    `source: ${JSON.stringify(`${s.file}:${s.line}`)}`,
  ];
  return `{ ${parts.join(", ")} }`;
}

// The generated humanizer + next-run engine — compact standalone reimplementations
// of src/engine/cron.ts so the emitted file has zero imports and zero deps.
const GENERATED_HELPERS = `
const ALIASES: Record<string, string> = {
  "@minutely": "* * * * *", "@hourly": "0 * * * *", "@daily": "0 0 * * *",
  "@midnight": "0 0 * * *", "@weekly": "0 0 * * 0", "@monthly": "0 0 1 * *",
  "@yearly": "0 0 1 1 *", "@annually": "0 0 1 1 *",
};

const SPECS: Array<{ name: string; min: number; max: number }> = [
  { name: "minute", min: 0, max: 59 },
  { name: "hour", min: 0, max: 23 },
  { name: "day-of-month", min: 1, max: 31 },
  { name: "month", min: 1, max: 12 },
  { name: "day-of-week", min: 0, max: 7 },
];

function expandField(field: string, spec: { min: number; max: number }): Set<number> | null {
  const values = new Set<number>();
  for (const part of field.split(",")) {
    const [rangePart, stepPart] = part.split("/");
    const step = stepPart === undefined ? 1 : Number(stepPart);
    if (!Number.isInteger(step) || step < 1) return null;
    let lo = spec.min;
    let hi = spec.max;
    if (rangePart !== "*") {
      const b = rangePart.split("-");
      if (b.length > 2) return null;
      lo = Number(b[0]);
      hi = b.length === 2 ? Number(b[1]) : spec.max;
      if (b.length === 1 && stepPart === undefined) hi = lo;
      if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo < spec.min || hi > spec.max || lo > hi) return null;
    }
    for (let v = lo; v <= hi; v += step) values.add(v);
  }
  return values;
}

interface Parsed {
  minutes: Set<number>; hours: Set<number>; doms: Set<number>;
  months: Set<number>; dows: Set<number>; domW: boolean; dowW: boolean;
}

function parseCron(expr: string): Parsed | null {
  const raw = expr.trim().toLowerCase();
  const canonical = ALIASES[raw] ?? (/^every \\d+ms$/.test(raw) ? null : expr.trim());
  if (canonical === null) {
    const ms = Number(/^every (\\d+)ms$/.exec(raw)?.[1] ?? 0);
    if (ms <= 0) return null;
    const full = { minutes: range(0, 59), hours: range(0, 23), doms: range(1, 31), months: range(1, 12), dows: range(0, 6), domW: true, dowW: true };
    return full;
  }
  const parts = canonical.split(/\\s+/);
  if (parts.length !== 5) return null;
  const sets: Array<Set<number>> = [];
  for (let i = 0; i < 5; i += 1) {
    const s = expandField(parts[i], SPECS[i]);
    if (s === null) return null;
    sets.push(s);
  }
  const dows = new Set<number>();
  for (const d of sets[4]) dows.add(d % 7);
  return { minutes: sets[0], hours: sets[1], doms: sets[2], months: sets[3], dows, domW: parts[2] === "*", dowW: parts[4] === "*" };
}

function range(min: number, max: number): Set<number> {
  const s = new Set<number>();
  for (let v = min; v <= max; v += 1) s.add(v);
  return s;
}

function humanizeInterval(ms: number): string {
  if (ms >= 3_600_000 && ms % 3_600_000 === 0) {
    const h = ms / 3_600_000;
    return h === 1 ? "every hour" : \`every \${h} hours\`;
  }
  if (ms >= 60_000 && ms % 60_000 === 0) {
    const m = ms / 60_000;
    return m === 1 ? "every minute" : \`every \${m} minutes\`;
  }
  const s = Math.round(ms / 1000);
  return s === 1 ? "every second" : \`every \${s} seconds\`;
}

function minuteStep(minutes: Set<number>): number | null {
  const sorted = [...minutes].sort((a, b) => a - b);
  if (sorted.length < 2) return null;
  const step = sorted[1] - sorted[0];
  if (step <= 0) return null;
  for (let i = 1; i < sorted.length; i += 1) if (sorted[i] - sorted[i - 1] !== step) return null;
  return sorted[sorted.length - 1] + step > 59 ? step : null;
}

const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const DAYS = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];

export function describeCron(expr: string): string {
  const raw = expr.trim();
  const interval = /^every (\\d+)ms$/.exec(raw);
  if (interval) return humanizeInterval(Number(interval[1]));
  const canonical = ALIASES[raw.toLowerCase()] ?? raw;
  const p = parseCron(canonical);
  if (p === null) return "unparseable";
  let time: string;
  if (p.hours.size === 24 && p.minutes.size === 60) time = "every minute";
  else if (p.minutes.size === 60) time = "every hour (at all minutes)";
  else if (p.hours.size === 24) {
    const step = minuteStep(p.minutes);
    time = step ? (step === 1 ? "every minute" : \`every \${step} minutes\`)
      : \`at minutes \${[...p.minutes].sort((a, b) => a - b).join(", ")} past every hour\`;
  } else {
    const times = [...p.hours].sort((a, b) => a - b)
      .flatMap((h) => [...p.minutes].sort((a, b) => a - b).map((m) => \`\${String(h).padStart(2, "0")}:\${String(m).padStart(2, "0")}\`));
    time = times.length <= 6 ? \`at \${times.join(", ")}\` : \`at \${times.length} distinct times (hh:mm grid)\`;
  }
  const day: string[] = [];
  if (p.months.size !== 12) day.push(\`in \${[...p.months].sort((a, b) => a - b).map((m) => MONTHS[m - 1]).join(", ")}\`);
  if (!p.domW && !p.dowW) day.push(\`on day \${[...p.doms].sort((a, b) => a - b).join(", ")} of the month or \${[...p.dows].sort((a, b) => a - b).map((d) => DAYS[d]).join(", ")}\`);
  else if (!p.domW) day.push(\`on day \${[...p.doms].sort((a, b) => a - b).join(", ")} of the month\`);
  else if (!p.dowW) day.push(\`on \${[...p.dows].sort((a, b) => a - b).map((d) => DAYS[d]).join(", ")}\`);
  return day.length > 0 ? \`\${time}, \${day.join(", ")}\` : time;
}

function dayMatches(p: Parsed, dom: number, dow: number): boolean {
  if (p.domW && p.dowW) return true;
  if (p.domW) return p.dows.has(dow);
  if (p.dowW) return p.doms.has(dom);
  return p.doms.has(dom) || p.dows.has(dow);
}

export function nextRuns(expr: string, n: number, from: Date = new Date()): Date[] {
  const raw = expr.trim();
  const interval = /^every (\\d+)ms$/.exec(raw);
  if (interval) {
    const ms = Number(interval[1]);
    if (ms <= 0) return [];
    const base = Math.ceil((from.getTime() + 1) / ms) * ms;
    return Array.from({ length: n }, (_, i) => new Date(base + i * ms));
  }
  const p = parseCron(raw);
  if (p === null) return [];
  const t = new Date(Math.floor(from.getTime() / 60_000) * 60_000 + 60_000);
  const out: Date[] = [];
  let guard = 0;
  while (out.length < n && guard < 2_000_000) {
    guard += 1;
    if (!p.months.has(t.getUTCMonth() + 1)) { t.setUTCMonth(t.getUTCMonth() + 1, 1); t.setUTCHours(0, 0, 0, 0); continue; }
    if (!dayMatches(p, t.getUTCDate(), t.getUTCDay())) { t.setUTCDate(t.getUTCDate() + 1); t.setUTCHours(0, 0, 0, 0); continue; }
    if (!p.hours.has(t.getUTCHours())) { t.setUTCHours(t.getUTCHours() + 1, 0, 0, 0); continue; }
    if (!p.minutes.has(t.getUTCMinutes())) { t.setUTCMinutes(t.getUTCMinutes() + 1, 0, 0); continue; }
    out.push(new Date(t));
    t.setUTCMinutes(t.getUTCMinutes() + 1);
  }
  return out;
}
`;

export function generateCronAtlas(report: CronAtlasReport): string {
  const schedules = sortEntries(report.schedules);
  const L: string[] = [];
  L.push("/**");
  L.push(` * cron-atlas.ts — generated by CronAtlas v${getVersion()} on ${report.meta.generatedAt}`);
  L.push(` * from ${report.meta.dir} (${report.meta.filesScanned} files scanned).`);
  L.push(" *");
  L.push(" * Typed manifest of every schedule CronAtlas found, plus a dependency-free");
  L.push(" * humanizer and UTC next-run calculator. Do not edit by hand — re-run codegen.");
  L.push(" */");
  L.push("");
  L.push("export type AtlasScheduleKind =");
  L.push('  | "node-cron"');
  L.push('  | "cron-job"');
  L.push('  | "nest-decorator"');
  L.push('  | "node-schedule"');
  L.push('  | "bullmq-pattern"');
  L.push('  | "bullmq-every"');
  L.push('  | "workflow"');
  L.push('  | "crontab";');
  L.push("");
  L.push("export interface AtlasSchedule {");
  L.push("  /** Cron expression, @alias, or interval rendered as \"every <N>ms\". */");
  L.push("  expr: string;");
  L.push("  kind: AtlasScheduleKind;");
  L.push("  /** Explicit timezone option if the declaration pinned one. */");
  L.push("  tz?: string;");
  L.push("  /** Where the schedule was declared: file:line. */");
  L.push("  source: string;");
  L.push("}");
  L.push("");
  L.push("export const SCHEDULES = [");
  for (const s of schedules) L.push(`  ${scheduleLiteral(s)},`);
  L.push("] as const;");
  L.push(GENERATED_HELPERS.replace(/^\n/, ""));
  return L.join("\n");
}
