/**
 * runner.ts — the checkpointed backfill runner.
 *
 * Semantics (mirrored by CLI and server — parity by construction):
 *  - batches are iterated in batchKey order; BEFORE executing a batch the
 *    ledger's doneBatchIds decide whether it is skipped (zero re-work);
 *  - after each successful batch the shard file is written and the ledger is
 *    fsync'd + atomically renamed, so a crash at ANY point resumes correctly;
 *  - transform errors record the batch in failedBatches and abort the run
 *    (--keep-going records every failing batch and continues instead);
 *  - throttle sleeps keep throughput at def.throttleRowsPerSec;
 *  - --stop-after-batches pauses after n batches (the crash-simulation lever);
 *  - pause/cancel are flags checked between batches (in-memory for the server
 *    runner, and re-read from the ledger file so a CLI `pause`/`cancel` from
 *    another process is honored too).
 *
 * Storage layout (all under <root>/data/):
 *   data/backfills/<runId>/ledger.json          the checkpoint ledger
 *   data/backfills/<runId>/shards/b-XXXXXX.jsonl one shard per completed batch
 *   data/out/<defName>/.dryrun-done              dry-run marker (B005)
 *   data/out/<def>/…users.jsonl                  final output (concat of shards)
 */
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { fingerprintSource, loadDef, loadRows, resolveRootPath, sliceBatch, sortByBatchKey, totalBatchesFor } from "./dataset";
import type { SourceFingerprint } from "./dataset";
import { getTransform } from "./transforms";
import type { BackfillDef, Ledger, LedgerView, RunSummary } from "./types";

// ── PATH RULE ────────────────────────────────────────────────────────────────
const ROOT = fileURLToPath(new URL("../..", import.meta.url)); // .../backfillkit/
export const DATA_DIR = join(ROOT, "data");
export const DATA_BACKFILLS = join(DATA_DIR, "backfills");
export const DATA_OUT = join(DATA_DIR, "out");

export function runDir(runId: string): string {
  if (!/^[a-z0-9][a-z0-9.-]*$/i.test(runId)) throw new Error(`invalid runId: ${runId}`);
  return join(DATA_BACKFILLS, runId);
}

export function dryRunMarkerRel(defName: string): string {
  return `data/out/${defName}/.dryrun-done`;
}

export function dryRunMarkerAbs(defName: string): string {
  return join(DATA_OUT, defName, ".dryrun-done");
}

export function hasDryRunMarker(defName: string): boolean {
  return existsSync(dryRunMarkerAbs(defName));
}

export function markDryRun(defName: string, samples: number): void {
  const abs = dryRunMarkerAbs(defName);
  mkdirSync(join(abs, ".."), { recursive: true });
  writeAtomic(abs, `${JSON.stringify({ defName, samples, at: new Date().toISOString() }, null, 2)}\n`);
}

/** Wipe data/backfills + data/out. NEVER touches fixtures. */
export function resetData(): { runs: number; outDirs: number } {
  const runs = existsSync(DATA_BACKFILLS) ? readdirSync(DATA_BACKFILLS).length : 0;
  const outDirs = existsSync(DATA_OUT) ? readdirSync(DATA_OUT).length : 0;
  rmSync(DATA_BACKFILLS, { recursive: true, force: true });
  rmSync(DATA_OUT, { recursive: true, force: true });
  return { runs, outDirs };
}

