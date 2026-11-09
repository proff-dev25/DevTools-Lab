import { getPath } from '../types.js';
import type { FetchImpl } from '../types.js';
import { rb001ExactCountViolation, rb002UniqueViolation, rb003FloorViolation, rb004MonotonicViolation } from '../rules.js';
import type { Finding, InvariantResult, InvariantSpec } from '../types.js';

function histogram(statuses: number[]): string {
  const counts = new Map<number, number>();
  for (const s of statuses) counts.set(s, (counts.get(s) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => a[0] - b[0]).map(([s, n]) => `${s}×${n}`).join(', ');
}

async function getJson(fetchImpl: FetchImpl, url: string): Promise<unknown> {
  const res = await fetchImpl(url, { method: 'GET' });
  try {
    return JSON.parse(res.body);
  } catch {
    return null;
  }
}

export interface InvariantOutcome {
  results: InvariantResult[];
  findings: Finding[];
}

/** Evaluate every invariant over a completed burst. Pure over collected responses. */
export async function evaluateInvariants(
  fetchImpl: FetchImpl,
  scenario: string,
  specs: InvariantSpec[],
  burstResponses: Array<{ index: number; status: number; body: string }>,
  baseUrl = '',
): Promise<InvariantOutcome> {
  const resolveUrl = (u: string): string => (u.startsWith('http') ? u : `${baseUrl.replace(/\/+$/, '')}${u}`);
  const results: InvariantResult[] = [];
  const findings: Finding[] = [];
  const ok2xx = burstResponses.filter((r) => r.status >= 200 && r.status < 300);
  const hist = histogram(burstResponses.map((r) => r.status));

  for (const spec of specs) {
    if (spec.type === 'exact-count') {
      const doc = await getJson(fetchImpl, resolveUrl(spec.getUrl));
      const actual = getPath(doc, spec.field);
      const pass = actual === ok2xx.length;
      const result: InvariantResult = {
        spec,
        status: pass ? 'pass' : 'fail',
        findingIds: [],
        evidence: [`2xx count: ${ok2xx.length}`, `${spec.field}: ${String(actual)}`, `statuses: ${hist}`],
      };
      if (!pass) {
        const f = rb001ExactCountViolation(scenario, ok2xx.length, actual, hist);
        result.findingIds.push(f.id);
        findings.push(f);
      }
      results.push(result);
    } else if (spec.type === 'unique') {
      const values = new Map<string, number>();
      let missing = 0;
      for (const r of ok2xx) {
        let body: unknown = null;
        try {
          body = JSON.parse(r.body);
        } catch {
          body = null;
        }
        const v = getPath(body, spec.field);
        if (v === undefined || v === null) {
          missing += 1;
          continue;
        }
        const key = String(v);
        values.set(key, (values.get(key) ?? 0) + 1);
      }
      const dupes = [...values.entries()].filter(([, n]) => n > 1);
      const pass = dupes.length === 0 && missing === 0;
      const result: InvariantResult = {
        spec,
        status: pass ? 'pass' : 'fail',
        findingIds: [],
        evidence: [
          `unique values: ${values.size}`,
          `2xx responses: ${ok2xx.length}`,
          ...(missing > 0 ? [`missing ${spec.field}: ${missing}`] : []),
          ...dupes.slice(0, 5).map(([v, n]) => `"${v}" ×${n}`),
        ],
      };
      if (!pass) {
        const f = rb002UniqueViolation(scenario, dupes);
        result.findingIds.push(f.id);
        findings.push(f);
      }
      results.push(result);
    } else if (spec.type === 'monotonic') {
      // field = "<arrayPath>.<itemField>" — e.g. "events.seq" reads GET doc.events[*].seq
      const lastDot = spec.field.lastIndexOf('.');
      const arrayPath = lastDot > 0 ? spec.field.slice(0, lastDot) : '';
      const itemField = lastDot > 0 ? spec.field.slice(lastDot + 1) : spec.field;
      const doc = await getJson(fetchImpl, resolveUrl(spec.getUrl));
      const candidate = arrayPath ? getPath(doc, arrayPath) : doc;
      const arr = Array.isArray(candidate) ? candidate : [];
      const list = arr.map((item) => getPath(item, itemField));
      const violations: string[] = [];
      for (let i = 1; i < list.length; i++) {
        const prev = list[i - 1];
        const cur = list[i];
        if (typeof prev === 'number' && typeof cur === 'number') {
          if (cur <= prev) violations.push(`#${i - 1}:${prev} → #${i}:${cur}`);
        } else if (String(cur) <= String(prev)) {
          violations.push(`#${i - 1}:"${String(prev)}" → #${i}:"${String(cur)}"`);
        }
      }
      const pass = violations.length === 0;
      const result: InvariantResult = {
        spec,
        status: pass ? 'pass' : 'fail',
        findingIds: [],
        evidence: [`items: ${list.length}`, ...violations.slice(0, 5)],
      };
      if (!pass) {
        const f = rb004MonotonicViolation(scenario, spec.field, violations);
        result.findingIds.push(f.id);
        findings.push(f);
      }
      results.push(result);
    } else if (spec.type === 'floor') {
      const doc = await getJson(fetchImpl, resolveUrl(spec.getUrl));
      const actual = getPath(doc, spec.field);
      const pass = typeof actual === 'number' ? actual >= spec.min : Number(actual) >= spec.min;
      const result: InvariantResult = {
        spec,
        status: pass ? 'pass' : 'fail',
        findingIds: [],
        evidence: [`${spec.field}: ${String(actual)}`, `floor: ${spec.min}`, `statuses: ${hist}`],
      };
      if (!pass) {
        const f = rb003FloorViolation(scenario, spec.field, spec.min, actual);
        result.findingIds.push(f.id);
        findings.push(f);
      }
      results.push(result);
    }
  }

  return { results, findings };
}

export { histogram };
