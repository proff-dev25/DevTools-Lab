/**
 * reporter.ts — version helper, ANSI tables for the CLI, and the Markdown /
 * CSV export builders shared by the CLI and GET /api/export.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ledgerView } from "./runner";
import type { CompareResult } from "./compare";
import type { DryRunResult, Finding, Ledger, PlanResult, RegistryReport, RunSummary, Severity, VerifyReport } from "./types";

// PATH RULE: the package root is anchored to this module's URL — never process.cwd().
const ROOT_DIR = fileURLToPath(new URL("../..", import.meta.url));

export function getVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(join(ROOT_DIR, "package.json"), "utf8")) as { version?: string };
    return pkg.version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
}

// ── terminal rendering (ANSI colors, NO_COLOR respected) ────────────────────

const R = "\x1b[0m";
const BOLD = "\x1b[1m";
const DIM = "\x1b[2m";
const GREEN = "\x1b[32m";
const RED = "\x1b[31m";
const CYAN = "\x1b[36m";

const SEV_COLORS: Record<Severity, string> = {
  critical: "\x1b[31m",
  high: "\x1b[38;5;208m",
  medium: "\x1b[33m",
  low: "\x1b[90m",
  info: "\x1b[37m",
};

function colorEnabled(): boolean {
  return !process.env.NO_COLOR;
}

function paint(code: string, s: string): string {
  return colorEnabled() ? `${code}${s}${R}` : s;
}

function sevPaint(sev: Severity, s: string): string {
  return paint(SEV_COLORS[sev], s);
}

function visibleWidth(s: string): number {
  return s.replace(/\x1b\[[0-9;]*m/g, "").length;
}

function truncate(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`;
}

function table(headers: string[], rows: string[][]): string[] {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => visibleWidth(r[i] ?? ""))));
  const line = (cells: string[]): string =>
    cells.map((c, i) => `${c}${" ".repeat(Math.max(0, widths[i] - visibleWidth(c)))}`).join("  ");
  const out = [line(headers), widths.map((w) => "-".repeat(w)).join("  ")];
  for (const r of rows) out.push(line(r));
  return out;
}

const STATUS_COLORS: Record<string, string> = {
  running: CYAN,
  paused: "\x1b[33m",
  completed: GREEN,
  cancelled: "\x1b[90m",
  failed: RED,
};

// ── plan ─────────────────────────────────────────────────────────────────────

export function planLines(plan: PlanResult): string[] {
  return [
    `${paint(BOLD, "BackfillKit plan")} v${getVersion()} — ${plan.defName}`,
    `description:  ${plan.description || "—"}`,
    `transform:    ${plan.transform} · source: ${plan.source}`,
    `rows:         ${plan.sourceRows} (sorted by ${plan.batchKey}) · output: ${plan.output}`,
    `batches:      ${plan.totalBatches} × ${plan.batchSize} rows`,
    `throttle:     ${plan.throttleRowsPerSec} rows/s · ETA ${plan.etaSec.toFixed(1)}s`,
    `checks:       ${plan.checks.length > 0 ? plan.checks.map((c) => c.id).join(", ") : "(none declared)"}`,
    `source sha256: ${plan.sourceHash.slice(0, 16)}…`,
  ];
}

// ── findings ─────────────────────────────────────────────────────────────────

export function findingsTable(findings: Finding[]): string[] {
  if (findings.length === 0) return [paint(GREEN, "no findings — clean")];
  const rows = findings.map((f) => [
    sevPaint(f.severity as Severity, f.code),
    sevPaint(f.severity as Severity, f.severity),
    truncate(f.title, 30),
    truncate(f.detail, 88),
  ]);
  return table(["CODE", "SEVERITY", "TITLE", "DETAIL"], rows);
}

// ── dry-run ──────────────────────────────────────────────────────────────────

export function dryRunLines(r: DryRunResult): string[] {
  const out: string[] = [
    `${paint(BOLD, "BackfillKit dry-run")} v${r.meta.version} — ${r.meta.defName} (transform ${r.meta.transform})`,
    `sampled:      ${r.batchesSampled}/${r.batchesTotal} batches (${r.sampleBatchIds.join(", ")}) · ${r.rowsSampled} rows`,
    `changed rows: ${r.changedRows} · transform errors: ${r.transformErrors} · writes: ${r.writes}`,
  ];
  for (const d of r.diffs) {
    const head =
      d.error !== null
        ? paint(RED, `batch ${d.batchId}: ERROR — ${truncate(d.error, 96)}`)
        : paint(GREEN, `batch ${d.batchId}: ${d.changedRows}/${d.rows} changed`);
    out.push(`  ${head}`);
    for (const s of d.samples) {
      for (const c of s.changes) {
        out.push(`    id ${s.id} · ${c.field}: ${paint(RED, truncate(c.before, 44))} → ${paint(GREEN, truncate(c.after, 44))}`);
      }
    }
  }
  if (r.invariants.length > 0) {
    out.push("invariants (sample scope):");
    for (const inv of r.invariants) {
      const mark = inv.skipped ? paint(DIM, "skip") : inv.ok ? paint(GREEN, "pass") : paint(RED, "FAIL");
      out.push(`  ${mark} ${inv.id} — ${truncate(inv.detail, 92)}`);
    }
  }
  return out;
}

// ── ledgers / status ─────────────────────────────────────────────────────────

export function runsTable(runs: RunSummary[]): string[] {
  const rows = runs.map((r) => [
    paint(STATUS_COLORS[r.status] ?? "", r.status),
    truncate(r.runId, 34),
    r.defName,
    `${r.rowsDone}/${r.sourceRows}`,
    `${r.batchesDone}/${r.totalBatches}`,
    String(r.failedBatchCount),
    String(r.errors),
    String(r.skippedCompleted),
    r.updatedAt.replace("T", " ").slice(0, 19),
  ]);
  return table(["STATUS", "RUN", "DEF", "ROWS", "BATCHES", "FAILED", "ERRORS", "SKIPPED", "UPDATED"], rows);
}

export function ledgerDetailLines(l: Ledger): string[] {
  const view = ledgerView(l).derived;
  const out: string[] = [
    `${paint(BOLD, "run")} ${l.runId}`,
    `def:        ${l.defName} (${l.defPath}) · transform ${l.transform}`,
    `status:     ${paint(STATUS_COLORS[l.status] ?? "", l.status)}${l.message ? ` — ${l.message}` : ""}`,
    `progress:   ${l.stats.rowsDone}/${l.sourceRows} rows · ${l.doneBatchIds.length}/${l.totalBatches} batches · ${view.progressPct}%`,
    `throughput: ${view.throughputRowsPerSec ?? "—"} rows/s measured · ETA ${view.etaSec ?? "—"}s`,
    `failed:     ${Object.keys(l.failedBatches).length} batch(es) · errors ${l.stats.errors}`,
    `skipped:    ${l.skippedCompleted} batch(es) skipped on resume (zero-rework counter)`,
    `throttle:   ${l.throttleRowsPerSec} rows/s · started ${l.stats.startedAt} · updated ${l.stats.updatedAt}`,
    `source:     ${l.source} (sha256 ${l.sourceHash.slice(0, 16)}…)`,
    `output:     ${l.output}`,
  ];
  if (Object.keys(l.failedBatches).length > 0) {
    out.push("failed batches:");
    for (const id of Object.keys(l.failedBatches).sort((a, b) => Number(a) - Number(b))) {
      const fb = l.failedBatches[id];
      out.push(`  batch ${id} ×${fb.attempts} — ${truncate(fb.error, 88)}`);
    }
  }
  return out;
}

// ── verify ───────────────────────────────────────────────────────────────────

export function verifyLines(r: VerifyReport): string[] {
  const head = r.ok ? paint(GREEN, "✓ verify PASSED") : paint(RED, "✗ verify FAILED");
  const out: string[] = [
    `${paint(BOLD, "BackfillKit verify")} v${r.meta.version} — run ${r.meta.runId} (${r.meta.defName})`,
    `${head} · source ${r.rowCountDiff.source} rows · output ${r.rowCountDiff.output} rows`,
  ];
  for (const inv of r.invariants) {
    const mark = inv.skipped ? paint(DIM, "skip") : inv.ok ? paint(GREEN, "pass") : paint(RED, "FAIL");
    out.push(`  ${mark} ${inv.id} — ${truncate(inv.detail, 92)}`);
  }
  out.push(
    `re-diff: ${r.rediff.batches} batch(es) · ${r.rediff.rowsCompared} rows compared · ${r.rediff.mismatches} mismatch(es)`,
  );
  if (r.findings.length > 0) {
    out.push("");
    out.push(findingsTable(r.findings).join("\n"));
  }
  return out;
}

// ── compare ──────────────────────────────────────────────────────────────────

export function compareLines(r: CompareResult): string[] {
  const fmtDur = (s: number | null): string => (s === null ? "—" : `${s.toFixed(2)}s`);
  const fmtRate = (v: number | null): string => (v === null ? "—" : `${v.toFixed(1)} rows/s`);
  const rows: string[][] = [
    ["def", r.a.defName, r.b.defName],
    ["transform", r.a.transform, r.b.transform],
    ["source", r.a.source, r.b.source],
    ["status", paint(STATUS_COLORS[r.a.status] ?? "", r.a.status), paint(STATUS_COLORS[r.b.status] ?? "", r.b.status)],
    ["progress", `${r.a.progressPct}%`, `${r.b.progressPct}%`],
    ["rows done", String(r.a.rowsDone), String(r.b.rowsDone)],
    ["batches done/total", `${r.a.batchesDone}/${r.a.totalBatches}`, `${r.b.batchesDone}/${r.b.totalBatches}`],
    ["failed batches", String(r.a.failedBatchCount), String(r.b.failedBatchCount)],
    ["errors", String(r.a.errors), String(r.b.errors)],
    ["skipped-completed", String(r.a.skippedCompleted), String(r.b.skippedCompleted)],
    ["duration", fmtDur(r.a.durationSec), fmtDur(r.b.durationSec)],
    ["avg throughput", fmtRate(r.a.avgThroughputRowsPerSec), fmtRate(r.b.avgThroughputRowsPerSec)],
    ["peak throughput", fmtRate(r.a.peakThroughputRowsPerSec), fmtRate(r.b.peakThroughputRowsPerSec)],
  ];
  const sign = (n: number): string => (n > 0 ? `+${n}` : String(n));
  const dd = r.deltas;
  return [
    `${paint(BOLD, "BackfillKit compare")} v${r.meta.version} — ${r.a.runId} (A) vs ${r.b.runId} (B)`,
    `same def: ${r.sameDef ? "yes" : "no"} · same source: ${r.sameSource ? "yes" : "no"}`,
    "",
    ...table(["METRIC", "A", "B"], rows),
    "",
    `deltas (B − A): rows ${sign(dd.rowsDone)} · batches ${sign(dd.batchesDone)} · errors ${sign(dd.errors)}` +
      ` · skipped-completed ${sign(dd.skippedCompleted)}` +
      ` · duration ${dd.durationSec === null ? "—" : sign(dd.durationSec) + "s"}` +
      ` · avg throughput ${dd.avgThroughputRowsPerSec === null ? "—" : sign(dd.avgThroughputRowsPerSec) + " rows/s"}`,
    `batch sets: shared ${r.batchSet.shared} · only-in-A ${r.batchSet.onlyInA} · only-in-B ${r.batchSet.onlyInB}` +
      (r.batchSet.onlyInA > 0 ? ` (sample: ${r.batchSet.sampleOnlyInA.join(", ")})` : "") +
      (r.batchSet.onlyInB > 0 ? ` (sample: ${r.batchSet.sampleOnlyInB.join(", ")})` : ""),
    `note: ${r.note}`,
  ];
}

// ── markdown export ──────────────────────────────────────────────────────────

function mdCell(s: string): string {
  return s.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

export function registryToMarkdown(reg: RegistryReport): string {
  const L: string[] = [];
  L.push(`# BackfillKit report`);
  L.push("");
  L.push(`Generated by BackfillKit v${reg.meta.version} at ${reg.meta.generatedAt} · ${reg.stats.defs} definitions · ${reg.stats.runs} runs`);
  L.push("");
  L.push("## Backfill definitions");
  L.push("");
  L.push("| NAME | TRANSFORM | ROWS | BATCHES | THROTTLE | ETA (s) | WARNINGS |");
  L.push("| --- | --- | --- | --- | --- | --- | --- |");
  for (const d of reg.defs) {
    L.push(
      `| ${mdCell(d.defName)} | ${mdCell(d.transform)} | ${d.sourceRows} | ${d.totalBatches} × ${d.batchSize} | ${d.throttleRowsPerSec}/s | ${d.etaSec.toFixed(1)} | ${d.warnings.length} |`,
    );
  }
  L.push("");
  L.push("## Runs");
  L.push("");
  L.push("| RUN | DEF | STATUS | ROWS | BATCHES | FAILED | ERRORS | SKIPPED |");
  L.push("| --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const r of reg.runs) {
    L.push(
      `| ${mdCell(r.runId)} | ${mdCell(r.defName)} | ${r.status} | ${r.rowsDone}/${r.sourceRows} | ${r.batchesDone}/${r.totalBatches} | ${r.failedBatchCount} | ${r.errors} | ${r.skippedCompleted} |`,
    );
  }
  L.push("");
  L.push(`## Stats`);
  L.push("");
  L.push(`active runs ${reg.stats.activeRuns} · completed ${reg.stats.completedRuns} · failed ${reg.stats.failedRuns} · rows backfilled ${reg.stats.rowsDone}`);
  L.push("");
  return L.join("\n");
}

// ── CSV export ───────────────────────────────────────────────────────────────

function csvCell(v: string): string {
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function registryToCsv(reg: RegistryReport): string {
  const header = ["run_id", "def", "transform", "status", "rows_done", "source_rows", "batches_done", "total_batches", "failed_batches", "errors", "skipped_completed", "started_at", "updated_at"];
  const lines = [header.join(",")];
  for (const r of reg.runs) {
    lines.push(
      [
        r.runId,
        r.defName,
        r.transform,
        r.status,
        String(r.rowsDone),
        String(r.sourceRows),
        String(r.batchesDone),
        String(r.totalBatches),
        String(r.failedBatchCount),
        String(r.errors),
        String(r.skippedCompleted),
        r.startedAt,
        r.updatedAt,
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}
