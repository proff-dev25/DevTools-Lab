import { Command, CommanderError } from "commander";
import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  compareRuns,
  dryRun,
  executeRun,
  hasDryRunMarker,
  ledgerSummary,
  listLedgers,
  loadDef,
  loadLedger,
  markDryRun,
  planDef,
  requestCancel,
  requestPause,
  resetData,
  verifyRun,
} from "../engine/index";
import {
  compareLines,
  dryRunLines,
  findingsTable,
  getVersion,
  ledgerDetailLines,
  planLines,
  runsTable,
  verifyLines,
} from "../engine/reporter";
import { severityRank } from "../engine/types";
import type { Finding, Ledger, RunStatus } from "../engine/types";

class UsageError extends Error {}

function failUsage(message: string): never {
  throw new UsageError(message);
}

/**
 * PATH RULE (hard requirement): every path BackfillKit resolves — def paths,
 * outputs, the data dir — is anchored to the package root via import.meta.url,
 * NEVER process.cwd(), so the CLI behaves identically no matter where it is
 * invoked from. Relative arguments resolve against the BackfillKit package
 * directory; absolute paths are honored as-is.
 */
const PACKAGE_ROOT = fileURLToPath(new URL("../..", import.meta.url));

function resolveUserPath(input: string): string {
  return resolve(PACKAGE_ROOT, input);
}

function resolveDefArg(input: string): string {
  const abs = resolveUserPath(input);
  if (existsSync(abs)) {
    if (!statSync(abs).isFile()) failUsage(`definition target is not a file: ${input}`);
    return abs;
  }
  // not a path — let the engine resolve it as a def name (also validates)
  return input;
}

function mustLoadDef(input: string): { name: string } {
  try {
    return loadDef(resolveDefArg(input)).def;
  } catch (err) {
    failUsage(err instanceof Error ? err.message : String(err));
  }
}

function mustLoadLedger(runId: string): Ledger {
  try {
    return loadLedger(runId);
  } catch (err) {
    failUsage(err instanceof Error ? err.message : String(err));
  }
}

function printFindings(findings: Finding[]): void {
  if (findings.length === 0) return;
  console.log("");
  console.log("Findings");
  console.log(findingsTable(findings).join("\n"));
}

/** CLI per-batch progress log. */
function runLog(line: string): void {
  console.log(`  ${line}`);
}

const EXIT_FAILED: RunStatus[] = ["failed"];

/**
 * Golden outcome of the bundled fixture. The demo command verifies these exact
 * numbers so engine regressions surface immediately; README + docs state them.
 * (Computed from fixtures/demo-dataset — see fixtures/demo-dataset/README.md.)
 */
const GOLDEN = {
  sourceRows: 4000,
  totalBatches: 16, // batchSize 250
  planWarnings: 0,
  dryRunSamplesRequested: 20,
  dryRunBatchesSampled: 16,
  dryRunChangedRows: 250,
  crashSimBatches: 5,
  crashSimRowsDone: 1250,
  resumeSkipped: 5,
  goodRowsDone: 4000,
  explodeFailedBatchIds: ["9", "19", "29", "39"],
};

const VERSION = getVersion();

const program = new Command();

program
  .name("backfillkit")
  .description(
    "The 40-million-row UPDATE nobody taught you to run safely — plans a data backfill as batches, dry-runs it with before/after diffs, runs it checkpointed/throttled (a crash resumes with zero re-written batches), shows live progress, and verifies invariants after.",
  )
  .version(VERSION, "-V, --version", "output the version number")
  .exitOverride();

