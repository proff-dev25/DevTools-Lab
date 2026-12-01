import { Command, CommanderError } from "commander";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { scan } from "../engine/index";
import { describeCron, formatRun, nextRuns, parseCron } from "../engine/cron";
import { findingsTable, getVersion, reportToJson, schedulesTable, summaryLines, timelineBarTable, timelineCollisionsTable, timelineSummaryLines } from "../engine/reporter";
import { generateCronAtlas } from "../engine/codegen";
import { buildTimeline } from "../engine/timeline";
import { isSeverity, severityRank } from "../engine/types";
import type { CronAtlasReport, TimelineResult } from "../engine/types";

class UsageError extends Error {}

function failUsage(message: string): never {
  throw new UsageError(message);
}

/**
 * PATH RULE (hard requirement): every path CronAtlas resolves — scan targets,
 * --out and --baseline files — is anchored to the package root via
 * import.meta.url, NEVER process.cwd(), so the CLI behaves identically no
 * matter where it is invoked from. Relative arguments resolve against the
 * CronAtlas package directory; pass absolute paths to audit external repos.
 */
const PACKAGE_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const FIXTURE_DIR = resolve(PACKAGE_ROOT, "fixtures", "demo-app");

function resolveUserPath(input: string): string {
  return resolve(PACKAGE_ROOT, input);
}

function resolveScanDir(input: string): string {
  const abs = resolveUserPath(input);
  if (!existsSync(abs)) failUsage(`scan target does not exist: ${input}`);
  if (!statSync(abs).isDirectory()) failUsage(`scan target is not a directory: ${input}`);
  return abs;
}

function resolveOutFile(file: string): string {
  return resolveUserPath(file);
}

function loadBaselineIds(file: string): string[] {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(resolveUserPath(file), "utf8"));
  } catch {
    failUsage(`cannot read baseline file (expected a JSON array of ids or {"ids":[...]}): ${file}`);
  }
  if (Array.isArray(raw)) return raw.map((id) => String(id));
  if (raw && typeof raw === "object" && Array.isArray((raw as { ids?: unknown }).ids)) {
    return (raw as { ids: unknown[] }).ids.map((id) => String(id));
  }
  failUsage(`baseline file format invalid (expected array of ids or {"ids":[...]}): ${file}`);
}

function printScan(report: CronAtlasReport): void {
  for (const line of summaryLines(report)) console.log(line);
  console.log("");
  console.log("Schedules");
  console.log(schedulesTable(report).join("\n"));
  console.log("");
  console.log("Findings");
  console.log(findingsTable(report).join("\n"));
}

function printTimeline(t: TimelineResult): void {
  for (const line of timelineSummaryLines(t)) console.log(line);
  console.log("");
  console.log("Per-hour runs (UTC)");
  console.log(timelineBarTable(t).join("\n"));
  console.log("");
  console.log("Collisions (UTC minutes where ≥2 distinct schedules fire)");
  console.log(timelineCollisionsTable(t).join("\n"));
}

function parseTimelineHours(raw: string | undefined): number {
  const n = Number(raw ?? "24");
  if (!Number.isInteger(n) || n < 1 || n > 168) {
    failUsage(`invalid --hours "${raw ?? ""}" (use an integer between 1 and 168)`);
  }
  return n;
}

/**
 * Golden outcome of the bundled fixture. The demo command verifies these exact
 * numbers so engine regressions surface immediately; README + docs state them.
 */
const GOLDEN = {
  schedules: 13,
  findings: 5,
  bySeverity: { critical: 0, high: 1, medium: 2, low: 1, info: 1 },
  byCode: { C001: 1, C002: 1, C003: 1, C004: 1, C005: 1 },
};

const VERSION = getVersion();

const program = new Command();

program
  .name("cronatlas")
  .description(
    "A repo-wide schedule census & auditor — every cron/interval/workflow schedule in one atlas; invalid expressions, duplicates, hot loops and DST risks flagged.",
  )
  .version(VERSION, "-V, --version", "output the version number")
  .exitOverride();

