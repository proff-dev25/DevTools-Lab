/**
 * invariants.ts — the built-in invariant checkers.
 *
 * A def declares invariants as {id, check} where `check` is the human-readable
 * promise. The executable semantics live HERE, keyed by the stable invariant
 * id — again: no user code is ever evaluated. An invariant id with no built-in
 * checker is reported as "skipped" (never silently passed).
 */
import { ISO_INSTANT_RE } from "./transforms";
import type { InvariantDef, InvariantResult, Row } from "./types";

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface InvariantCtx {
  /** the rows to check (dry-run: sampled output; verify: the FULL output) */
  rows: Row[];
  /** expected row count (INV-COUNT) — source count for the matching scope */
  expectedCount: number;
  scope: "sample" | "full";
}

export interface InvariantOutcome {
  ok: boolean;
  detail: string;
  violations: number[];
  skipped?: boolean;
}

export type InvariantChecker = (ctx: InvariantCtx) => InvariantOutcome;

function firstIds(rows: Row[], bad: Row[], cap = 5): number[] {
  return bad.slice(0, cap).map((r) => r.id);
}

export const INVARIANTS: Record<string, InvariantChecker> = {
  "INV-EMAIL-FORMAT": (ctx) => {
    const bad = ctx.rows.filter((r) => !EMAIL_RE.test(String(r.email ?? "")));
    return {
      ok: bad.length === 0,
      detail:
        bad.length === 0
          ? `${ctx.rows.length} row(s) match ${EMAIL_RE.source}`
          : `${bad.length}/${ctx.rows.length} row(s) fail ${EMAIL_RE.source} (first ids: ${firstIds(ctx.rows, bad).join(", ")})`,
      violations: firstIds(ctx.rows, bad),
    };
  },
  "INV-COUNT": (ctx) => {
    const ok = ctx.rows.length === ctx.expectedCount;
    return {
      ok,
      detail: `output rows ${ctx.rows.length} vs expected ${ctx.expectedCount} (${ctx.scope} scope)`,
      violations: [],
    };
  },
  "INV-CREATEDAT-ISO": (ctx) => {
    const bad = ctx.rows.filter(
      (r) => !ISO_INSTANT_RE.test(String(r.createdAtIso ?? "")) || !ISO_INSTANT_RE.test(String(r.createdAt ?? "")),
    );
    return {
      ok: bad.length === 0,
      detail:
        bad.length === 0
          ? `${ctx.rows.length} row(s) carry ISO-8601 UTC createdAt/createdAtIso`
          : `${bad.length}/${ctx.rows.length} row(s) are not ISO-8601 UTC (first ids: ${firstIds(ctx.rows, bad).join(", ")})`,
      violations: firstIds(ctx.rows, bad),
    };
  },
  "INV-SLUG-FORMAT": (ctx) => {
    const bad = ctx.rows.filter((r) => !SLUG_RE.test(String(r.slug ?? "")));
    return {
      ok: bad.length === 0,
      detail:
        bad.length === 0
          ? `${ctx.rows.length} row(s) have a URL-safe slug`
          : `${bad.length}/${ctx.rows.length} row(s) have a missing/invalid slug (first ids: ${firstIds(ctx.rows, bad).join(", ")})`,
      violations: firstIds(ctx.rows, bad),
    };
  },
};

export const INVARIANT_IDS: readonly string[] = Object.keys(INVARIANTS).sort();

/**
 * Evaluate a def's invariants over the given rows. Deterministic order:
 * the order the def lists them in. Unknown ids → skipped:true, ok:true,
 * with a loud detail — never a silent pass.
 */
export function evaluateInvariants(invariants: InvariantDef[], ctx: InvariantCtx): InvariantResult[] {
  return invariants.map((inv) => {
    const checker = INVARIANTS[inv.id];
    if (!checker) {
      return {
        id: inv.id,
        check: inv.check,
        ok: true,
        skipped: true,
        detail: "skipped — no built-in checker for this invariant id (it can never fail, and that is NOT a pass)",
        violations: [],
      };
    }
    const out = checker(ctx);
    return {
      id: inv.id,
      check: inv.check,
      ok: out.ok,
      skipped: out.skipped ?? false,
      detail: out.detail,
      violations: out.violations,
    };
  });
}