program.addHelpText(
  "after",
  `
Examples:
  $ backfillkit plan fixtures/demo-dataset/backfills/normalize-emails.backfill.json
  $ backfillkit plan normalize-emails
  $ backfillkit dry-run normalize-emails --samples 20
  $ backfillkit run normalize-emails --i-am-sure --stop-after-batches 5   # crash simulation
  $ backfillkit status
  $ backfillkit resume <runId>
  $ backfillkit pause <runId> | cancel <runId>
  $ backfillkit verify <runId>
  $ backfillkit compare backfill-<id-a> backfill-<id-b>     # side-by-side two runs (throughput, rework, batch sets)
  $ backfillkit demo

Exit codes:
  0  ok (plan/dry-run clean, run completed/paused/cancelled, demo ran)
  1  failed run, verify failure, or dry-run gate (critical/high finding)
  2  usage error (bad def, bad runId, missing --i-am-sure, bad flag)
`,
);

program
  .command("plan")
  .description("plan a backfill: batches, ETA, invariants and plan-time warnings (B003 stale checkpoint, B004 unsafe throttle)")
  .argument("[defPath]", "backfill definition (name or *.backfill.json path)", "normalize-emails")
  .action((defPath: string) => {
    const def = mustLoadDef(defPath);
    const plan = planDef(def.name);
    for (const line of planLines(plan)) console.log(line);
    console.log("");
    if (plan.warnings.length === 0) {
      console.log("warnings: none");
    } else {
      console.log("Warnings");
      console.log(findingsTable(plan.warnings).join("\n"));
    }
  });

program
  .command("dry-run")
  .description("apply the transform to evenly-spaced sample batches in memory; before/after diffs + invariants on samples; zero writes")
  .argument("[defPath]", "backfill definition (name or *.backfill.json path)", "normalize-emails")
  .option("--samples <n>", "how many evenly-spaced batches to sample", "20")
  .option("--json", "print the full DryRunResult JSON instead of the human report")
  .action((defPath: string, opts: { samples?: string; json?: boolean }) => {
    const def = mustLoadDef(defPath);
    const samples = parseSamples(opts.samples);
    const result = dryRun(def.name, { samples });
    if (opts.json) {
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    } else {
      for (const line of dryRunLines(result)) console.log(line);
      printFindings(result.findings);
    }
    // dry-run creates the B005 marker only after a successful computation
    markDryRun(def.name, samples);
    console.log(`\ndry-run marker written: data/out/${def.name}/.dryrun-done — 'run' is now allowed with --i-am-sure`);
    const worst = Math.min(...result.findings.map((f) => severityRank(f.severity)), 99);
    if (worst <= severityRank("high")) {
      console.error(`✗ dry-run gate failed: ${result.findings.length} finding(s) at severity >= high`);
      process.exitCode = 1;
      return;
    }
    console.log("✓ dry-run gate passed (no critical/high findings)");
  });

function parseSamples(raw: string | undefined): number {
  const n = Number(raw ?? "20");
  if (!Number.isInteger(n) || n < 1 || n > 10000) {
    failUsage(`invalid --samples "${raw ?? ""}" (use an integer between 1 and 10000)`);
  }
  return n;
}

