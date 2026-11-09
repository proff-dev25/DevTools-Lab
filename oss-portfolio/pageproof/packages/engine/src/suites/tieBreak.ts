import { pp005TieBreak } from '../rules.js';
import { walkOffset, walkCursor } from './completeness.js';
import type {
  FetchImpl,
  Finding,
  InvariantResult,
  ProbeRequest,
  TargetConfig,
} from '../types.js';

/**
 * Tie-break audit: full walk with limit=L vs limit=L+1. A deterministic total order
 * (unique tie-breaker) yields identical sequences; ambiguous ordering does not.
 */
export async function tieBreakSuite(
  fetchImpl: FetchImpl,
  target: TargetConfig,
  requests: ProbeRequest[],
): Promise<{ result: InvariantResult; findings: Finding[] }> {
  const walkL =
    target.strategy === 'offset'
      ? await walkOffset(fetchImpl, target, target.limit, `tie-break walk (limit=${target.limit})`, requests)
      : await walkCursor(fetchImpl, target, target.limit, `tie-break walk (limit=${target.limit})`, requests);
  const walkL1 =
    target.strategy === 'offset'
      ? await walkOffset(fetchImpl, target, target.limit + 1, `tie-break walk (limit=${target.limit + 1})`, requests)
      : await walkCursor(fetchImpl, target, target.limit + 1, `tie-break walk (limit=${target.limit + 1})`, requests);

  const seqL = walkL.items.map((i) => i.itemId).join('\u0000');
  const seqL1 = walkL1.items.map((i) => i.itemId).join('\u0000');
  const stable = seqL === seqL1;

  const findings: Finding[] = [];
  if (!stable) {
    findings.push(pp005TieBreak(target.name, target.limit, target.limit + 1));
  }
  return {
    result: {
      invariant: 'Tie-break audit (deterministic order)',
      status: stable ? 'pass' : 'fail',
      findingIds: findings.map((f) => f.id),
      evidence: findings.flatMap((f) => f.evidence),
    },
    findings,
  };
}
