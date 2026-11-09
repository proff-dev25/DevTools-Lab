/**
 * dataset.ts — file-backed dataset + backfill definition loading.
 *
 * HONESTY NOTE (mirrored in docs/DOCS.md): the "table" here is a JSONL file
 * under fixtures/ standing in for a real database cursor. Everything else
 * (batching, checkpointing, throttling, invariants) works exactly like a real
 * backfill would; only the I/O layer is a file.
 *
 * PATH RULE: every path anchors to this module's URL — never process.cwd().
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getTransform } from "./transforms";
import type { BackfillDef, Row } from "./types";

const ROOT = fileURLToPath(new URL("../..", import.meta.url)).replace(/\/+$/, ""); // .../backfillkit (no trailing slash — relPath slicing depends on it)

export function packageRoot(): string {
  return ROOT;
}

/** Resolve a user-supplied path (absolute, or relative to the package root). */
export function resolveRootPath(input: string): string {
  return isAbsolute(input) ? input : resolve(ROOT, input);
}

export interface LoadedDef {
  def: BackfillDef;
  absPath: string;
  /** package-root-relative posix path (how ledgers record it) */
  relPath: string;
}

const DEF_SUFFIX = ".backfill.json";

/**
 * Resolve a backfill definition by name or path. Accepted inputs:
 *  - an absolute path to a *.backfill.json
 *  - a package-root-relative path ("fixtures/demo-dataset/backfills/x.backfill.json")
 *  - a bare def name ("normalize-emails") → searched in fixtures/demo-dataset/backfills/
 */
export function resolveDefPath(input: string): string {
  const raw = input.trim();
  if (!raw) throw new Error("missing backfill definition (pass a name like \"normalize-emails\" or a *.backfill.json path)");
  const candidates: string[] = [];
  if (raw.includes("/") || raw.endsWith(DEF_SUFFIX)) {
    candidates.push(resolveRootPath(raw));
  }
  const bare = raw.endsWith(DEF_SUFFIX) ? raw.slice(0, -DEF_SUFFIX.length) : raw;
  const shortName = bare.includes("/") ? bare.slice(bare.lastIndexOf("/") + 1) : bare;
  candidates.push(resolve(ROOT, "fixtures", "demo-dataset", "backfills", `${shortName}${DEF_SUFFIX}`));
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  throw new Error(`backfill definition not found: ${input} (tried ${candidates.join(", ")})`);
}