program
  .command("run")
  .description("execute the backfill checkpointed + throttled; refuses without a prior dry-run (B005) and without --i-am-sure")
  .argument("[defPath]", "backfill definition (name or *.backfill.json path)", "normalize-emails")
  .option("--i-am-sure", "required acknowledgment that the backfill writes data", false)
  .option("--stop-after-batches <n>", "pause after n batches — the crash-simulation lever")
  .option("--keep-going", "record every failing batch and continue instead of aborting at the first failure", false)
  .action(async (defPath: string, opts: { iAmSure?: boolean; stopAfterBatches?: string; keepGoing?: boolean }) => {
    const def = mustLoadDef(defPath);
    if (opts.iAmSure !== true) {
      console.error("✗ refusing to run a backfill without --i-am-sure (it writes data — that is the whole point)");
      process.exitCode = 2;
      return;
    }
    const stopAfter = parseStopAfter(opts.stopAfterBatches);
    if (!hasDryRunMarker(def.name)) {
      // B005 (medium): documented flow is plan → dry-run → run
      const b005: Finding = {
        id: `B005:${def.name}`,
        code: "B005",
        severity: "medium",
        title: "No dry-run before run",
        detail:
          "no dry-run marker for this def (data/out/<name>/.dryrun-done). The documented flow is plan → dry-run → run; " +
          "skipping the dry-run means the first time your transform touches real rows is also the first time it can destroy them.",
        evidence: `missing marker: data/out/${def.name}/.dryrun-done`,
        fix: `Run \`backfillkit dry-run ${def.name}\` first, then re-run with --i-am-sure.`,
        docsAnchor: "#b005-no-dry-run-before-run",
      };
      printFindings([b005]);
      console.error("\n✗ run refused — dry-run first (creates data/out/" + def.name + "/.dryrun-done), then re-run with --i-am-sure");
      process.exitCode = 1;
      return;
    }
    let final: Ledger;
    try {
      final = await executeRun({
        defInput: def.name,
        stopAfterBatches: stopAfter,
        keepGoing: opts.keepGoing === true,
        log: runLog,
      });
    } catch (err) {
      console.error(`backfillkit: ${err instanceof Error ? err.message : String(err)}`);
      process.exitCode = 1;
      return;
    }
    console.log("");
    for (const line of ledgerDetailLines(final)) console.log(line);
    if (EXIT_FAILED.includes(final.status)) {
      process.exitCode = 1;
    }
  });

function parseStopAfter(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) failUsage(`invalid --stop-after-batches "${raw}" (use a positive integer)`);
  return n;
}

program
  .command("status")
  .description("list all runs (or one run's ledger detail)")
  .argument("[runId]", "show this run's full ledger detail instead of the list")
  .action((runId: string | undefined) => {
    if (runId === undefined) {
      const runs = listLedgers().map(ledgerSummary);
      if (runs.length === 0) {
        console.log("no backfill runs yet — start one with `backfillkit run <def> --i-am-sure`");
        return;
      }
      console.log(runsTable(runs).join("\n"));
      return;
    }
    const ledger = mustLoadLedger(runId);
    for (const line of ledgerDetailLines(ledger)) console.log(line);
  });

program
  .command("resume")
  .description("continue a paused/failed run; skips every completed batch (zero re-work) — the ledger's doneBatchIds decide")
  .argument("<runId>", "run id (see `backfillkit status`)")
  .option("--retry-failed", "clear failedBatches first so failing batches are attempted again", false)
  .option("--keep-going", "record every failing batch and continue instead of aborting at the first failure", false)
  .action(async (runId: string, opts: { retryFailed?: boolean; keepGoing?: boolean }) => {
    const ledger = mustLoadLedger(runId);
    try {
      const final = await executeRun({
        defInput: ledger.defPath,
        resumeRunId: ledger.runId,
        retryFailed: opts.retryFailed === true,
        keepGoing: opts.keepGoing === true,
        log: runLog,
      });
      console.log("");
      for (const line of ledgerDetailLines(final)) console.log(line);
      if (EXIT_FAILED.includes(final.status)) {
        process.exitCode = 1;
      }
    } catch (err) {
      console.error(`backfillkit: ${err instanceof Error ? err.message : String(err)}`);
      process.exitCode = 1;
    }
  });

program
  .command("pause")
  .description("mark a run for pause — the runner honors the flag between batches (cross-process via the ledger file)")
  .argument("<runId>", "run id (see `backfillkit status`)")
  .action((runId: string) => {
    const ledger = mustLoadLedger(runId);
    try {
      const updated = requestPause(ledger.runId);
      console.log(
        updated.status === "paused" && updated.pauseRequested !== true
          ? `run ${runId} is paused (${updated.doneBatchIds.length}/${updated.totalBatches} batches done)`
          : `run ${runId} marked for pause — the runner checks the flag between batches (pause is only *checked* between batches)`,
      );
    } catch (err) {
      failUsage(err instanceof Error ? err.message : String(err));
    }
  });

