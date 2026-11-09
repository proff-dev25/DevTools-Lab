import { buildUrl, getPath } from '../paths.js';
import { pp003MutationInstability } from '../rules.js';
import { itemIdOf, walkOffset, walkCursor } from './completeness.js';
import type {
  FetchImpl,
  Finding,
  InvariantResult,
  ProbeRequest,
  TargetConfig,
  WalkItem,
  WalkResult,
} from '../types.js';

export const MUTATION_ID = 'aa-mutation-probe';

/**
 * Stability-under-mutation suite: walk with no mutation (baseline), then insert a
 * row mid-walk and walk again. Offset paginators shift → duplicates/skips; keyset
 * paginators stay coherent.
 */
export async function stabilitySuite(
  fetchImpl: FetchImpl,
  target: TargetConfig,
  requests: ProbeRequest[],
): Promise<{ result: InvariantResult; findings: Finding[]; walks: WalkResult[] }> {
  const mutation = target.mutation;
  if (!mutation) {
    return {
      result: { invariant: 'Stability under mutation', status: 'n/a', findingIds: [], evidence: [] },
      findings: [],
      walks: [],
    };
  }

  // Pre-clean any leftover mutation probe from a previously crashed run → idempotent.
  if (mutation.deleteUrl) {
    try {
      await fetchImpl(mutation.deleteUrl, { method: mutation.deleteMethod || 'DELETE' });
    } catch {
      /* cleanup is best-effort */
    }
  }

  const baseline =
    target.strategy === 'offset'
      ? await walkOffset(fetchImpl, target, target.limit, 'baseline walk', requests)
      : await walkCursor(fetchImpl, target, target.limit, 'baseline walk', requests);

  // Mutation walk: page 1 first, THEN insert at head, then continue walking.
  const mutationItems: WalkItem[] = [];
  const mutationPages: ProbeRequest[] = [];
  let cursor: string | null = null;

  const firstUrl =
    target.strategy === 'offset'
      ? buildUrl(target.baseUrl, target.path, {
          [target.pageParam]: 1,
          [target.limitParam]: target.limit,
        })
      : buildUrl(target.baseUrl, target.path, { [target.limitParam]: target.limit });
  const first = await fetchImpl(firstUrl, { method: 'GET' });
  const firstItems = (getPath(first.json, target.itemsPath) as unknown[] | undefined) ?? [];
  firstItems.forEach((item, i) =>
    mutationItems.push({ page: 1, index: i, itemId: itemIdOf(item, target.idPath) }),
  );

  if (target.strategy === 'cursor') {
    const next = getPath(first.json, target.nextCursorPath);
    cursor = next === null || next === undefined ? null : String(next);
  }

  const mutateRes = await fetchImpl(mutation.mutateUrl, {
    method: mutation.mutateMethod || 'POST',
  });
  mutationPages.push({
    url: mutation.mutateUrl,
    method: mutation.mutateMethod || 'POST',
    status: mutateRes.status,
    ok: mutateRes.status < 400,
    durationMs: 0,
  });
  requests.push(mutationPages[0]!);

  for (let page = 2; page <= target.maxPages; page++) {
    const url =
      target.strategy === 'offset'
        ? buildUrl(target.baseUrl, target.path, {
            [target.pageParam]: page,
            [target.limitParam]: target.limit,
          })
        : buildUrl(target.baseUrl, target.path, {
            [target.cursorParam]: cursor,
            [target.limitParam]: target.limit,
          });
    const res = await fetchImpl(url, { method: 'GET' });
    mutationPages.push({
      url,
      method: 'GET',
      status: res.status,
      ok: res.status < 400,
      durationMs: 0,
    });
    requests.push(mutationPages[mutationPages.length - 1]!);
    const items = (getPath(res.json, target.itemsPath) as unknown[] | undefined) ?? [];
    if (items.length === 0) break;
    items.forEach((item, i) =>
      mutationItems.push({ page, index: i, itemId: itemIdOf(item, target.idPath) }),
    );
    if (target.strategy === 'cursor') {
      const next = getPath(res.json, target.nextCursorPath);
      cursor = next === null || next === undefined ? null : String(next);
      if (cursor === null) break;
    } else if (items.length < target.limit) {
      break;
    }
  }

  if (mutation.deleteUrl) {
    await fetchImpl(mutation.deleteUrl, { method: mutation.deleteMethod || 'DELETE' });
  }

  const baselineIds = new Set(
    baseline.items.filter((i) => i.itemId !== MUTATION_ID).map((i) => i.itemId),
  );
  const mutatedCounts = new Map<string, number>();
  for (const it of mutationItems) {
    if (it.itemId === MUTATION_ID) continue;
    mutatedCounts.set(it.itemId, (mutatedCounts.get(it.itemId) ?? 0) + 1);
  }
  const duplicated = [...mutatedCounts.entries()].filter(([, n]) => n > 1).map(([id]) => id);
  const missing = [...baselineIds].filter((id) => !mutatedCounts.has(id));

  const mutationWalk: WalkResult = {
    label: 'mutation walk (insert at head mid-walk)',
    pages: mutationPages,
    items: mutationItems,
    duplicateIds: duplicated,
    unionCount: mutatedCounts.size,
  };

  const findings: Finding[] = [];
  if (duplicated.length > 0 || missing.length > 0) {
    findings.push(pp003MutationInstability(target.name, missing, duplicated));
  }

  return {
    result: {
      invariant: 'Stability under mutation',
      status: findings.length > 0 ? 'fail' : 'pass',
      findingIds: findings.map((f) => f.id),
      evidence: findings.flatMap((f) => f.evidence),
    },
    findings,
    walks: [baseline, mutationWalk],
  };
}