// ── fsync-ish durable write: tmp file → fsync → atomic rename ────────────────
function writeAtomic(path: string, body: string): void {
  const tmp = `${path}.tmp`;
  const fd = openSync(tmp, "w");
  try {
    writeFileSync(fd, body, "utf8");
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(tmp, path);
}

// ── Ledger CRUD ──────────────────────────────────────────────────────────────

let runSeq = 0;

export function newRunId(defName: string): string {
  runSeq += 1;
  const uniq = `${Date.now().toString(36)}${(process.pid % 46656).toString(36)}${runSeq.toString(36)}`;
  return `${defName}-${uniq}`;
}

export interface CreateRunOptions {
  stopAfterBatches?: number;
  keepGoing?: boolean;
}

export function createLedger(def: BackfillDef, defPathRel: string, fp: SourceFingerprint, opts: CreateRunOptions = {}, runId?: string): Ledger {
  const now = new Date().toISOString();
  const ledger: Ledger = {
    runId: runId ?? newRunId(def.name),
    defName: def.name,
    defPath: defPathRel,
    transform: def.transform,
    source: def.source,
    output: def.output,
    batchKey: def.batchKey,
    batchSize: def.batchSize,
    totalBatches: 1, // fixed up by executeRun once rows are loaded
    sourceRows: 0,
    throttleRowsPerSec: def.throttleRowsPerSec,
    sourceHash: fp.hash,
    status: "running",
    doneBatchIds: [],
    failedBatches: {},
    skippedCompleted: 0,
    keepGoing: opts.keepGoing === true ? true : undefined,
    stopAfterBatches: opts.stopAfterBatches,
    stats: { rowsDone: 0, errors: 0, startedAt: now, updatedAt: now, samples: [] },
  };
  return ledger;
}

export function saveLedger(ledger: Ledger): void {
  mkdirSync(runDir(ledger.runId), { recursive: true });
  writeAtomic(join(runDir(ledger.runId), "ledger.json"), `${JSON.stringify(ledger, null, 2)}\n`);
}

const STATUSES: readonly string[] = ["running", "paused", "completed", "cancelled", "failed"];

function parseLedger(raw: unknown): Ledger | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const l = raw as Record<string, unknown>;
  if (typeof l.runId !== "string" || typeof l.defName !== "string") return null;
  if (typeof l.status !== "string" || !STATUSES.includes(l.status)) return null;
  if (!Array.isArray(l.doneBatchIds)) return null;
  if (l.failedBatches === null || typeof l.failedBatches !== "object" || Array.isArray(l.failedBatches)) return null;
  const stats = (l.stats ?? {}) as Record<string, unknown>;
  const ledger = l as unknown as Ledger;
  // normalize the fields the runner relies on
  ledger.failedBatches = l.failedBatches as Ledger["failedBatches"];
  ledger.skippedCompleted = typeof l.skippedCompleted === "number" ? l.skippedCompleted : 0;
  ledger.stats = {
    rowsDone: typeof stats.rowsDone === "number" ? stats.rowsDone : 0,
    errors: typeof stats.errors === "number" ? stats.errors : 0,
    startedAt: typeof stats.startedAt === "string" ? stats.startedAt : new Date().toISOString(),
    updatedAt: typeof stats.updatedAt === "string" ? stats.updatedAt : new Date().toISOString(),
    samples: Array.isArray(stats.samples) ? (stats.samples as Ledger["stats"]["samples"]) : [],
  };
  return ledger;
}

