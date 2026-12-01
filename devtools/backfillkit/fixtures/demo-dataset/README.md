# demo-dataset — the BackfillKit fixture

A deterministic 4,000-row file-backed dataset (it stands in for a real DB table —
documented honestly in [`docs/DOCS.md`](../../docs/DOCS.md)) plus three+1 backfill
definitions that exercise every rule. Everything here is a pure function of `id` —
no randomness, no wall-clock — so the tool's GOLDEN numbers are stable.

## Files

| File | What's planted | Expected rule / outcome |
| --- | --- | --- |
| `users.jsonl` | 4,000 committed rows, ids 1..4000 — 250 dirty emails (6.25%: padding + mixed case, all cured by trim+lowercase), 187 non-ISO `createdAt` (MM/DD/YYYY, epoch-ms, SQL-ish), 166 padded/mixed-case titles | the batchable source |
| `scripts/gen.ts` | the committed generator — re-run with `bun run scripts/gen.ts`; output is byte-identical every time | provenance |
| `backfills/normalize-emails.backfill.json` | the GOOD def: batchSize 250 → 16 batches, throttle 2000/s, invariants `INV-EMAIL-FORMAT` + `INV-COUNT` | plan warnings = 0 · dry-run: 16/16 batches sampled, **250 changed rows** · run completes 4,000 rows · verify passes |
| `backfills/backfill-timestamps.backfill.json` | GOOD def: batchSize 500 → 8 batches, `parse-timestamp` normalizes the 3 rogue formats and sets `createdAtIso` | run completes · `INV-CREATEDAT-ISO` + `INV-COUNT` pass |
| `backfills/slugify-titles.backfill.json` | GOOD def: `slugify-title` derives a URL-safe `slug` from the padded/mixed-case titles | run completes · `INV-SLUG-FORMAT` + `INV-COUNT` pass |
| `backfills/explode-demo.backfill.json` | THE FAULT: `explode-bad` **throws** on rows where `id % 997 === 0` — ids **997, 1994, 2991, 3988** → with batchSize 100 that's batches **9, 19, 29, 39** | dry-run(40 samples): 4 transform errors → **B001 (high)** + **B002 (critical, INV-COUNT)** · `run --keep-going`: status **failed**, failedBatches exactly `[9,19,29,39]`, rowsDone 3,600 · `resume --retry-failed`: the same 4 batches fail again (deterministic) |

## GOLDEN numbers (computed from this fixture, hardcoded in the CLI demo + docs)

- sourceRows = **4,000** · totalBatches @ batchSize 250 = **16** · plan warnings = **0**
- dry-run (samples 20, clamped to all 16 batches): changed rows = **250**
- crash simulation: `--stop-after-batches 5` → paused at **1,250 rows**; resume skips exactly **5** completed batches
- good run: **completed**, rowsDone = **4,000**; `INV-EMAIL-FORMAT` ✓ · `INV-COUNT` ✓
- explode-demo: failedBatches = **[9, 19, 29, 39]** (attempts recorded), rowsDone = 3,600

`bun run demo` does **not** exercise **B003** (stale checkpoint) or **B004** (unsafe throttle).

## Why the email dirt never breaks the invariant

`INV-EMAIL-FORMAT` requires `/^[^\s@]+@[^\s@]+\.[^\s@]+$/` **on output**. All planted
dirt (leading/trailing whitespace, uppercase) is exactly what `normalize-email`
(trim + lowercase) cures — so the good run passes verification. Structural damage
(e.g. a double `@`) is deliberately NOT planted in the good def's path: it would be
a real invariant violation, which is precisely what the `explode-demo` def exists
to demonstrate (B002) in a controlled way.