/** Parse + validate one backfill definition. Throws with an actionable message. */
export function loadDef(input: string): LoadedDef {
  const absPath = resolveDefPath(input);
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(absPath, "utf8"));
  } catch (err) {
    throw new Error(`cannot parse backfill definition ${absPath}: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`backfill definition must be a JSON object: ${absPath}`);
  }
  const d = raw as Record<string, unknown>;
  const req = (k: string, type: "string" | "number"): unknown => {
    const v = d[k];
    if (typeof v !== type || (type === "string" && (v as string).trim() === "")) {
      throw new Error(`backfill definition ${absPath} is missing a valid "${k}" (${type})`);
    }
    return v;
  };
  const name = req("name", "string") as string;
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) {
    throw new Error(`backfill definition "${name}" — name must match /^[a-z0-9][a-z0-9-]*$/`);
  }
  const transformName = req("transform", "string") as string;
  getTransform(transformName); // throws listing known transforms when unknown
  const batchSize = req("batchSize", "number") as number;
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1_000_000) {
    throw new Error(`backfill definition "${name}" — batchSize must be an integer between 1 and 1,000,000`);
  }
  const throttle = req("throttleRowsPerSec", "number") as number;
  if (!Number.isInteger(throttle) || throttle < 1) {
    throw new Error(`backfill definition "${name}" — throttleRowsPerSec must be a positive integer`);
  }
  const invariantsRaw = d.invariants;
  if (invariantsRaw !== undefined && !Array.isArray(invariantsRaw)) {
    throw new Error(`backfill definition "${name}" — "invariants" must be an array of {id, check}`);
  }
  const invariants = ((invariantsRaw as { id?: unknown; check?: unknown }[] | undefined) ?? []).map((inv, i) => {
    if (!inv || typeof inv.id !== "string" || typeof inv.check !== "string") {
      throw new Error(`backfill definition "${name}" — invariants[${i}] must be {id: string, check: string}`);
    }
    return { id: inv.id, check: inv.check };
  });
  const def: BackfillDef = {
    name,
    description: typeof d.description === "string" ? d.description : "",
    source: req("source", "string") as string,
    output: req("output", "string") as string,
    batchKey: typeof d.batchKey === "string" && d.batchKey.trim() !== "" ? d.batchKey : "id",
    batchSize,
    throttleRowsPerSec: throttle,
    transform: transformName,
    invariants,
  };
  const relFromRoot = (p: string): string => resolveRootPath(p);
  if (!existsSync(relFromRoot(def.source))) {
    throw new Error(`backfill definition "${name}" — source dataset does not exist: ${def.source}`);
  }
  return {
    def,
    absPath,
    relPath: absPath.startsWith(ROOT) ? absPath.slice(ROOT.length + 1) : absPath,
  };
}

// ── Dataset rows ─────────────────────────────────────────────────────────────

function parseRowLine(line: string, file: string, lineNo: number): Row {
  let v: unknown;
  try {
    v = JSON.parse(line);
  } catch (err) {
    throw new Error(`${file}:${lineNo} is not valid JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (v === null || typeof v !== "object" || Array.isArray(v)) {
    throw new Error(`${file}:${lineNo} is not a JSON object`);
  }
  const row = v as Record<string, unknown>;
  if (typeof row.id !== "number" || !Number.isFinite(row.id)) {
    throw new Error(`${file}:${lineNo} has no numeric "id"`);
  }
  return row as unknown as Row;
}

/**
 * Load the source dataset. Accepts:
 *  - .jsonl — one JSON row per line (blank lines skipped)
 *  - .json  — a top-level JSON array of row objects
 */
export function loadRows(sourceRel: string): Row[] {
  const abs = resolveRootPath(sourceRel);
  let text: string;
  try {
    text = readFileSync(abs, "utf8");
  } catch (err) {
    throw new Error(`cannot read source dataset ${abs}: ${err instanceof Error ? err.message : String(err)}`);
  }
  const rows: Row[] = [];
  if (abs.endsWith(".json")) {
    let v: unknown;
    try {
      v = JSON.parse(text);
    } catch (err) {
      throw new Error(`source dataset ${abs} is not valid JSON: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (!Array.isArray(v)) throw new Error(`source dataset ${abs} (.json) must be a top-level array of rows`);
    for (const item of v) {
      if (item === null || typeof item !== "object" || Array.isArray(item)) {
        throw new Error(`source dataset ${abs} contains a non-object row`);
      }
      rows.push(item as unknown as Row);
    }
  } else {
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (line === "") continue;
      rows.push(parseRowLine(line, abs, i + 1));
    }
  }
  return rows;
}

/** Sort rows by the def's batchKey (numeric when both sides are numeric, else lexicographic). Deterministic. */
export function sortByBatchKey(rows: Row[], key: string): Row[] {
  const val = (r: Row): string | number => {
    const v = (r as unknown as Record<string, unknown>)[key];
    return typeof v === "number" ? v : String(v ?? "");
  };
  return [...rows].sort((a, b) => {
    const av = val(a);
    const bv = val(b);
    if (typeof av === "number" && typeof bv === "number") return av - bv;
    return String(av).localeCompare(String(bv));
  });
}

export interface SourceFingerprint {
  hash: string;
  mtimeMs: number;
  bytes: number;
}

/** sha256 of the raw source bytes + mtime — the staleness signal for B003. */
export function fingerprintSource(sourceRel: string): SourceFingerprint {
  const abs = resolveRootPath(sourceRel);
  const buf = readFileSync(abs);
  return {
    hash: createHash("sha256").update(buf).digest("hex"),
    mtimeMs: statSync(abs).mtimeMs,
    bytes: buf.length,
  };
}

/** Total batches for n rows at a given batch size. */
export function totalBatchesFor(rowCount: number, batchSize: number): number {
  return Math.max(1, Math.ceil(rowCount / batchSize));
}

/** The rows of batch `batchId` (0-based, rows pre-sorted by batchKey). */
export function sliceBatch(rows: Row[], batchId: number, batchSize: number): Row[] {
  const start = batchId * batchSize;
  return rows.slice(start, start + batchSize);
}
