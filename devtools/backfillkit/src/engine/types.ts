/**
 * BackfillKit — shared types for the backfill engine.
 * Everything the dataset loader, transforms, planner, runner, verifier,
 * reporter, CLI and server exchange lives here.
 */

export type Severity = "critical" | "high" | "medium" | "low" | "info";

export const SEVERITY_ORDER: readonly Severity[] = ["critical", "high", "medium", "low", "info"] as const;

/** Lower rank = worse severity. Deterministic ordering helper. */
export function severityRank(sev: Severity): number {
  return SEVERITY_ORDER.indexOf(sev);
}

export function isSeverity(v: string): v is Severity {
  return (SEVERITY_ORDER as readonly string[]).includes(v);
}

// ── Data model ───────────────────────────────────────────────────────────────

/**
 * One row of the file-backed dataset that stands in for a DB table
 * (documented honestly in docs/DOCS.md — no real database is touched).
 * Transforms may append derived fields (createdAtIso, slug), hence the index
 * signature; the six base fields always keep their order.
 */
export interface Row {
  id: number;
  name: string;
  email: string;
  createdAt: string;
  title: string;
  plan: string;
  [extra: string]: unknown;
}

/** A `*.backfill.json` definition. Paths are relative to the package root. */
export interface BackfillDef {
  name: string;
  description: string;
  source: string;
  output: string;
  batchKey: string;
  batchSize: number;
  throttleRowsPerSec: number;
  transform: string;
  invariants: InvariantDef[];
}

export interface InvariantDef {
  id: string;
  check: string;
}

// ── Findings (shape mirrors cronatlas) ───────────────────────────────────────

export type RuleCode = "B001" | "B002" | "B003" | "B004" | "B005";

export interface Finding {
  /** Stable id, e.g. "B002:normalize-emails:INV-EMAIL-FORMAT" */
  id: string;
  code: RuleCode;
  severity: Severity;
  title: string;
  detail: string;
  evidence: string;
  fix: string;
  docsAnchor: string;
}

// ── Plan ─────────────────────────────────────────────────────────────────────

export interface PlanResult {
  defName: string;
  description: string;
  transform: string;
  /** source/output exactly as written in the def (relative to package root) */
  source: string;
  output: string;
  sourceAbs: string;
  sourceHash: string;
  sourceMtimeMs: number;
  sourceRows: number;
  batchKey: string;
  batchSize: number;
  totalBatches: number;
  throttleRowsPerSec: number;
  etaSec: number;
  checks: InvariantDef[];
  warnings: Finding[];
}

// ── Dry-run ──────────────────────────────────────────────────────────────────

export interface FieldChange {
  field: string;
  before: string;
  after: string;
}

export interface RowDiffSample {
  id: string;
  changes: FieldChange[];
}

export interface BatchDiff {
  batchId: string;
  rows: number;
  changedRows: number;
  /** transform error for this batch, when the transform threw (e.g. explode-bad) */
  error: string | null;
  /** first ~5 changed rows per batch */
  samples: RowDiffSample[];
}

export interface InvariantResult {
  id: string;
  check: string;
  ok: boolean;
  skipped: boolean;
  detail: string;
  violations: number[];
}

export interface DryRunResult {
  meta: {
    tool: "backfillkit";
    version: string;
    generatedAt: string;
    defName: string;
    transform: string;
  };
  samplesRequested: number;
  batchesTotal: number;
  batchesSampled: number;
  sampleBatchIds: string[];
  rowsSampled: number;
  changedRows: number;
  transformErrors: number;
  diffs: BatchDiff[];
  invariants: InvariantResult[];
  findings: Finding[];
  /** dry-runs never write — kept as a field so reports can prove it */
  writes: 0;
}

// ── Run ledger ───────────────────────────────────────────────────────────────

export type RunStatus = "running" | "paused" | "completed" | "cancelled" | "failed";

export const RUN_STATUSES: readonly RunStatus[] = ["running", "paused", "completed", "cancelled", "failed"] as const;

export interface SamplePoint {
  /** ms since run start */
  t: number;
  rowsDone: number;
}

export interface FailedBatch {
  attempts: number;
  error: string;
  at: string;
}

/**
 * The checkpoint ledger — one JSON file per run under data/backfills/<runId>/.
 * Written with fsync + atomic rename after every completed batch so a crash
 * resumes with zero re-written batches.
 */
export interface Ledger {
  runId: string;
  defName: string;
  defPath: string;
  transform: string;
  source: string;
  output: string;
  batchKey: string;
  batchSize: number;
  totalBatches: number;
  sourceRows: number;
  throttleRowsPerSec: number;
  sourceHash: string;
  status: RunStatus;
  doneBatchIds: string[];
  failedBatches: Record<string, FailedBatch>;
  /** batches skipped on resume because they were already completed — the zero-rework counter */
  skippedCompleted: number;
  stopAfterBatches?: number;
  keepGoing?: boolean;
  /** set by `pause` / POST …/pause — honored between batches by the runner */
  pauseRequested?: boolean;
  /** set by `cancel` / POST …/cancel — honored between batches by the runner */
  cancelRequested?: boolean;
  message?: string;
  stats: {
    rowsDone: number;
    errors: number;
    startedAt: string;
    updatedAt: string;
    endedAt?: string;
    /** capped at 200 points — the throughput sparkline data */
    samples: SamplePoint[];
  };
}

/** Compact run row for listings (status tables, /api/report, /api/runs). */
export interface RunSummary {
  runId: string;
  defName: string;
  transform: string;
  status: RunStatus;
  rowsDone: number;
  sourceRows: number;
  batchesDone: number;
  totalBatches: number;
  failedBatchCount: number;
  errors: number;
  skippedCompleted: number;
  startedAt: string;
  updatedAt: string;
  endedAt?: string;
  message?: string;
}

/** Ledger + derived live-progress fields (server poll + CLI status detail). */
export interface LedgerView {
  ledger: Ledger;
  derived: {
    progressPct: number;
    batchesDone: number;
    currentBatchId: string | null;
    elapsedSec: number;
    throughputRowsPerSec: number | null;
    etaSec: number | null;
    active: boolean;
  };
}

// ── Verify ───────────────────────────────────────────────────────────────────

export interface VerifyReport {
  meta: {
    tool: "backfillkit";
    version: string;
    generatedAt: string;
    runId: string;
    defName: string;
    transform: string;
  };
  ok: boolean;
  sourceRows: number;
  outputRows: number;
  rowCountDiff: { source: number; output: number; equal: boolean };
  invariants: InvariantResult[];
  rediff: {
    batches: number;
    rowsCompared: number;
    mismatches: number;
    first: { batchId: string; id: string; field: string; expected: string; actual: string }[];
  };
  findings: Finding[];
}

// ── Registry (server main data) ──────────────────────────────────────────────

export interface RegistryReport {
  meta: {
    tool: "backfillkit";
    version: string;
    generatedAt: string;
  };
  defs: PlanResult[];
  runs: RunSummary[];
  stats: {
    defs: number;
    runs: number;
    activeRuns: number;
    completedRuns: number;
    failedRuns: number;
    rowsDone: number;
  };
}

export interface HistoryEntry {
  id: number;
  at: string;
  action: string;
  target: string;
  summary: string;
}
