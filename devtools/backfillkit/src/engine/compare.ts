/**
 * compare.ts — side-by-side comparison of two run ledgers.
 *
 * Pure read-only analysis: loads both ledgers with `loadLedger` (unknown run
 * ids throw — the server maps that to an actionable 400, the CLI to a usage
 * error) and derives, per side:
 *  - durationSec  = (endedAt ?? stats.updatedAt) − stats.startedAt, when both
 *    parse, else null (a still-running ledger has no endedAt yet);
 *  - avgThroughputRowsPerSec from stats.samples first/last points
 *    (ΔrowsDone / Δt sec — samples are capped at 200 points by the runner);
 *  - peakThroughputRowsPerSec as the max instantaneous row-rate between
 *    consecutive sample points;
 *  - progressPct with the same formula as ledgerView;
 * plus a set difference over doneBatchIds (shared / only-in-A / only-in-B,
 * samples capped at 8 ids each) and an honest comparability note.
 */
import { getVersion } from "./reporter";
import { loadLedger } from "./runner";
import type { Ledger, SamplePoint } from "./types";

const SAMPLE_IDS_CAP = 8;

export interface CompareSide {
  runId: string;
  defName: string;
  transform: string;
  source: string;
  output: string;
  status: string;
  rowsDone: number;
  sourceRows: number;
  batchesDone: number;
  totalBatches: number;
  failedBatchCount: number;
  errors: number;
  skippedCompleted: number;
  startedAt: string;
  endedAt: string | null;
  durationSec: number | null;
  avgThroughputRowsPerSec: number | null;
  peakThroughputRowsPerSec: number | null;
  progressPct: number;
}

export interface CompareResult {
  meta: { tool: "backfillkit"; version: string; generatedAt: string };
  a: CompareSide;
  b: CompareSide;
  deltas: {
    rowsDone: number;
    batchesDone: number;
    errors: number;
    skippedCompleted: number;
    durationSec: number | null;
    avgThroughputRowsPerSec: number | null;
  };
  batchSet: { shared: number; onlyInA: number; onlyInB: number; sampleOnlyInA: string[]; sampleOnlyInB: string[] };
  sameDef: boolean;
  sameSource: boolean;
  note: string;
}

function round(v: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

/** (endedAt ?? updatedAt) − startedAt in seconds, when both parse; else null. */
function durationSecOf(ledger: Ledger): number | null {
  const startMs = Date.parse(ledger.stats.startedAt);
  const endRaw = ledger.stats.endedAt ?? ledger.stats.updatedAt;
  const endMs = Date.parse(endRaw);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return null;
  return round(Math.max(0, (endMs - startMs) / 1000), 2);
}

/** Average row-rate over the whole sampled window (first → last sample point). */
function avgThroughputOf(samples: SamplePoint[]): number | null {
  if (samples.length < 2) return null;
  const first = samples[0];
  const last = samples[samples.length - 1];
  const dtSec = (last.t - first.t) / 1000;
  if (!(dtSec > 0)) return null;
  const rate = (last.rowsDone - first.rowsDone) / dtSec;
  return Number.isFinite(rate) && rate >= 0 ? round(rate, 1) : null;
}

/** Max instantaneous row-rate between consecutive sample points. */
function peakThroughputOf(samples: SamplePoint[]): number | null {
  let peak: number | null = null;
  for (let i = 1; i < samples.length; i++) {
    const dtSec = (samples[i].t - samples[i - 1].t) / 1000;
    if (!(dtSec > 0)) continue;
    const rate = (samples[i].rowsDone - samples[i - 1].rowsDone) / dtSec;
    if (Number.isFinite(rate) && rate >= 0 && (peak === null || rate > peak)) peak = rate;
  }
  return peak === null ? null : round(peak, 1);
}

function sideOf(ledger: Ledger): CompareSide {
  const batchesDone = ledger.doneBatchIds.length;
  return {
    runId: ledger.runId,
    defName: ledger.defName,
    transform: ledger.transform,
    source: ledger.source,
    output: ledger.output,
    status: ledger.status,
    rowsDone: ledger.stats.rowsDone,
    sourceRows: ledger.sourceRows,
    batchesDone,
    totalBatches: ledger.totalBatches,
    failedBatchCount: Object.keys(ledger.failedBatches).length,
    errors: ledger.stats.errors,
    skippedCompleted: ledger.skippedCompleted,
    startedAt: ledger.stats.startedAt,
    endedAt: ledger.stats.endedAt ?? null,
    durationSec: durationSecOf(ledger),
    avgThroughputRowsPerSec: avgThroughputOf(ledger.stats.samples),
    peakThroughputRowsPerSec: peakThroughputOf(ledger.stats.samples),
    progressPct: ledger.sourceRows > 0 ? Math.min(100, Math.round((ledger.stats.rowsDone / ledger.sourceRows) * 100)) : 0,
  };
}

/** Sorted numeric sample of the ids in `set` that are NOT in `other`, capped. */
function sampleOnlyIn(set: Set<string>, other: Set<string>): { count: number; sample: string[] } {
  const only: string[] = [];
  for (const id of set) if (!other.has(id)) only.push(id);
  only.sort((x, y) => Number(x) - Number(y));
  return { count: only.length, sample: only.slice(0, SAMPLE_IDS_CAP) };
}

/**
 * Compare two runs side by side. Unknown run ids let `loadLedger` throw —
 * callers map that to their own error surface (server → 400, CLI → exit 2).
 */
export function compareRuns(a: string, b: string, version: string = getVersion()): CompareResult {
  const ledgerA = loadLedger(a);
  const ledgerB = loadLedger(b);
  const sideA = sideOf(ledgerA);
  const sideB = sideOf(ledgerB);

  const d = (x: number, y: number): number => y - x; // delta = B − A
  const deltas = {
    rowsDone: d(sideA.rowsDone, sideB.rowsDone),
    batchesDone: d(sideA.batchesDone, sideB.batchesDone),
    errors: d(sideA.errors, sideB.errors),
    skippedCompleted: d(sideA.skippedCompleted, sideB.skippedCompleted),
    durationSec:
      sideA.durationSec !== null && sideB.durationSec !== null
        ? round(sideB.durationSec - sideA.durationSec, 2)
        : null,
    avgThroughputRowsPerSec:
      sideA.avgThroughputRowsPerSec !== null && sideB.avgThroughputRowsPerSec !== null
        ? round(sideB.avgThroughputRowsPerSec - sideA.avgThroughputRowsPerSec, 1)
        : null,
  };

  const doneA = new Set(ledgerA.doneBatchIds);
  const doneB = new Set(ledgerB.doneBatchIds);
  let shared = 0;
  for (const id of doneA) if (doneB.has(id)) shared += 1;
  const onlyA = sampleOnlyIn(doneA, doneB);
  const onlyB = sampleOnlyIn(doneB, doneA);

  const sameDef = sideA.defName === sideB.defName;
  const sameSource = sideA.source === sideB.source;
  const note =
    "throughput derived from ledger samples (capped at 200 points)" +
    (sameSource
      ? " — same source snapshot: stats and batch sets are directly comparable"
      : " — runs against different source snapshots aren't directly comparable when sameSource is false");

  return {
    meta: { tool: "backfillkit", version, generatedAt: new Date().toISOString() },
    a: sideA,
    b: sideB,
    deltas,
    batchSet: { shared, onlyInA: onlyA.count, onlyInB: onlyB.count, sampleOnlyInA: onlyA.sample, sampleOnlyInB: onlyB.sample },
    sameDef,
    sameSource,
    note,
  };
}
