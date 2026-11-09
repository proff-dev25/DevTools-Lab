import type { Finding } from './types.js';

const DOC = (id: string) => `docs/index.md#${id.toLowerCase()}`;

function finding(
  id: string,
  severity: 'error' | 'warning' | 'info',
  title: string,
  detail: string,
  evidence: string[],
  fix: string,
  scenario?: string,
): Finding {
  return {
    id,
    severity,
    title,
    detail,
    evidence,
    fix,
    docsPath: DOC(id),
    ...(scenario ? { scenario } : {}),
  };
}

export function rb001ExactCountViolation(
  scenario: string,
  expected: number,
  actual: unknown,
  statusHistogram: string,
): Finding {
  return finding(
    'RB001',
    'error',
    'Lost update: state does not match successful mutations',
    `After the burst, ${scenario}'s observed value (${String(actual)}) does not equal the number of 2xx responses (${expected}). Some writes were lost to read-modify-write races.`,
    [`2xx responses: ${expected}`, `observed value: ${String(actual)}`, `status histogram: ${statusHistogram}`],
    'Wrap the mutation in a transaction or row lock (SELECT … FOR UPDATE), or use an atomic UPDATE … SET x = x + 1.',
    scenario,
  );
}

export function rb002UniqueViolation(scenario: string, duplicates: Array<[string, number]>): Finding {
  return finding(
    'RB002',
    'error',
    'Uniqueness violated: duplicate identifiers handed out',
    'Multiple 2xx responses returned the same identifier — double-clicks and parallel requests create duplicates.',
    duplicates
      .slice(0, 5)
      .map(([v, n]) => `"${v}" returned ${n}×`),
    'Enforce uniqueness with a DB unique constraint, or derive ids inside the same transaction as the insert.',
    scenario,
  );
}

export function rb003FloorViolation(
  scenario: string,
  field: string,
  min: number,
  actual: unknown,
): Finding {
  return finding(
    'RB003',
    'error',
    `Conservation violated: ${field} dropped below ${min}`,
    `Stale check-then-act logic let parallel mutations overdraw ${field} (observed: ${String(actual)}, floor: ${min}). Classic double-spend shape.`,
    [`floor: ${min}`, `observed: ${String(actual)}`],
    'Perform the guard and the decrement atomically (conditional UPDATE … WHERE balance >= amount, or SELECT … FOR UPDATE).',
    scenario,
  );
}

export function rb004MonotonicViolation(scenario: string, field: string, violations: string[]): Finding {
  return finding(
    'RB004',
    'error',
    'Monotonicity violated: sequence is not strictly increasing',
    `The ${field} sequence contains duplicates or decreases — parallel appends raced on the counter.`,
    violations.slice(0, 5),
    'Generate sequence values atomically (DB sequence / AUTOINCREMENT / INCR) instead of read-increment-write.',
    scenario,
  );
}

export function rb005AuditMissingGuard(
  method: string,
  route: string,
  file: string,
  line: number,
): Finding {
  return finding(
    'RB005',
    'warning',
    `Mutating endpoint without concurrency guard: ${method} ${route}`,
    'The handler shows no idempotency key, conditional request (If-Match), transaction, upsert, or optimistic-lock signal. Under parallel clients it is a lost-update candidate.',
    [`route: ${method} ${route}`, `location: ${file}:${line}`],
    'Add an idempotency key check, If-Match/ETag precondition, transaction + row lock, or a version column with compare-and-set.',
    undefined,
  );
}

export function rb006BurstErrors(scenario: string, non2xx: number, histogram: string): Finding {
  return finding(
    'RB006',
    'info',
    `Burst produced non-2xx responses (${non2xx})`,
    'Some burst requests failed. This may be the bug itself (e.g. 409 on double-spend protection) or unrelated instability — interpreted together with the invariants.',
    [`status histogram: ${histogram}`],
    'Inspect the failing statuses; combine with invariant results before judging.',
    scenario,
  );
}

export function rb007NoInvariants(scenario: string): Finding {
  return finding(
    'RB007',
    'info',
    'Scenario declares no invariants',
    'The burst ran, but nothing was proven. Add at least one invariant (exact-count, unique, monotonic, floor).',
    [],
    'Add invariants to the scenario in racebench.scenarios.json.',
    scenario,
  );
}
