import { buildUrl, getPath } from '../paths.js';
import { pp001DuplicateItems, pp002TotalMismatch } from '../rules.js';
import type {
  FetchImpl,
  Finding,
  InvariantResult,
  ProbeRequest,
  TargetConfig,
  WalkItem,
  WalkResult,
} from '../types.js';

export function itemIdOf(item: unknown, idPath: string): string {
  const id = getPath(item, idPath);
  if (id !== undefined && id !== null) return String(id);
  return JSON.stringify(item).slice(0, 120);
}

async function fetchPage(
  fetchImpl: FetchImpl,
  url: string,
  requests: ProbeRequest[],
): Promise<{ json: unknown; items: unknown[] }> {
  const res = await fetchImpl(url, { method: 'GET' });
  requests.push({ url, method: 'GET', status: res.status, ok: res.status < 400, durationMs: 0 });
  const items = (getPath(res.json, 'items') as unknown[] | undefined) ?? [];
  return { json: res.json, items };
}

/** Offset walk: page=1..maxPages while pages are non-empty. */
export async function walkOffset(
  fetchImpl: FetchImpl,
  target: TargetConfig,
  limit: number,
  label: string,
  requests: ProbeRequest[],
): Promise<WalkResult> {
  const items: WalkItem[] = [];
  const pages: ProbeRequest[] = [];
  let total: number | undefined;

  for (let page = 1; page <= target.maxPages; page++) {
    const url = buildUrl(target.baseUrl, target.path, {
      [target.pageParam]: page,
      [target.limitParam]: limit,
    });
    const res = await fetchPage(fetchImpl, url, requests);
    pages.push(requests[requests.length - 1]!);
    const t = getPath(res.json, target.totalPath);
    if (typeof t === 'number') total = t;
    if (res.items.length === 0) break;
    res.items.forEach((item, i) => items.push({ page, index: i, itemId: itemIdOf(item, target.idPath) }));
    if (res.items.length < limit) break;
  }

  return finalizeWalk(label, pages, items, total);
}

/** Cursor walk: follow nextCursorPath until null / maxPages. */
export async function walkCursor(
  fetchImpl: FetchImpl,
  target: TargetConfig,
  limit: number,
  label: string,
  requests: ProbeRequest[],
): Promise<WalkResult> {
  const items: WalkItem[] = [];
  const pages: ProbeRequest[] = [];
  let total: number | undefined;
  let cursor: string | null = null;

  for (let page = 1; page <= target.maxPages; page++) {
    const url = buildUrl(target.baseUrl, target.path, {
      [target.cursorParam]: cursor,
      [target.limitParam]: limit,
    });
    const res = await fetchPage(fetchImpl, url, requests);
    pages.push(requests[requests.length - 1]!);
    const t = getPath(res.json, target.totalPath);
    if (typeof t === 'number') total = t;
    if (res.items.length === 0) break;
    res.items.forEach((item, i) => items.push({ page, index: i, itemId: itemIdOf(item, target.idPath) }));
    const next = getPath(res.json, target.nextCursorPath);
    cursor = next === null || next === undefined ? null : String(next);
    if (cursor === null) break;
  }

  return finalizeWalk(label, pages, items, total);
}

function finalizeWalk(
  label: string,
  pages: ProbeRequest[],
  items: WalkItem[],
  total?: number,
): WalkResult {
  const seen = new Map<string, number>();
  const duplicates: string[] = [];
  for (const it of items) {
    seen.set(it.itemId, (seen.get(it.itemId) ?? 0) + 1);
  }
  for (const [id, n] of seen) if (n > 1) duplicates.push(id);
  return {
    label,
    pages,
    items,
    duplicateIds: duplicates,
    unionCount: seen.size,
    total,
  };
}

/** Completeness suite: PP001 (dupes) + PP002 (total mismatch). */
export function completenessFindings(walk: WalkResult, targetName: string): Finding[] {
  const findings: Finding[] = [];
  if (walk.duplicateIds.length > 0) {
    const sample = walk.items
      .filter((it) => walk.duplicateIds.includes(it.itemId))
      .slice(0, 10)
      .map((it) => `item ${it.itemId} on page ${it.page} (index ${it.index})`);
    findings.push(pp001DuplicateItems(targetName, walk.label, walk.duplicateIds, sample));
  }
  if (typeof walk.total === 'number' && walk.unionCount !== walk.total) {
    findings.push(pp002TotalMismatch(targetName, walk.unionCount, walk.total));
  }
  return findings;
}

export function completenessInvariant(findings: Finding[]): InvariantResult {
  return {
    invariant: 'Completeness (no duplicates/skips, total consistent)',
    status: findings.length > 0 ? 'fail' : 'pass',
    findingIds: findings.map((f) => f.id),
    evidence: findings.flatMap((f) => f.evidence),
  };
}