program.addHelpText(
  "after",
  `
Examples:
  $ cronatlas scan .
  $ cronatlas scan fixtures/demo-app --json
  $ cronatlas scan . --out report.json
  $ cronatlas census fixtures/demo-app
  $ cronatlas explain '*/15 * * * *'
  $ cronatlas audit . --max-severity high
  $ cronatlas audit . --baseline .cronatlas-baseline.json
  $ cronatlas baseline fixtures/demo-app --out /tmp/ca-baseline.json
  $ cronatlas codegen . --out src/cron-atlas.ts
  $ cronatlas timeline fixtures/demo-app --hours 48
  $ cronatlas demo

Exit codes:
  0  clean / within gate / demo golden matched
  1  audit gate failed / demo golden mismatch
  2  usage error (bad dir, bad expression, bad baseline)
`,
);

program
  .command("scan")
  .description("scan a directory and print the schedule census + findings (always exits 0)")
  .argument("[dir]", "directory to scan", ".")
  .option("--json", "print the full report as JSON instead of tables")
  .option("--out <file>", "write the report JSON to this file")
  .action((dir: string, opts: { json?: boolean; out?: string }) => {
    const report = scan(resolveScanDir(dir));
    if (opts.out) {
      const outPath = resolveOutFile(opts.out);
      mkdirSync(dirname(outPath), { recursive: true });
      writeFileSync(outPath, reportToJson(report));
    }
    if (opts.json) {
      process.stdout.write(reportToJson(report));
      return;
    }
    printScan(report);
    if (opts.out) console.log(`\nreport written to ${resolveOutFile(opts.out)}`);
  });

program
  .command("census")
  .description("print the schedules table only (expression, humanized, kind, tz, next 3 UTC runs)")
  .argument("[dir]", "directory to scan", ".")
  .option("--json", "print the full report as JSON instead of the table")
  .action((dir: string, opts: { json?: boolean }) => {
    const report = scan(resolveScanDir(dir));
    if (opts.json) {
      process.stdout.write(reportToJson(report));
      return;
    }
    for (const line of summaryLines(report)) console.log(line);
    console.log("");
    console.log(schedulesTable(report).join("\n"));
  });

program
  .command("explain")
  .description("humanize one cron expression and print its next 5 UTC run times")
  .argument("<expr>", "cron expression, @alias, or every-<N>ms interval")
  .action((expr: string) => {
    const result = parseCron(expr);
    if (!result.ok) {
      console.error(`✗ invalid cron expression "${expr}": ${result.error}`);
      process.exitCode = 2;
      return;
    }
    console.log(`expression:  ${expr}`);
    console.log(`humanized:   ${describeCron(expr)}`);
    console.log("");
    console.log("next 5 runs (UTC):");
    const runs = nextRuns(expr, 5);
    if (runs.length === 0) {
      console.log("  (none within the computation horizon — the expression can never match)");
      return;
    }
    for (let i = 0; i < runs.length; i += 1) console.log(`  ${i + 1}. ${formatRun(runs[i])}`);
  });

program
  .command("audit")
  .description("scan, then exit 1 if any finding at severity >= --max-severity survives the baseline")
  .argument("[dir]", "directory to scan", ".")
  .option("--max-severity <level>", "severity that fails the gate: critical|high|medium|low|info", "high")
  .option("--baseline <file>", "baseline JSON (array of ids or {ids:[...]}) to exclude")
  .action((dir: string, opts: { maxSeverity?: string; baseline?: string }) => {
    const level = opts.maxSeverity ?? "high";
    if (!isSeverity(level)) failUsage(`invalid --max-severity "${level}" (use critical|high|medium|low|info)`);
    const gate = severityRank(level);
    const report = scan(resolveScanDir(dir));
    const baselineIds = new Set<string>(opts.baseline ? loadBaselineIds(opts.baseline) : []);
    const failing = report.findings.filter((f) => severityRank(f.severity) <= gate && !baselineIds.has(f.id));
    if (failing.length > 0) {
      console.log(findingsTable(report, failing).join("\n"));
      console.error(`\n✗ audit gate failed: ${failing.length} finding(s) at severity >= ${level}`);
      process.exitCode = 1;
      return;
    }
    const excluded = report.findings.filter((f) => severityRank(f.severity) <= gate && baselineIds.has(f.id)).length;
    const note = excluded > 0 ? ` (${excluded} excluded by baseline)` : "";
    console.log(
      `✓ audit passed: 0 finding(s) at severity >= ${level}${note} · ${report.stats.total} total finding(s) in report`,
    );
  });

