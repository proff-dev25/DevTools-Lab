/**
 * planner.ts — turns a backfill definition into a deterministic plan card.
 * Reads the source dataset, batches it, computes ETA, and raises the plan-time
 * findings (B003 stale checkpoint, B004 unsafe throttle). Never writes.
 */
import { fingerprintSource, loadDef, loadRows, resolveRootPath, sortByBatchKey, totalBatchesFor } from "./dataset";
import { listLedgers } from "./runner";
import { b003StaleCheckpoint, b004UnsafeThrottle, sortFindings } from "./rules";
import type { Finding, Ledger, PlanResult } from "./types";

/** Safe throttle ceiling — B004 fires above this. */
export const SAFE_THROTTLE_MAX = 5000;

/**
 * Ledgers whose recorded source hash no longer matches the current source.
 * `hashMismatch` is the B003 signal; a matching hash is never stale even if
 * the mtime moved (rewriting identical content does not invalidate checkpoints).
 */
export function findStaleLedgers(defName: string, currentHash: string, ledgers: Ledger[]): { runId: string; recordedHash: string }[] {
  return ledgers
    .filter((l) => l.defName === defName && l.sourceHash !== currentHash)
    .map((l) => ({ runId: l.runId, recordedHash: l.sourceHash }));
}

/**
 * Plan a backfill by def name or path. Pure read: loads the def + the source
 * dataset, checks existing ledgers for staleness, returns the plan card.
 */
export function planDef(defInput: string): PlanResult {
  const { def } = loadDef(defInput);
  const rows = sortByBatchKey(loadRows(def.source), def.batchKey);
  const fp = fingerprintSource(def.source);
  const totalBatches = totalBatchesFor(rows.length, def.batchSize);

  const warnings: Finding[] = [];
  let staleLedgers: { runId: string; recordedHash: string }[] = [];
  try {
    staleLedgers = findStaleLedgers(def.name, fp.hash, listLedgers());
  } catch {
    staleLedgers = []; // unreadable ledger dir must not break planning
  }
  if (staleLedgers.length > 0) warnings.push(b003StaleCheckpoint(def.name, staleLedgers, fp.hash));
  if (def.throttleRowsPerSec > SAFE_THROTTLE_MAX) warnings.push(b004UnsafeThrottle(def.name, def.throttleRowsPerSec));

  return {
    defName: def.name,
    description: def.description,
    transform: def.transform,
    source: def.source,
    output: def.output,
    sourceAbs: resolveRootPath(def.source),
    sourceHash: fp.hash,
    sourceMtimeMs: fp.mtimeMs,
    sourceRows: rows.length,
    batchKey: def.batchKey,
    batchSize: def.batchSize,
    totalBatches,
    throttleRowsPerSec: def.throttleRowsPerSec,
    etaSec: rows.length / def.throttleRowsPerSec,
    checks: def.invariants,
    warnings: sortFindings(warnings),
  };
}
