/**
 * gen.ts — deterministic generator for the demo dataset (users.jsonl).
 *
 * Run once with:  bun run scripts/gen.ts   (from fixtures/demo-dataset/)
 * The OUTPUT IS COMMITTED — counts must stay stable; only re-run to
 * regenerate after deliberately editing the patterns below.
 *
 * 4,000 rows, ids 1..4000. All "dirt" is a pure function of `id` — no randomness:
 *   - emails  id % 16 === 0  (250 rows, 6.25%): padded/mixed-case dirt in 3 flavors
 *     (all cured by `normalize-email` = trim + lowercase)
 *   - createdAt in 3 extra formats: MM/DD/YYYY (id%64===9), epoch-ms (id%64===33),
 *     SQL-ish "YYYY-MM-DD HH:MM:SS" (id%64===41) — 62 rows each, the rest ISO
 *   - titles: mixed case + padding for id % 24 === 7 (slugify-title fodder)
 *   - planted faults for `explode-bad`: ids 997, 1994, 2991, 3988 (id % 997 === 0)
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = fileURLToPath(new URL(".", import.meta.url)); // .../fixtures/demo-dataset/scripts/
const OUT = resolve(HERE, "..", "users.jsonl");

const FIRST = ["avery", "blake", "casey", "drew", "emery", "finley", "gray", "harper", "ibrahim", "jordan", "kai", "logan", "morgan", "noor", "oakley", "parker", "quinn", "riley", "sasha", "taylor"] as const;
const LAST = ["adams", "baker", "chen", "diaz", "evans", "foster", "garcia", "huang", "irwin", "price"] as const;
const PLANS = ["free", "pro", "team"] as const;

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const pad2 = (n: number): string => String(n).padStart(2, "0");

interface UserRow {
  id: number;
  name: string;
  email: string;
  createdAt: string;
  title: string;
  plan: string;
}

function rowFor(id: number): UserRow {
  const first = FIRST[id % FIRST.length];
  const last = LAST[id % LAST.length];
  const name = `${cap(first)} ${cap(last)}`;
  const plan = PLANS[id % PLANS.length];

  // deterministic timestamp components
  const y = 2023 + (id % 2);
  const mo = (id % 12) + 1;
  const day = (id % 28) + 1;
  const hh = id % 24;
  const mm = (id * 7) % 60;
  const ss = (id * 13) % 60;
  const iso = `${y}-${pad2(mo)}-${pad2(day)}T${pad2(hh)}:${pad2(mm)}:${pad2(ss)}Z`;
  let createdAt = iso;
  if (id % 64 === 9) createdAt = `${pad2(mo)}/${pad2(day)}/${y}`; // MM/DD/YYYY
  else if (id % 64 === 33) createdAt = String(Date.UTC(y, mo - 1, day, hh, mm, ss)); // epoch ms
  else if (id % 64 === 41) createdAt = `${y}-${pad2(mo)}-${pad2(day)} ${pad2(hh)}:${pad2(mm)}:${pad2(ss)}`; // SQL-ish

  // email with deterministic dirt (id % 16 === 0 → 250 rows). All flavors are
  // cured by trim+lowercase, so INV-EMAIL-FORMAT still passes after the run.
  let email = `${first}.${last}${id}@example.com`;
  if (id % 16 === 0) {
    const flavor = (id / 16) % 3;
    if (flavor === 0) email = `  ${cap(first)}.${cap(last)}${id}@Example.COM  `; // padding + mixed case
    else if (flavor === 1) email = `${first.toUpperCase()}.${last.toUpperCase()}${id}@EXAMPLE.COM`; // ALL CAPS
    else email = ` ${cap(first)}.${cap(last)}${id}@Example.COM `; // single-sided padding
  }

  // titles: mixed case + padding on a different stride than the email dirt
  let title = id % 2 === 0 ? `Onboarding checklist ${id}` : `Meeting notes ${id}`;
  if (id % 24 === 7) title = `  Quarterly Sync NOTES ${id} `;

  return { id, name, email, createdAt, title, plan };
}

const rows: UserRow[] = [];
for (let id = 1; id <= 4000; id++) rows.push(rowFor(id));

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, `${rows.map((r) => JSON.stringify(r)).join("\n")}\n`, "utf8");

const dirty = rows.filter((r) => r.email !== r.email.trim().toLowerCase()).length;
const faults = rows.filter((r) => r.id % 997 === 0).map((r) => r.id);
const nonIso = rows.filter((r) => !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(r.createdAt)).length;
console.log(`wrote ${rows.length} rows → ${OUT}`);
console.log(`dirty emails: ${dirty} · explode-bad ids: ${faults.join(", ")} · non-ISO createdAt: ${nonIso}`);
