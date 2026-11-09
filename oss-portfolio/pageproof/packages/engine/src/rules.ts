/**
 * PageProof rule pack. Stable ids PP001–PP007; each factory returns a Finding.
 */
import type { Finding, Severity } from './types.js';

const DOC = (id: string) => `docs/index.md#${id.toLowerCase()}`;

function finding(
  id: string,
  severity: Severity,
  target: string,
  title: string,
  detail: string,
  evidence: string[],
  fix: string,
): Finding {
  return { id, severity, target, title, detail, evidence, fix, docsPath: DOC(id) };
}

export function pp001DuplicateItems(
  target: string,
  walkLabel: string,
  duplicates: string[],
  sample: string[],
): Finding {
  return finding(
    'PP001',
    'error',
    target,
    `Duplicate items across pages (${walkLabel})`,
    `The same item(s) appeared on more than one page of a single walk. Readers see rows twice — carts double-charge, feeds repeat posts.`,
    [...sample, `duplicate ids: ${duplicates.slice(0, 10).join(', ')}`],
    'Use cursor pagination with a unique, indexed sort key (e.g. ORDER BY created_at, id) or a keyset WHERE clause.',
  );
}

export function pp002TotalMismatch(
  target: string,
  unionCount: number,
  total: number,
): Finding {
  return finding(
    'PP002',
    'error',
    target,
    'Walked items do not match declared total',
    `A full walk collected ${unionCount} unique items but the API declares ${total}. Items are silently skipped or double-counted.`,
    [`union of walk = ${unionCount}`, `declared total = ${total}`],
    'Make the paginator consume a stable total (or drop the field); verify filters and count queries agree.',
  );
}

export function pp003MutationInstability(
  target: string,
  missing: string[],
  duplicated: string[],
): Finding {
  return finding(
    'PP003',
    'error',
    target,
    'Pagination unstable under concurrent mutation',
    'A row was inserted while the walk was in progress; subsequent pages shifted, producing duplicated and/or skipped items. This is the classic offset-pagination bug.',
    [
      ...(duplicated.length ? [`re-appeared on later pages: ${duplicated.slice(0, 5).join(', ')}`] : []),
      ...(missing.length ? [`never delivered: ${missing.slice(0, 5).join(', ')}`] : []),
    ],
    'Switch to keyset/cursor pagination (WHERE (sort, id) > (last_sort, last_id)) so inserts outside the window cannot shift pages.',
  );
}

export function pp004CursorNondeterminism(target: string, firstItems: string[], secondItems: string[]): Finding {
  return finding(
    'PP004',
    'error',
    target,
    'Cursor is non-deterministic',
    'Re-requesting the same cursor returned a different window. Clients retrying, refreshing or resuming get wrong data.',
    [`first response first item: ${firstItems[0] ?? '<empty>'}`, `replay first item: ${secondItems[0] ?? '<empty>'}`],
    'Cursors must encode a stable position (sort key + id) and the ordering must be deterministic.',
  );
}

export function pp005TieBreak(target: string, seqL: number, seqL1: number): Finding {
  return finding(
    'PP005',
    'error',
    target,
    'Sort ordering is ambiguous (missing tie-break)',
    `Walking with limit=${seqL > 0 ? 'L' : 'L'} and limit=L+1 produced different item sequences — rows with equal sort keys shuffle between requests.`,
    [`sequence with limit L  : first ${seqL} items differ from`, `sequence with limit L+1 : items moved across page boundaries`],
    'Add a unique tie-breaker to the ORDER BY (e.g. ORDER BY created_at, id).',
  );
}

export function pp006Boundary500(target: string, probe: string, status: number): Finding {
  return finding(
    'PP006',
    'error',
    target,
    `Boundary probe ${probe} returned ${status}`,
    'Invalid pagination input crashed the endpoint with a 5xx instead of being rejected with a 4xx. Attackers and bugs both love this.',
    [`probe: ${probe}`, `status: ${status}`],
    'Validate page/limit/cursor inputs and return 400 for malformed values.',
  );
}

export function pp007EmptyPageAnomaly(target: string, probe: string, status: number): Finding {
  return finding(
    'PP007',
    'warning',
    target,
    `Ambiguous empty page for ${probe}`,
    `The endpoint returned ${status} with an empty page where a contract decision is expected (reject, clamp or paginate) — clients cannot rely on this behavior.`,
    [`probe: ${probe}`, `status: ${status}`],
    'Decide the contract: reject limit=0 with 400, or clamp to a minimum of 1, and document it.',
  );
}