export function loadLedger(runId: string): Ledger {
  const file = join(runDir(runId), "ledger.json");
  if (!existsSync(file)) throw new Error(`no such backfill run: ${runId} (looked for ${file})`);
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    throw new Error(`ledger for ${runId} is not valid JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
  const ledger = parseLedger(raw);
  if (!ledger) throw new Error(`ledger for ${runId} has an unrecognized shape`);
  return ledger;
}

/** All run ledgers on disk, newest first (by startedAt, then runId). */
export function listLedgers(): Ledger[] {
  if (!existsSync(DATA_BACKFILLS)) return [];
  const out: Ledger[] = [];
  for (const entry of readdirSync(DATA_BACKFILLS, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const file = join(DATA_BACKFILLS, entry.name, "ledger.json");
    if (!existsSync(file)) continue;
    try {
      const ledger = parseLedger(JSON.parse(readFileSync(file, "utf8")));
      if (ledger) out.push(ledger);
    } catch {
      // unreadable ledger — skip silently (a half-crashed run must not break listings)
    }
  }
  out.sort(
    (a, b) => (a.stats.startedAt < b.stats.startedAt ? 1 : a.stats.startedAt > b.stats.startedAt ? -1 : 0) || (a.runId < b.runId ? 1 : -1),
  );
  return out;
}

export function ledgerSummary(l: Ledger): RunSummary {
  return {
    runId: l.runId,
    defName: l.defName,
    transform: l.transform,
    status: l.status,
    rowsDone: l.stats.rowsDone,
    sourceRows: l.sourceRows,
    batchesDone: l.doneBatchIds.length,
    totalBatches: l.totalBatches,
    failedBatchCount: Object.keys(l.failedBatches).length,
    errors: l.stats.errors,
    skippedCompleted: l.skippedCompleted,
    startedAt: l.stats.startedAt,
    updatedAt: l.stats.updatedAt,
    endedAt: l.stats.endedAt,
    message: l.message,
  };
}

/** Ledger + derived live-progress fields (shared by CLI status and the UI poll). */
export function ledgerView(ledger: Ledger, nowMs: number = Date.now()): LedgerView {
  const batchesDone = ledger.doneBatchIds.length;
  const startedMs = Date.parse(ledger.stats.startedAt) || nowMs;
  const endedMs = ledger.stats.endedAt ? Date.parse(ledger.stats.endedAt) : nowMs;
  const elapsedSec = Math.max(0, (endedMs - startedMs) / 1000);
  const throughput = elapsedSec > 0 && ledger.stats.rowsDone > 0 ? ledger.stats.rowsDone / elapsedSec : null;
  const active = ledger.status === "running";
  const remaining = Math.max(0, ledger.sourceRows - ledger.stats.rowsDone);
  const etaSec =
    ledger.status === "completed"
      ? 0
      : throughput !== null && throughput > 0
        ? remaining / throughput
        : active
          ? remaining / Math.max(1, ledger.throttleRowsPerSec)
          : null;
  return {
    ledger,
    derived: {
      progressPct: ledger.sourceRows > 0 ? Math.min(100, Math.round((ledger.stats.rowsDone / ledger.sourceRows) * 100)) : 0,
      batchesDone,
      currentBatchId: active && batchesDone < ledger.totalBatches ? String(batchesDone) : null,
      elapsedSec: Math.round(elapsedSec * 100) / 100,
      throughputRowsPerSec: throughput !== null ? Math.round(throughput * 10) / 10 : null,
      etaSec: etaSec !== null ? Math.round(etaSec * 10) / 10 : null,
      active,
    },
  };
}

// ── pause / cancel requests ──────────────────────────────────────────────────

/**
 * Mark a run for pause. A RUNNING run gets the flag honored between batches by
 * its runner; PAUSED is a no-op; with force (a ledger whose runner is known to
 * be gone — the server uses this for runs it does not host) the run is marked
 * paused directly. The flag is written to the ledger file and re-read by the
 * runner between batches, so `pause` works across processes — honestly
 * documented in docs/DOCS.md: it is only *checked* between batches.
 */
export function requestPause(runId: string, force = false): Ledger {
  const ledger = loadLedger(runId);
  if (ledger.status === "paused") return ledger;
  if (ledger.status === "running" && !force) {
    ledger.pauseRequested = true;
    saveLedger(ledger);
    return ledger;
  }
  if (ledger.status === "running") {
    ledger.status = "paused";
    ledger.pauseRequested = undefined;
    ledger.message = "paused (forced — no live runner)";
    ledger.stats.endedAt = new Date().toISOString();
    ledger.stats.updatedAt = ledger.stats.endedAt;
    saveLedger(ledger);
    return ledger;
  }
  throw new Error(`cannot pause a run with status "${ledger.status}"`);
}

/**
 * Mark a run for cancellation. RUNNING → flag honored between batches (or
 * cancelled immediately with force); PAUSED/FAILED → cancelled immediately;
 * terminal statuses error.
 */
export function requestCancel(runId: string, force = false): Ledger {
  const ledger = loadLedger(runId);
  if (ledger.status === "running" && !force) {
    ledger.cancelRequested = true;
    saveLedger(ledger);
    return ledger;
  }
  if (ledger.status === "running" || ledger.status === "paused" || ledger.status === "failed") {
    const was = ledger.status;
    ledger.status = "cancelled";
    ledger.cancelRequested = undefined;
    ledger.pauseRequested = undefined;
    ledger.message = `cancelled (was ${was})`;
    ledger.stats.endedAt = new Date().toISOString();
    ledger.stats.updatedAt = ledger.stats.endedAt;
    saveLedger(ledger);
    return ledger;
  }
  throw new Error(`cannot cancel a run with status "${ledger.status}"`);
}

// ── the runner ───────────────────────────────────────────────────────────────

export interface RunControl {
  /** in-process stop request (server pause/cancel) — checked between batches */
  isStopRequested?(): "pause" | "cancel" | null;
}

export interface RunOptions {
  defInput: string;
  /** resume an existing run instead of creating a new one */
  resumeRunId?: string;
  /** reuse this runId for a NEW run (the server pre-creates the ledger so the HTTP response can carry it) */
  newRunId?: string;
  retryFailed?: boolean;
  stopAfterBatches?: number;
  keepGoing?: boolean;
  control?: RunControl;
  log?: (line: string) => void;
  nowMs?: () => number;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));

function shardPath(runId: string, batchId: number): string {
  return join(runDir(runId), "shards", `b-${String(batchId).padStart(6, "0")}.jsonl`);
}

/** Concat every completed shard (batch order) into the def's output file. */
function finalizeOutput(ledger: Ledger): void {
  const parts: string[] = [];
  for (let i = 0; i < ledger.totalBatches; i++) {
    const p = shardPath(ledger.runId, i);
    if (!existsSync(p)) continue;
    parts.push(readFileSync(p, "utf8").replace(/\r?\n$/, ""));
  }
  const outAbs = resolveRootPath(ledger.output);
  mkdirSync(join(outAbs, ".."), { recursive: true });
  writeAtomic(outAbs, parts.length > 0 ? `${parts.join("\n")}\n` : "");
}

/**
 * Execute (or resume) a backfill run. This is THE runner: the CLI `run`/
 * `resume` commands and POST /api/run + /api/runs/:id/resume all call it.
 * Returns the final ledger; the ledger on disk is the checkpoint of record.
 */
export async function executeRun(opts: RunOptions): Promise<Ledger> {
  const log = opts.log ?? (() => undefined);
  const now = opts.nowMs ?? (() => Date.now());
  const { def, relPath } = loadDef(opts.defInput);
  const spec = getTransform(def.transform);

  // ── load / create the ledger ───────────────────────────────────────────────
  let ledger: Ledger;
  let resuming = false;
  if (opts.resumeRunId !== undefined) {
    ledger = loadLedger(opts.resumeRunId);
    if (ledger.defName !== def.name) {
      throw new Error(`run ${ledger.runId} belongs to def "${ledger.defName}", not "${def.name}"`);
    }
    if (ledger.status === "completed") throw new Error(`run ${ledger.runId} is already completed — nothing to resume`);
    if (ledger.status === "running") {
      throw new Error(`run ${ledger.runId} is marked running — pause or cancel it first (a dead runner's ledger: cancel --force, then resume)`);
    }
    resuming = true;
    ledger.status = "running";
    ledger.keepGoing = ledger.keepGoing === true || opts.keepGoing === true ? true : undefined;
    if (opts.retryFailed === true) {
      const cleared = Object.keys(ledger.failedBatches).length;
      ledger.failedBatches = {};
      log(`retry-failed: cleared ${cleared} failed batch(es) — they will be attempted again`);
    }
    delete ledger.stopAfterBatches; // the crash-sim lever applies to the initial run only
    ledger.message = undefined;
  } else {
    ledger = createLedger(
      def,
      relPath,
      fingerprintSource(def.source),
      {
        stopAfterBatches: opts.stopAfterBatches,
        keepGoing: opts.keepGoing,
      },
      opts.newRunId,
    );
  }

  // ── load + sort the source ─────────────────────────────────────────────────
  let allRows: ReturnType<typeof loadRows>;
  let fp: ReturnType<typeof fingerprintSource>;
  try {
    allRows = sortByBatchKey(loadRows(def.source), def.batchKey);
    fp = fingerprintSource(def.source);
  } catch (err) {
    ledger.status = "failed";
    ledger.message = `source unreadable: ${err instanceof Error ? err.message : String(err)}`;
    ledger.stats.endedAt = new Date().toISOString();
    ledger.stats.updatedAt = ledger.stats.endedAt;
    saveLedger(ledger);
    throw err;
  }
  if (resuming && fp.hash !== ledger.sourceHash) {
    ledger.status = "failed";
    ledger.message = "stale checkpoint — source dataset changed since this run was planned (B003)";
    ledger.stats.endedAt = new Date().toISOString();
    ledger.stats.updatedAt = ledger.stats.endedAt;
    saveLedger(ledger);
    throw new Error(`run ${ledger.runId} is stale: source sha256 changed since it was planned (B003) — start a fresh run`);
  }
  ledger.sourceRows = allRows.length;
  ledger.totalBatches = totalBatchesFor(allRows.length, def.batchSize);
  ledger.sourceHash = fp.hash;
  ledger.transform = def.transform;
  ledger.throttleRowsPerSec = def.throttleRowsPerSec;
  ledger.batchSize = def.batchSize;

  const startedMs = now();
  if (resuming) {
    log(`resumed: skipped ${ledger.doneBatchIds.length} completed batches`);
  } else {
    log(
      `starting run ${ledger.runId} — ${ledger.sourceRows} rows · ${ledger.totalBatches} batches of ${ledger.batchSize} · ` +
        `throttle ${ledger.throttleRowsPerSec} rows/s · transform ${ledger.transform}`,
    );
  }
  ledger.stats.updatedAt = new Date().toISOString();
  saveLedger(ledger);

  const doneSet = new Set<string>(ledger.doneBatchIds);
  const stopAfter = resuming ? undefined : opts.stopAfterBatches;

  // ── the batch loop ─────────────────────────────────────────────────────────
  for (let i = 0; i < ledger.totalBatches; i++) {
    const batchId = String(i);

    if (doneSet.has(batchId)) {
      ledger.skippedCompleted += 1; // zero-rework proof
      continue;
    }

    // stop requests are checked between batches — from memory (server) and
    // re-read from the ledger file (cross-process CLI pause/cancel).
    let stop: "pause" | "cancel" | null = opts.control?.isStopRequested?.() ?? null;
    if (stop === null) {
      try {
        const disk = parseLedger(JSON.parse(readFileSync(join(runDir(ledger.runId), "ledger.json"), "utf8")));
        if (disk?.pauseRequested === true) stop = "pause";
        else if (disk?.cancelRequested === true) stop = "cancel";
      } catch {
        // unreadable ledger between batches — keep running
      }
    }
    if (stop !== null || (stopAfter !== undefined && ledger.doneBatchIds.length >= stopAfter)) {
      if (stop === "cancel") {
        ledger.status = "cancelled";
        ledger.cancelRequested = undefined;
        ledger.message = "cancelled by request (flags are checked between batches)";
      } else if (stop === "pause") {
        ledger.status = "paused";
        ledger.pauseRequested = undefined;
        ledger.message = "paused by request (flags are checked between batches)";
      } else {
        ledger.status = "paused";
        ledger.message = `paused after ${ledger.doneBatchIds.length} batches (stop-after-batches ${stopAfter} — crash simulation)`;
      }
      ledger.stats.updatedAt = new Date().toISOString();
      ledger.stats.endedAt = ledger.stats.updatedAt;
      saveLedger(ledger);
      log(
        stop === "cancel"
          ? `cancelled — ${ledger.doneBatchIds.length}/${ledger.totalBatches} batches done, ${ledger.stats.rowsDone} rows`
          : `paused — ${ledger.doneBatchIds.length}/${ledger.totalBatches} batches done, ${ledger.stats.rowsDone} rows` +
              (stop === null && stopAfter !== undefined ? ` (stop-after-batches ${stopAfter})` : ""),
      );
      return ledger;
    }

    const batchRows = sliceBatch(allRows, i, def.batchSize);
    const batchStart = now();
    try {
      const outRows = batchRows.map((row) => spec.apply(row));
      // durable per-batch shard — the unit of zero-rework resume
      const shard = shardPath(ledger.runId, i);
      mkdirSync(join(shard, ".."), { recursive: true });
      writeAtomic(shard, `${outRows.map((r) => JSON.stringify(r)).join("\n")}\n`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const prev = ledger.failedBatches[batchId];
      ledger.failedBatches[batchId] = { attempts: (prev?.attempts ?? 0) + 1, error: message, at: new Date().toISOString() };
      ledger.stats.errors += 1;
      ledger.stats.updatedAt = new Date().toISOString();
      log(`batch ${i + 1}/${ledger.totalBatches} FAILED: ${message}`);
      if (ledger.keepGoing === true) {
        saveLedger(ledger);
        continue;
      }
      ledger.status = "failed";
      ledger.message = `batch ${batchId} failed: ${message}`;
      ledger.stats.endedAt = ledger.stats.updatedAt;
      saveLedger(ledger);
      log(`run failed — ${Object.keys(ledger.failedBatches).length} failed batch(es), ${ledger.stats.rowsDone}/${ledger.sourceRows} rows done`);
      return ledger;
    }

    doneSet.add(batchId);
    ledger.doneBatchIds = [...doneSet].sort((a, b) => Number(a) - Number(b));
    ledger.stats.rowsDone += batchRows.length;
    ledger.stats.samples.push({ t: now() - startedMs, rowsDone: ledger.stats.rowsDone });
    if (ledger.stats.samples.length > 200) ledger.stats.samples.splice(0, ledger.stats.samples.length - 200);
    ledger.stats.updatedAt = new Date().toISOString();
    saveLedger(ledger);

    // throttle: sleep so that batchRows / throttle seconds have elapsed in total
    const targetMs = (batchRows.length / Math.max(1, ledger.throttleRowsPerSec)) * 1000;
    const spentMs = now() - batchStart;
    if (targetMs > spentMs) await sleep(targetMs - spentMs);
    log(`batch ${i + 1}/${ledger.totalBatches} ok — ${batchRows.length} rows (total ${ledger.stats.rowsDone})`);
  }

  // ── final status ───────────────────────────────────────────────────────────
  ledger.stats.updatedAt = new Date().toISOString();
  ledger.stats.endedAt = ledger.stats.updatedAt;
  const failedCount = Object.keys(ledger.failedBatches).length;
  if (failedCount > 0) {
    ledger.status = "failed";
    ledger.message = `finished with ${failedCount} failed batch(es) (keep-going) — ${ledger.stats.rowsDone}/${ledger.sourceRows} rows`;
    log(
      `run failed (keep-going) — failed batches: ${Object.keys(ledger.failedBatches)
        .sort((a, b) => Number(a) - Number(b))
        .join(", ")}`,
    );
  } else {
    finalizeOutput(ledger);
    ledger.status = "completed";
    ledger.message = `completed — ${ledger.stats.rowsDone} rows written to ${ledger.output}`;
    log(`completed — ${ledger.stats.rowsDone} rows → ${ledger.output}`);
  }
  saveLedger(ledger);
  return ledger;
}
