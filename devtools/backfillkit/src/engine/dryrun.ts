/**
 * dryrun.ts — the dry-run: apply the transform to sampled batches in memory,
 * produce before/after diffs, evaluate invariants on the sampled output.
 * ZERO writes to the output dataset (the only file touched is the
 * data/out/<def>/.dryrun-done marker, written by the caller via markDryRun).
 */
import { fingerprintSource, loadDef, loadRows, sortByBatchKey, totalBatchesFor } from "./dataset";
import { diffBatch, sampleBatchIds } from "./diff";
import { evaluateInvariants } from "./invariants";
import { getVersion } from "./reporter";
import { b001TransformErrors, b002InvariantViolation, sortFindings } from "./rules";
import type { DryRunResult, Finding, Row } from "./types";
import type { TransformErrorRecord } from "./rules";

export interface DryRunOptions {
  samples?: number;
}

/**
 * Run the dry-run for a def. Deterministic: the sample selection, the diffs
 * and the findings only depend on the def + the source dataset.
 */
export function dryRun(defInput: string, options: DryRunOptions = {}): DryRunResult {
  const { def } = loadDef(defInput);
  const requested = Math.max(1, Math.floor(options.samples ?? 20));
  const rows = sortByBatchKey(loadRows(def.source), def.batchKey);
  fingerprintSource(def.source); // validates the source is readable; hash not needed here
  const batchesTotal = totalBatchesFor(rows.length, def.batchSize);
  const ids = sampleBatchIds(batchesTotal, requested);

  const diffs = ids.map((id) => diffBatch(rows, Number(id), def.batchSize, def.transform));
  const rowsSampled = diffs.reduce((acc, d) => acc + d.rows, 0);
  const changedRows = diffs.reduce((acc, d) => acc + d.changedRows, 0);

  const transformErrors: TransformErrorRecord[] = [];
  const sampledOutput: Row[] = [];
  for (const d of diffs) {
    if (d.error !== null) {
      // attribute the error to the batch's first row id for the evidence line
      const firstRowId = d.rows > 0 ? firstRowOf(rows, Number(d.batchId), def.batchSize) : "?";
      transformErrors.push({ batchId: d.batchId, rowId: firstRowId, message: d.error });
    }
    sampledOutput.push(...d.outputRows);
  }

  const invariants = evaluateInvariants(def.invariants, {
    rows: sampledOutput,
    expectedCount: rowsSampled,
    scope: "sample",
  });

  const findings: Finding[] = [];
  if (transformErrors.length > 0) findings.push(b001TransformErrors(def.name, def.transform, transformErrors));
  for (const inv of invariants) {
    if (!inv.ok) findings.push(b002InvariantViolation(def.name, inv, "sample"));
  }

  return {
    meta: {
      tool: "backfillkit",
      version: getVersion(),
      generatedAt: new Date().toISOString(),
      defName: def.name,
      transform: def.transform,
    },
    samplesRequested: requested,
    batchesTotal,
    batchesSampled: diffs.length,
    sampleBatchIds: ids,
    rowsSampled,
    changedRows,
    transformErrors: transformErrors.length,
    diffs: diffs.map((d) => ({ batchId: d.batchId, rows: d.rows, changedRows: d.changedRows, error: d.error, samples: d.samples })),
    invariants,
    findings: sortFindings(findings),
    writes: 0,
  };
}

function firstRowOf(rows: { id: unknown }[], batchId: number, batchSize: number): string {
  const start = batchId * batchSize;
  const row = rows[start];
  return row === undefined ? "?" : String(row.id);
}