program
  .command("cancel")
  .description("cancel a run — running runs get a flag honored between batches; --force marks the ledger cancelled immediately")
  .argument("<runId>", "run id (see `backfillkit status`)")
  .option("--force", "mark the ledger cancelled immediately (for ledgers whose runner is gone)", false)
  .action((runId: string, opts: { force?: boolean }) => {
    const ledger = mustLoadLedger(runId);
    try {
      const updated = requestCancel(ledger.runId, opts.force === true);
      console.log(
        updated.status === "cancelled"
          ? `run ${runId} cancelled (${updated.doneBatchIds.length}/${updated.totalBatches} batches were done)`
          : `run ${runId} marked for cancellation — the runner checks the flag between batches (use --force for a ledger whose runner is gone)`,
      );
    } catch (err) {
      failUsage(err instanceof Error ? err.message : String(err));
    }
  });

program
  .command("verify")
  .description("verify a COMPLETED run: all invariants over the FULL output + row-count diff + sample re-diff (exit 1 on fail)")
  .argument("<runId>", "run id (see `backfillkit status`)")
  .action((runId: string) => {
    const ledger = mustLoadLedger(runId);
    if (ledger.status !== "completed") {
      failUsage(`run ${runId} has status "${ledger.status}" — verify is defined for completed runs only (finish or resume the run first)`);
    }
    let report;
    try {
      report = verifyRun(ledger.runId);
    } catch (err) {
      console.error(`backfillkit: ${err instanceof Error ? err.message : String(err)}`);
      process.exitCode = 1;
      return;
    }
    for (const line of verifyLines(report)) console.log(line);
    if (!report.ok) {
      process.exitCode = 1;
    }
  });

program
  .command("compare")
  .description(
    "side-by-side two runs — ledger stats, sample-derived avg/peak throughput, B − A deltas and the doneBatchIds set diff (informational, always exits 0)",
  )
  .argument("<a>", "run id A (see `backfillkit status`)")
  .argument("<b>", "run id B (see `backfillkit status`)")
  .option("--json", "print the full CompareResult JSON instead of the human table", false)
  .action((a: string, b: string, opts: { json?: boolean }) => {
    // unknown ids → failUsage (exit 2), same surface as `status <runId>`
    mustLoadLedger(a);
    mustLoadLedger(b);
    const result = compareRuns(a, b, VERSION);
    if (opts.json) {
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      return;
    }
    for (const line of compareLines(result)) console.log(line);
  });

program
  .command("demo")
  .description("plan → dry-run → crash-sim run → resume → verify → explode-demo, verifying the golden numbers (always exits 0)")
  .action(async () => {
    try {
      await runDemo();
    } catch (err) {
      console.error(`demo fixture missing or unreadable: ${err instanceof Error ? err.message : String(err)}`);
      return; // exit 0 — always
    }
    // exit 0 always — the demo is a human smoke test, not a gate
  });

/** Deterministic demo log — never print runIds or wall-clock timestamps. */
function demoLog(line: string): void {
  if (line.startsWith("starting run ")) return; // contains the (nondeterministic) runId
  console.log(`  ${line}`);
}

