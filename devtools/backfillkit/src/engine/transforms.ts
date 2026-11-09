/**
 * transforms.ts — the built-in, deterministic row transforms.
 *
 * HARD RULE: transforms are named ops registered here. No eval, no require,
 * no user-supplied code ever runs — a def references a transform by name and
 * the engine looks it up in this registry. Same input row ⇒ same output row,
 * always.
 */
import type { Row } from "./types";

export interface TransformSpec {
  name: string;
  description: string;
  /** fields the transform reads / writes (docs + diff highlighting) */
  reads: string[];
  writes: string[];
  /**
   * Pure row → row. MUST NOT mutate the input. Throws Error for planted
   * faults (explode-bad) — the runner records that as a failed batch.
   */
  apply(row: Row): Row;
}

const pad2 = (n: number | string): string => String(n).padStart(2, "0");

/** ISO-8601 instant shape used by parse-timestamp: 2024-05-12T09:30:00Z */
export const ISO_INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

/**
 * Parse the three timestamp formats the demo dataset uses (plus two trivial
 * variants). Deliberately hand-rolled and UTC-only — `new Date("05/12/2023")`
 * is timezone-dependent and would break determinism.
 * Returns null for unparseable input.
 */
export function parseTimestamp(raw: unknown): string | null {
  const s = String(raw ?? "").trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})Z?$/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`;
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}T00:00:00Z`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s); // MM/DD/YYYY
  if (m) return `${m[3]}-${pad2(m[1])}-${pad2(m[2])}T00:00:00Z`;
  if (/^\d{12,13}$/.test(s)) {
    // epoch milliseconds — Date getters in UTC are deterministic
    const d = new Date(Number(s));
    return (
      `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}` +
      `T${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}Z`
    );
  }
  return null;
}

/** Lowercase, collapse every non-alphanumeric run into "-", trim leading/trailing "-". */
export function slugify(raw: unknown): string {
  return String(raw ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export const TRANSFORMS: Record<string, TransformSpec> = {
  "normalize-email": {
    name: "normalize-email",
    description: "trim + lowercase the `email` field (fixes padded and mixed-case addresses)",
    reads: ["email"],
    writes: ["email"],
    apply(row: Row): Row {
      const email = String(row.email ?? "").trim().toLowerCase();
      return email === row.email ? row : { ...row, email };
    },
  },
  "parse-timestamp": {
    name: "parse-timestamp",
    description:
      "normalize `createdAt` (ISO / MM/DD/YYYY / epoch-ms / SQL-ish) to an ISO-8601 UTC instant and set `createdAtIso`",
    reads: ["createdAt"],
    writes: ["createdAt", "createdAtIso"],
    apply(row: Row): Row {
      const iso = parseTimestamp(row.createdAt);
      if (iso === null) return row; // unparseable timestamps are left untouched (and reported by invariants)
      return { ...row, createdAt: iso, createdAtIso: iso };
    },
  },
  "slugify-title": {
    name: "slugify-title",
    description: "derive a URL-safe `slug` from `title` (lowercase, non-alphanumerics collapsed to -)",
    reads: ["title"],
    writes: ["slug"],
    apply(row: Row): Row {
      return { ...row, slug: slugify(row.title) };
    },
  },
  "explode-bad": {
    name: "explode-bad",
    description:
      "THE PLANTED FAULT — throws on every row whose id % 997 === 0; used to demo error handling, --keep-going and resume --retry-failed",
    reads: ["id"],
    writes: [],
    apply(row: Row): Row {
      if (typeof row.id === "number" && row.id % 997 === 0) {
        throw new Error(`explode-bad planted fault: row id ${row.id} always fails (id % 997 === 0)`);
      }
      return row;
    },
  },
};

export const TRANSFORM_NAMES: readonly string[] = Object.keys(TRANSFORMS).sort();

export function getTransform(name: string): TransformSpec {
  const t = TRANSFORMS[name];
  if (!t) {
    throw new Error(`unknown transform "${name}" — built-in transforms: ${TRANSFORM_NAMES.join(", ")}`);
  }
  return t;
}