program
  .command("baseline")
  .description("write the current finding ids as a baseline file")
  .argument("[dir]", "directory to scan", ".")
  .option("--out <file>", "baseline output path", ".cronatlas-baseline.json")
  .action((dir: string, opts: { out?: string }) => {
    const report = scan(resolveScanDir(dir));
    const ids = report.findings.map((f) => f.id).sort();
    const outPath = resolveOutFile(opts.out ?? ".cronatlas-baseline.json");
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, `${JSON.stringify({ ids }, null, 2)}\n`);
    console.log(`baseline written: ${outPath} (${ids.length} finding id(s))`);
  });

program
  .command("codegen")
  .description("generate a typed cron-atlas.ts manifest from the scanned schedules")
  .argument("[dir]", "directory to scan", ".")
  .option("--out <file>", "write cron-atlas.ts to this file instead of stdout")
  .action((dir: string, opts: { out?: string }) => {
    const report = scan(resolveScanDir(dir));
    const manifest = generateCronAtlas(report);
    if (opts.out) {
      const outPath = resolveOutFile(opts.out);
      mkdirSync(dirname(outPath), { recursive: true });
      writeFileSync(outPath, manifest);
      console.log(`cron-atlas.ts written: ${outPath}`);
    } else {
      process.stdout.write(manifest);
    }
  });

program
  .command("timeline")
  .description(
    "burst timeline & collision radar — estimated runs, busiest/quiet hours and collision minutes for the next N hours (UTC)",
  )
  .argument("[dir]", "directory to scan", ".")
  .option("--hours <n>", "window length in hours (integer 1-168)", "24")
  .option("--json", "print the TimelineResult JSON")
  .action((dir: string, opts: { hours?: string; json?: boolean }) => {
    const hours = parseTimelineHours(opts.hours);
    const report = scan(resolveScanDir(dir));
    const timeline = buildTimeline(report, hours, new Date());
    if (opts.json) {
      process.stdout.write(`${JSON.stringify(timeline, null, 2)}\n`);
      return;
    }
    printTimeline(timeline);
  });

program
  .command("demo")
  .description("scan the bundled fixture and verify the golden counts (exit 1 on mismatch)")
  .action(() => {
    let report: CronAtlasReport;
    try {
      report = scan(FIXTURE_DIR);
    } catch (err) {
      console.error(`demo fixture missing or unreadable: ${err instanceof Error ? err.message : String(err)}`);
      process.exitCode = 1;
      return;
    }
    printScan(report);
    console.log("");
    console.log("Golden verification (fixtures/demo-app):");
    const checks: Array<[string, boolean, string]> = [
      [
        "schedules",
        report.schedules.length === GOLDEN.schedules,
        `${report.schedules.length} (expected ${GOLDEN.schedules})`,
      ],
      ["findings", report.stats.total === GOLDEN.findings, `${report.stats.total} (expected ${GOLDEN.findings})`],
      ...Object.entries(GOLDEN.bySeverity).map(
        ([sev, n]) =>
          [`severity ${sev}`, report.stats.bySeverity[sev as keyof typeof report.stats.bySeverity] === n, `${report.stats.bySeverity[sev as keyof typeof report.stats.bySeverity]} (expected ${n})`] as [string, boolean, string],
      ),
      ...Object.entries(GOLDEN.byCode).map(
        ([code, n]) =>
          [`rule ${code}`, (report.stats.byCode[code] ?? 0) === n, `${report.stats.byCode[code] ?? 0} (expected ${n})`] as [string, boolean, string],
      ),
    ];
    let allOk = true;
    for (const [name, ok, actual] of checks) {
      allOk = allOk && ok;
      console.log(`  ${ok ? "✓" : "✗"} ${name}: ${actual}`);
    }
    console.log(allOk ? "\n✓ golden outcome verified — README and docs match reality" : "\n✗ golden MISMATCH — update GOLDEN in src/cli/index.ts, README and docs");
    process.exitCode = allOk ? 0 : 1;
  });

async function main(): Promise<void> {
  try {
    await program.parseAsync(process.argv);
  } catch (err) {
    if (err instanceof CommanderError) {
      process.exitCode = err.code === "commander.helpDisplayed" || err.code === "commander.version" ? 0 : 2;
      return;
    }
    const message = err instanceof UsageError ? err.message : err instanceof Error ? err.message : String(err);
    console.error(`cronatlas: ${message}`);
    process.exitCode = 2;
  }
}

void main();
