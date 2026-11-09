/**
 * verifier.ts — post-run verification.
 * Recomputes ALL invariants across the FULL output dataset, checks the row
 * count against the source, and re-diffs a few sample batches (transformed
 * source vs actual output rows must match field-for-field).
 * Deterministic: same ledger + same def ⇒ same report.
 */
import { loadDef, loadRows, sortByBatchKey, sliceBatch } from "./dataset";
import { evaluateInvariants } from "./invariants";
import { getVersion } from "./reporter";
import { loadLedger } from "./runner";
import { b002InvariantViolation, sortFindings } from "./rules";
import { getTransform } from "./transforms";
import type { VerifyReport } from "./types";

/**
 * Verify a COMPLETED run. Verifying a running/paused/failed/cancelled run is a
 * usage error — there is nothing meaningful to verify until the run finished.
 */
export function verifyRun(runId: string): VerifyReport {
  const ledger = loadLedger(runId);
  if (ledger.status !== "completed") {
    throw new Error(
      `run ${runId} has status "${ledger.status}" — verify is defined for completed runs only (finish or resume the run first)`,
    );
  }
  const { def } = loadDef(ledger.defPath);
  const sourceRows = sortByBatchKey(loadRows(def.source), def.batchKey);
  const outputRows = loadRows(def.output);

  const rowCountDiff = {
    source: sourceRows.length,
    output: outputRows.length,
    equal: sourceRows.length === outputRows.length,
  };

  const invariants = evaluateInvariants(def.invariants, {
    rows: outputRows,
    expectedCount: sourceRows.length,
    scope: "full",
  });

  // ── sample re-diff: transformed source must equal the actual output rows ──
  const spec = getTransform(def.transform);
  const outputById = new Map<string, Record<string, unknown>>();
  for (const r of outputRows) outputById.set(String(r.id), r as unknown as Record<string, unknown>);

  const rediffBatches = Math.min(3, ledger.totalBatches);
  const step = Math.max(1, Math.floor(ledger.totalBatches / rediffBatches));
  const batchIds: number[] = [];
  for (let b = 0; b < ledger.totalBatches && batchIds.length < rediffBatches; b += step) batchIds.push(b);

  let rowsCompared = 0;
  let mismatchCount = 0;
  const first: VerifyReport["rediff"]["first"] = [];
  for (const b of batchIds) {
    for (const src of sliceBatch(sourceRows, b, def.batchSize)) {
      rowsCompared += 1;
      const expected = spec.apply(src) as unknown as Record<string, unknown>;
      const actual = outputById.get(String(src.id));
      if (actual === undefined) {
        mismatchCount += 1;
        if (first.length < 5) first.push({ batchId: String(b), id: String(src.id), field: "(row)", expected: "present", actual: "missing" });
        continue;
      }
      const keys = [...new Set([...Object.keys(expected), ...Object.keys(actual)])];
      let rowSame = true;
      for (const k of keys) {
        const e = JSON.stringify(expected[k] ?? null);
        const a = JSON.stringify(actual[k] ?? null);
        if (e !== a) {
          rowSame = false;
          if (first.length < 5) first.push({ batchId: String(b), id: String(src.id), field: k, expected: e, actual: a });
        }
      }
      if (!rowSame) mismatchCount += 1;
    }
  }

  const findings = sortFindings(invariants.filter((inv) => !inv.ok).map((inv) => b002InvariantViolation(def.name, inv, "full")));
  if (!rowCountDiff.equal) {
    findings.push({
      id: `B002:${def.name}:INV-COUNT`,
      code: "B002",
      severity: "critical",
      title: "Invariant violation",
      detail: `output row count ${rowCountDiff.output} != source row count ${rowCountDiff.source} — rows were lost or duplicated by the backfill`,
      evidence: `source ${rowCountDiff.source} · output ${rowCountDiff.output}`,
      fix: "Re-run the backfill from a clean output directory; check the transform for row-dropping branches.",
      docsAnchor: "#b002-invariant-violation",
    });
  }
  if (mismatchCount > 0) {
    findings.push({
      id: `B002:${def.name}:REDIFF`,
      code: "B002",
      severity: "critical",
      title: "Invariant violation",
      detail: `sample re-diff found ${mismatchCount} output row(s) that do not match a fresh transform of their source rows (batches ${batchIds.join(", ")})`,
      evidence: mismatchesHint(first),
      fix: "The output no longer corresponds to source+transform. Re-run the backfill from scratch.",
      docsAnchor: "#b002-invariant-violation",
    });
  }

  const ok = invariants.every((i) => i.ok) && rowCountDiff.equal && mismatchCount === 0;
  return {
    meta: {
      tool: "backfillkit",
      version: getVersion(),
      generatedAt: new Date().toISOString(),
      runId: ledger.runId,
      defName: def.name,
      transform: def.transform,
    },
    ok,
    sourceRows: sourceRows.length,
    outputRows: outputRows.length,
    rowCountDiff,
    invariants,
    rediff: { batches: batchIds.length, rowsCompared, mismatches: mismatchCount, first },
    findings: sortFindings(findings),
  };
}

function mismatchesHint(first: VerifyReport["rediff"]["first"]): string {
  return first.length > 0
    ? first.map((m) => `batch ${m.batchId} id ${m.id} field ${m.field}: ${m.expected} → ${m.actual}`).join(" · ")
    : "no detail captured";
}
