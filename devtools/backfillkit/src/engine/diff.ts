/**
 * diff.ts — before/after row diffs for the dry-run, and the evenly-spaced
 * sample-batch selector. Pure functions over rows; no I/O.
 */
import { sliceBatch } from "./dataset";
import { getTransform } from "./transforms";
import type { BatchDiff, FieldChange, Row, RowDiffSample } from "./types";

/** Stable stringify (sorted keys) so field order never changes equality. */
function stableStringify(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null) ?? "null";
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  const obj = v as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

/** Field-level changes between two rows (rendered as before → after). */
export function rowChanges(before: Row, after: Row): FieldChange[] {
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  const changes: FieldChange[] = [];
  for (const k of keys) {
    const b = stableStringify((before as unknown as Record<string, unknown>)[k]);
    const a = stableStringify((after as unknown as Record<string, unknown>)[k]);
    if (b !== a) changes.push({ field: k, before: b, after: a });
  }
  return changes;
}

/** Evenly-spaced batch ids: requested ≥ total → every batch; else round-robin spread (sorted, deduped). */
export function sampleBatchIds(totalBatches: number, requested: number): string[] {
  const total = Math.max(1, totalBatches);
  const n = Math.max(1, Math.min(Math.floor(requested), total));
  if (n >= total) {
    return Array.from({ length: total }, (_, i) => String(i));
  }
  const picked = new Set<number>();
  for (let i = 0; i < n; i++) {
    picked.add(Math.round((i * (total - 1)) / (n - 1)));
  }
  return [...picked].sort((a, b) => a - b).map(String);
}

export interface DiffBatchOutcome {
  batchId: string;
  rows: number;
  changedRows: number;
  error: string | null;
  samples: RowDiffSample[];
  outputRows: Row[];
}

/**
 * Apply the def's transform to one batch in memory and diff it.
 * Per-batch diffs keep the first `maxSamples` changed rows. When the transform
 * throws (planted faults), the batch is recorded with the error and no output.
 */
export function diffBatch(rows: Row[], batchId: number, batchSize: number, transformName: string, maxSamples = 5): DiffBatchOutcome {
  const spec = getTransform(transformName);
  const batchRows = sliceBatch(rows, batchId, batchSize);
  const samples: RowDiffSample[] = [];
  const outputRows: Row[] = [];
  let changedRows = 0;
  let error: string | null = null;
  try {
    for (const row of batchRows) {
      const after = spec.apply(row);
      const changes = rowChanges(row, after);
      if (changes.length > 0) {
        changedRows += 1;
        if (samples.length < maxSamples) samples.push({ id: String(row.id), changes });
      }
      outputRows.push(after);
    }
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  }
  return { batchId: String(batchId), rows: batchRows.length, changedRows, error, samples, outputRows };
}
