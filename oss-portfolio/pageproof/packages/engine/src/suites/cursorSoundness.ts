import { buildUrl, getPath } from '../paths.js';
import { pp004CursorNondeterminism } from '../rules.js';
import { itemIdOf } from './completeness.js';
import type {
  FetchImpl,
  Finding,
  InvariantResult,
  ProbeRequest,
  TargetConfig,
} from '../types.js';

/**
 * Cursor soundness: re-request the same cursor+limit twice → windows must be identical.
 */
export async function cursorSoundnessSuite(
  fetchImpl: FetchImpl,
  target: TargetConfig,
  requests: ProbeRequest[],
): Promise<{ result: InvariantResult; findings: Finding[] }> {
  if (target.strategy !== 'cursor') {
    return {
      result: { invariant: 'Cursor soundness (same cursor → same window)', status: 'n/a', findingIds: [], evidence: [] },
      findings: [],
    };
  }

  const pageUrl = buildUrl(target.baseUrl, target.path, { [target.limitParam]: target.limit });
  const first = await fetchImpl(pageUrl, { method: 'GET' });
  const next = getPath(first.json, target.nextCursorPath);
  if (next === null || next === undefined) {
    return {
      result: { invariant: 'Cursor soundness (same cursor → same window)', status: 'pass', findingIds: [], evidence: [] },
      findings: [],
    };
  }
  const cursor = String(next);

  const snapshot = async (): Promise<{ ids: string[]; canonical: string }> => {
    const url = buildUrl(target.baseUrl, target.path, {
      [target.cursorParam]: cursor,
      [target.limitParam]: target.limit,
    });
    const res = await fetchImpl(url, { method: 'GET' });
    requests.push({ url, method: 'GET', status: res.status, ok: res.status < 400, durationMs: 0 });
    const items = (getPath(res.json, target.itemsPath) as unknown[] | undefined) ?? [];
    const ids = items.map((it) => itemIdOf(it, target.idPath));
    return { ids, canonical: JSON.stringify(ids) };
  };

  const a = await snapshot();
  const b = await snapshot();
  const stable = a.canonical === b.canonical;

  const findings: Finding[] = [];
  if (!stable) {
    findings.push(pp004CursorNondeterminism(target.name, a.ids, b.ids));
  }
  return {
    result: {
      invariant: 'Cursor soundness (same cursor → same window)',
      status: stable ? 'pass' : 'fail',
      findingIds: findings.map((f) => f.id),
      evidence: findings.flatMap((f) => f.evidence),
    },
    findings,
  };
}
