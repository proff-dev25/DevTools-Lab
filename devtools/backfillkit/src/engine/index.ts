/**
 * BackfillKit engine — public surface.
 * Pure, deterministic data-backfill planning / dry-running / checkpointed
 * running / verification over a file-backed dataset.
 */
export * from "./types";
export * from "./dataset";
export * from "./transforms";
export * from "./invariants";
export * from "./rules";
export * from "./planner";
export * from "./diff";
export * from "./dryrun";
export * from "./runner";
export * from "./verifier";
export * from "./registry";
export * from "./reporter";
export * from "./compare";