async function runDemo(): Promise<void> {
  const DEF = "fixtures/demo-dataset/backfills";
  console.log("BackfillKit demo — plan → dry-run → crash-sim → resume → verify → explode-demo");
  console.log("(writes only under data/ — the demo workspace is reset first)");
  console.log("");

  // 0. deterministic workspace
  resetData();
  console.log("0. reset data/ (runs + outputs) — nothing outside data/ is ever written");

  // 1. plan
  console.log("");
  console.log("1. plan normalize-emails");
  const plan = planDef(`${DEF}/normalize-emails.backfill.json`);
  for (const line of planLines(plan)) console.log(`  ${line}`);
  console.log(`  warnings: ${plan.warnings.length}`);

  // 2. dry-run
  console.log("");
  console.log("2. dry-run normalize-emails (samples 20)");
  const dry = dryRun(`${DEF}/normalize-emails.backfill.json`, { samples: GOLDEN.dryRunSamplesRequested });
  console.log(`  batches sampled: ${dry.batchesSampled}/${dry.batchesTotal} (${dry.samplesRequested} requested)`);
  console.log(`  rows sampled:    ${dry.rowsSampled}`);
  console.log(`  changed rows:    ${dry.changedRows}`);
  console.log(`  transform errors: ${dry.transformErrors} · findings: ${dry.findings.length} · writes: ${dry.writes}`);
  for (const d of dry.diffs.slice(0, 2)) {
    console.log(`  batch ${d.batchId}: ${d.changedRows}/${d.rows} changed`);
    for (const s of d.samples.slice(0, 2)) {
      for (const c of s.changes) console.log(`    id ${s.id} · ${c.field}: "${c.before}" → "${c.after}"`);
    }
  }
  markDryRun(plan.defName, dry.samplesRequested);

  // 3. crash simulation
  console.log("");
  console.log(`3. run normalize-emails --i-am-sure --stop-after-batches ${GOLDEN.crashSimBatches}  (crash simulation)`);
  const paused = await executeRun({
    defInput: `${DEF}/normalize-emails.backfill.json`,
    stopAfterBatches: GOLDEN.crashSimBatches,
    log: demoLog,
  });
  console.log(`  status: ${paused.status} · batches done: ${paused.doneBatchIds.length} · rows: ${paused.stats.rowsDone}`);

  // 4. resume — the zero-rework proof
  console.log("");
  console.log("4. resume <runId>  (must skip every completed batch — zero re-work)");
  const done = await executeRun({
    defInput: `${DEF}/normalize-emails.backfill.json`,
    resumeRunId: paused.runId,
    log: demoLog,
  });
  console.log(`  status: ${done.status} · rows: ${done.stats.rowsDone} · skipped-completed counter: ${done.skippedCompleted}`);

  // 5. verify
  console.log("");
  console.log("5. verify <runId>  (all invariants over the FULL output + row-count diff + sample re-diff)");
  const report = verifyRun(done.runId);
  console.log(`  ok: ${report.ok} · source ${report.rowCountDiff.source} rows · output ${report.rowCountDiff.output} rows`);
  for (const inv of report.invariants) console.log(`  ${inv.skipped ? "skip" : inv.ok ? "pass" : "FAIL"} ${inv.id} — ${inv.detail}`);
  console.log(`  re-diff: ${report.rediff.batches} batches · ${report.rediff.rowsCompared} rows · ${report.rediff.mismatches} mismatches`);

  // 6. explode-demo — the planted fault, error handling + deterministic retry
  console.log("");
  console.log("6. explode-demo (planted fault): dry-run(40) → run --keep-going → resume --retry-failed");
  const dryX = dryRun(`${DEF}/explode-demo.backfill.json`, { samples: 40 });
  console.log(`  dry-run: transform errors ${dryX.transformErrors} · findings: ${dryX.findings.map((f) => f.code).join(" + ") || "none"}`);
  markDryRun("explode-demo", 40);
  const x1 = await executeRun({ defInput: `${DEF}/explode-demo.backfill.json`, keepGoing: true, log: demoLog });
  const x1Ids = Object.keys(x1.failedBatches).sort((a, b) => Number(a) - Number(b));
  console.log(`  run --keep-going: status ${x1.status} · rows ${x1.stats.rowsDone} · failed batches: ${x1Ids.join(", ")}`);
  const x2 = await executeRun({
    defInput: `${DEF}/explode-demo.backfill.json`,
    resumeRunId: x1.runId,
    retryFailed: true,
    log: demoLog,
  });
  const x2Ids = Object.keys(x2.failedBatches).sort((a, b) => Number(a) - Number(b));
  console.log(`  resume --retry-failed: status ${x2.status} · failed batches: ${x2Ids.join(", ")} (the same rows fail deterministically)`);

  // golden verification
  const x1Order = (arr: string[]): string => arr.join(",");
  const checks: Array<[string, boolean, string]> = [
    ["sourceRows", plan.sourceRows === GOLDEN.sourceRows, `${plan.sourceRows} (expected ${GOLDEN.sourceRows})`],
    ["totalBatches (batchSize 250)", plan.totalBatches === GOLDEN.totalBatches, `${plan.totalBatches} (expected ${GOLDEN.totalBatches})`],
    ["plan warnings", plan.warnings.length === GOLDEN.planWarnings, `${plan.warnings.length} (expected ${GOLDEN.planWarnings})`],
    [
      `dry-run samples=${GOLDEN.dryRunSamplesRequested}`,
      dry.samplesRequested === GOLDEN.dryRunSamplesRequested &&
        dry.batchesSampled === GOLDEN.dryRunBatchesSampled &&
        dry.changedRows === GOLDEN.dryRunChangedRows,
      `${dry.batchesSampled} batches · ${dry.changedRows} changed rows (expected ${GOLDEN.dryRunBatchesSampled} · ${GOLDEN.dryRunChangedRows})`,
    ],
    [
      `crash-sim stop-after ${GOLDEN.crashSimBatches}`,
      paused.status === "paused" && paused.doneBatchIds.length === GOLDEN.crashSimBatches && paused.stats.rowsDone === GOLDEN.crashSimRowsDone,
      `${paused.status} · ${paused.doneBatchIds.length} batches · ${paused.stats.rowsDone} rows (expected paused · ${GOLDEN.crashSimBatches} · ${GOLDEN.crashSimRowsDone})`,
    ],
    [
      "resume skips completed batches",
      done.skippedCompleted === GOLDEN.resumeSkipped,
      `skipped ${done.skippedCompleted} (expected ${GOLDEN.resumeSkipped})`,
    ],
    [
      "good run completed",
      done.status === "completed" && done.stats.rowsDone === GOLDEN.goodRowsDone,
      `${done.status} · ${done.stats.rowsDone} rows (expected completed · ${GOLDEN.goodRowsDone})`,
    ],
    [
      "verify invariants pass",
      report.ok && report.invariants.every((i) => i.ok),
      `${report.invariants.map((i) => `${i.id}:${i.ok ? "✓" : "✗"}`).join(" ")}`,
    ],
    [
      "explode-demo failed batches",
      x1.status === "failed" && x1Order(x1Ids) === x1Order(GOLDEN.explodeFailedBatchIds),
      `[${x1Order(x1Ids)}] (expected [${x1Order(GOLDEN.explodeFailedBatchIds)}])`,
    ],
    [
      "retry-failed re-fails the same batches",
      x2.status === "failed" && x1Order(x2Ids) === x1Order(GOLDEN.explodeFailedBatchIds),
      `[${x1Order(x2Ids)}] (expected [${x1Order(GOLDEN.explodeFailedBatchIds)}])`,
    ],
  ];
  console.log("");
  console.log("Golden verification (fixtures/demo-dataset):");
  let allOk = true;
  for (const [name, ok, actual] of checks) {
    allOk = allOk && ok;
    console.log(`  ${ok ? "✓" : "✗"} ${name}: ${actual}`);
  }
  console.log(allOk ? "\n✓ golden outcome verified — README and docs match reality" : "\n✗ golden MISMATCH — update GOLDEN in src/cli/index.ts, README and docs");
  // exit 0 always — the demo is a human smoke test, not a gate
}

async function main(): Promise<void> {
  try {
    await program.parseAsync(process.argv);
  } catch (err) {
    if (err instanceof CommanderError) {
      process.exitCode = err.code === "commander.helpDisplayed" || err.code === "commander.version" ? 0 : 2;
      return;
    }
    const message = err instanceof UsageError ? err.message : err instanceof Error ? err.message : String(err);
    console.error(`backfillkit: ${message}`);
    process.exitCode = 2;
  }
}

void main();
