/**
 * registry.ts — the server's main data builder: discovered defs (planned) +
 * all run ledgers + aggregate stats. Read-only, deterministic per disk state.
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { getVersion } from "./reporter";
import { listLedgers, ledgerSummary } from "./runner";
import { planDef } from "./planner";
import type { RegistryReport } from "./types";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
export const FIXTURE_DEFS_DIR = join(ROOT, "fixtures", "demo-dataset", "backfills");

/** The bundled `*.backfill.json` definitions, sorted by filename. */
export function discoverFixtureDefs(): string[] {
  try {
    return readdirSync(FIXTURE_DEFS_DIR)
      .filter((f) => f.endsWith(".backfill.json"))
      .sort()
      .map((f) => join(FIXTURE_DEFS_DIR, f));
  } catch {
    return [];
  }
}

export function buildRegistry(): RegistryReport {
  const defs = discoverFixtureDefs().map((p) => {
    try {
      return planDef(p);
    } catch {
      // a broken bundled def must not break the whole registry — skipped
      return null;
    }
  });
  const runs = listLedgers().map(ledgerSummary);
  const validDefs = defs.filter((d): d is NonNullable<typeof d> => d !== null);
  const activeRuns = runs.filter((r) => r.status === "running").length;
  return {
    meta: { tool: "backfillkit", version: getVersion(), generatedAt: new Date().toISOString() },
    defs: validDefs,
    runs,
    stats: {
      defs: validDefs.length,
      runs: runs.length,
      activeRuns,
      completedRuns: runs.filter((r) => r.status === "completed").length,
      failedRuns: runs.filter((r) => r.status === "failed").length,
      rowsDone: runs.reduce((acc, r) => acc + r.rowsDone, 0),
    },
  };
}
