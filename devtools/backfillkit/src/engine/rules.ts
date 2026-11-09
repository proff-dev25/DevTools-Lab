/**
 * rules.ts — the five backfill rules (B001–B005), pure constructors.
 * Same input ⇒ same findings, same ids, same order (severity → code → id).
 */
import { severityRank } from "./types";
import type { Finding, InvariantResult, RuleCode, Severity } from "./types";

const ANCHORS: Record<RuleCode, string> = {
  B001: "#b001-transform-error-rows",
  B002: "#b002-invariant-violation",
  B003: "#b003-stale-checkpoint",
  B004: "#b004-unsafe-throttle",
  B005: "#b005-no-dry-run-before-run",
};

export interface TransformErrorRecord {
  batchId: string;
  rowId: string;
  message: string;
}

/** B001 (high) — the transform threw on real rows. */
export function b001TransformErrors(defName: string, transform: string, errors: TransformErrorRecord[]): Finding {
  const batches = [...new Set(errors.map((e) => e.batchId))].sort((a, b) => Number(a) - Number(b));
  const first = errors.slice(0, 5).map((e) => `batch ${e.batchId} row ${e.rowId}: ${e.message}`);
  return {
    id: `B001:${defName}:${transform}`,
    code: "B001",
    severity: "high",
    title: "Transform error rows",
    detail:
      `transform "${transform}" threw on ${errors.length} row(s) across ${batches.length} batch(es) ` +
      `(batches ${batches.join(", ") || "—"}). A backfill that only half-applies is worse than one that never started — ` +
      `these rows would be silently skipped or crash the run mid-way.`,
    evidence: first.join(" · "),
    fix:
      "Fix the transform (or the offending rows) and re-run the dry-run. For demos use --keep-going to record every " +
      "failing batch, then resume --retry-failed once the fault is fixed.",
    docsAnchor: ANCHORS.B001,
  };
}

/** B002 (critical) — an invariant failed on sampled output (dry-run) or the full output (verify). */
export function b002InvariantViolation(defName: string, inv: InvariantResult, scope: "sample" | "full"): Finding {
  return {
    id: `B002:${defName}:${inv.id}`,
    code: "B002",
    severity: "critical",
    title: "Invariant violation",
    detail:
      `invariant ${inv.id} FAILED (${scope} scope): ${inv.detail}. ` +
      (inv.skipped
        ? "Note: this invariant has no built-in checker and was skipped — wire it up before trusting any run."
        : "Running a backfill that breaks its own invariants corrupts production data at scale — do not start this run."),
    evidence: inv.violations.length > 0 ? `violating row ids: ${inv.violations.join(", ")}` : inv.detail,
    fix: "Fix the transform (or soften the invariant) and dry-run again until every check is green. Zero writes happen until then.",
    docsAnchor: ANCHORS.B002,
  };
}

/** B003 (medium) — a ledger exists for this def whose recorded source hash no longer matches. */
export function b003StaleCheckpoint(
  defName: string,
  stale: { runId: string; recordedHash: string }[],
  currentHash: string,
): Finding {
  return {
    id: `B003:${defName}`,
    code: "B003",
    severity: "medium",
    title: "Stale checkpoint",
    detail:
      `${stale.length} existing run ledger(s) for "${defName}" were planned against a different version of the source ` +
      `dataset (sha256 ${currentHash.slice(0, 12)}…). Their doneBatchIds no longer describe safe resume points — ` +
      `resuming them would skip batches that no longer cover the same rows.`,
    evidence:
      stale
        .slice(0, 5)
        .map((s) => `run ${s.runId} recorded ${s.recordedHash.slice(0, 12)}…`)
        .join(" · "),
    fix: "Start a fresh run instead of resuming the stale one (or re-point the def at the original source snapshot).",
    docsAnchor: ANCHORS.B003,
  };
}

/** B004 (high) — throttleRowsPerSec exceeds the safe default (5000 rows/s). */
export function b004UnsafeThrottle(defName: string, throttle: number, safeMax = 5000): Finding {
  return {
    id: `B004:${defName}:${throttle}`,
    code: "B004",
    severity: "high",
    title: "Unsafe throttle",
    detail:
      `throttleRowsPerSec is ${throttle}, above the ${safeMax} rows/s safe default. At that rate the backfill can ` +
      `starve production traffic (lock contention, replica lag, connection-pool exhaustion) before anyone notices.`,
    evidence: `throttleRowsPerSec = ${throttle} (safe ≤ ${safeMax})`,
    fix: `Lower throttleRowsPerSec to ≤ ${safeOffpeekHint(safeMax)} (start at 500–2000 for shared tables) and re-plan.`,
    docsAnchor: ANCHORS.B004,
  };
}

function safeOffpeekHint(safeMax: number): string {
  return String(safeMax);
}

/** B005 (medium) — `run` attempted with no prior dry-run for this def. */
export function b005NoDryRun(defName: string, markerRel: string): Finding {
  return {
    id: `B005:${defName}`,
    code: "B005",
    severity: "medium",
    title: "No dry-run before run",
    detail:
      `no dry-run marker for "${defName}" (${markerRel}). The documented flow is plan → dry-run → run; ` +
      `skipping the dry-run means the first time your transform touches real rows is also the first time it can destroy them.`,
    evidence: `missing marker: ${markerRel}`,
    fix: "Run the dry-run first (CLI `dry-run <def>` or the Dashboard's Dry-run button), then re-run with --i-am-sure.",
    docsAnchor: ANCHORS.B005,
  };
}

/** Deterministic finding order: severity → code → id. */
export function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort(
    (a, b) =>
      severityRank(a.severity as Severity) - severityRank(b.severity as Severity) ||
      (a.code < b.code ? -1 : a.code > b.code ? 1 : 0) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}
