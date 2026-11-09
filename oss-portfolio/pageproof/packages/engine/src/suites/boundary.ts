import { buildUrl } from '../paths.js';
import { pp006Boundary500, pp007EmptyPageAnomaly } from '../rules.js';
import { getPath } from '../paths.js';
import type {
  FetchImpl,
  Finding,
  ProbeRequest,
  ProbeRow,
  ProbeVerdict,
  TargetConfig,
} from '../types.js';

/**
 * Boundary probes: page 0 / negative / non-numeric / huge, limit 0 / 1 / huge,
 * garbage cursors. Correct APIs answer 2xx (sane) or 4xx (rejected) — never 5xx.
 */
export async function boundarySuite(
  fetchImpl: FetchImpl,
  target: TargetConfig,
  requests: ProbeRequest[],
): Promise<{ rows: ProbeRow[]; findings: Finding[] }> {
  const probes: Array<{ name: string; params: Record<string, string | number> }> =
    target.strategy === 'offset'
      ? [
          { name: 'page=0', params: { [target.pageParam]: 0, [target.limitParam]: target.limit } },
          { name: 'page=-1', params: { [target.pageParam]: -1, [target.limitParam]: target.limit } },
          { name: 'page=abc', params: { [target.pageParam]: 'abc', [target.limitParam]: target.limit } },
          { name: 'page=999999', params: { [target.pageParam]: 999999, [target.limitParam]: target.limit } },
          { name: 'limit=0', params: { [target.pageParam]: 1, [target.limitParam]: 0 } },
          { name: 'limit=1', params: { [target.pageParam]: 1, [target.limitParam]: 1 } },
          { name: 'limit=100000', params: { [target.pageParam]: 1, [target.limitParam]: 100000 } },
        ]
      : [
          { name: 'cursor=zzz-invalid', params: { [target.cursorParam]: 'zzz-invalid', [target.limitParam]: target.limit } },
          { name: 'limit=0', params: { [target.limitParam]: 0 } },
          { name: 'limit=1', params: { [target.limitParam]: 1 } },
          { name: 'limit=100000', params: { [target.limitParam]: 100000 } },
        ];

  const rows: ProbeRow[] = [];
  const findings: Finding[] = [];

  for (const probe of probes) {
    const url = buildUrl(target.baseUrl, target.path, probe.params);
    const res = await fetchImpl(url, { method: 'GET' });
    requests.push({ url, method: 'GET', status: res.status, ok: res.status < 400, durationMs: 0 });

    let verdict: ProbeVerdict;
    let note: string | undefined;
    if (res.status >= 500) {
      verdict = 'server-error';
      findings.push(pp006Boundary500(target.name, probe.name, res.status));
    } else if (res.status >= 400) {
      verdict = 'rejected';
      note = '4xx — correctly rejected';
    } else {
      const items = (getPath(res.json, target.itemsPath) as unknown[] | undefined) ?? [];
      if (probe.name.startsWith('limit=0') && items.length === 0) {
        verdict = 'ambiguous';
        findings.push(pp007EmptyPageAnomaly(target.name, probe.name, res.status));
        note = '200 + empty page for limit=0 — ambiguous contract';
      } else {
        verdict = 'ok';
        note = `${items.length} item(s)`;
      }
    }
    rows.push({ name: probe.name, url, status: res.status, verdict, note });
  }

  return { rows, findings };
}
