'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Report, TargetResult, WalkResult } from '../types';

const TABS = ['Runs', 'RowDiff', 'Boundary', 'Findings', 'Docs'] as const;
type Tab = (typeof TABS)[number];

export default function Home() {
  const [tab, setTab] = useState<Tab>('Runs');
  const [report, setReport] = useState<Report | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [paste, setPaste] = useState('');

  const loadReportText = useCallback((text: string, source: string) => {
    try {
      const parsed = JSON.parse(text) as Report;
      if (parsed.tool !== 'pageproof' || !Array.isArray(parsed.targets)) {
        throw new Error('not a pageproof report (missing tool/targets fields)');
      }
      setReport(parsed);
      setLoadError(null);
    } catch (err) {
      setLoadError(`${source}: ${(err as Error).message}`);
    }
  }, []);

  useEffect(() => {
    fetch('/report.sample.json')
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.text();
      })
      .then((t) => loadReportText(t, 'report.sample.json'))
      .catch((err) => setLoadError(`report.sample.json: ${(err as Error).message}`));
  }, [loadReportText]);

  return (
    <>
      <header className="header">
        <div className="header-inner">
          <span className="logo">
            page<span className="accent">proof</span>
          </span>
          <span className="tagline">Pagination correctness prover</span>
          {report && (
            <span className="badge neutral mono" style={{ marginLeft: 'auto' }}>
              v{report.version} · schemaVersion {report.schemaVersion} · {report.targets.length}{' '}
              targets
            </span>
          )}
        </div>
      </header>

      <main>
        <div role="tablist" aria-label="PageProof views" className="tabs">
          {TABS.map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} className="tab" onClick={() => setTab(t)}>
              {t}
            </button>
          ))}
        </div>

        {loadError && <div className="error-box">{loadError}</div>}
        {!report && !loadError && <div className="empty">Loading engine probe report…</div>}

        {report && (
          <>
            <div className="stats">
              <div className="stat err">
                <div className="num">{report.summary.errors}</div>
                <div className="lbl">Errors</div>
              </div>
              <div className="stat warn">
                <div className="num">{report.summary.warnings}</div>
                <div className="lbl">Warnings</div>
              </div>
              <div className="stat">
                <div className="num" style={{ color: 'var(--ok)' }}>
                  {report.targets.filter((t) => t.findings.length === 0).length}
                </div>
                <div className="lbl">Proven targets</div>
              </div>
              <div className="stat">
                <div className="num">{report.targets.reduce((n, t) => n + t.requests.length, 0)}</div>
                <div className="lbl">HTTP requests</div>
              </div>
            </div>

            <div className="card">
              <h2>Load your own report</h2>
              <p className="sub">
                Generate yours with <code className="mono">pageproof probe --config pageproof.config.json --json</code>{' '}
                and paste it here — this dashboard renders engine JSON only.
              </p>
              <div className="loader">
                <textarea
                  aria-label="Paste report JSON"
                  placeholder="Paste pageproof --json output here…"
                  value={paste}
                  onChange={(e) => setPaste(e.target.value)}
                />
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <button className="btn" onClick={() => loadReportText(paste, 'pasted JSON')}>
                    Load pasted JSON
                  </button>
                  <input
                    type="file"
                    accept="application/json"
                    aria-label="Upload report JSON file"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      file.text().then((t) => loadReportText(t, file.name));
                    }}
                  />
                </div>
              </div>
            </div>

            {tab === 'Runs' && <RunsTab report={report} />}
            {tab === 'RowDiff' && <RowDiffTab report={report} />}
            {tab === 'Boundary' && <BoundaryTab report={report} />}
            {tab === 'Findings' && <FindingsTab report={report} />}
            {tab === 'Docs' && <DocsTab />}
          </>
        )}
      </main>

      <footer className="footer">
        <div className="footer-inner">
          <span className="mono">
            pageproof v{report?.version ?? '0.1.0'} · CLI ⇄ UI parity — rendered from engine probe
            report JSON
          </span>
          <span>MIT licensed · fixtures carry the planted-bug corpus</span>
        </div>
      </footer>
    </>
  );
}

function RunsTab({ report }: { report: Report }) {
  return (
    <div>
      {report.targets.map((t) => (
        <div key={t.name} className="target-card">
          <div className="target-head">
            <span className="target-name">{t.name}</span>
            <span className="badge neutral mono">{t.strategy}</span>
            <span className="badge neutral mono">{t.path}</span>
            {t.findings.length === 0 ? (
              <span className="badge ok">proven</span>
            ) : (
              <span className="badge err">{t.findings.length} finding(s)</span>
            )}
          </div>
          <div className="inv-grid">
            {t.invariants.map((inv) => (
              <div key={inv.invariant} className={`inv ${inv.status === 'pass' ? 'pass' : inv.status === 'fail' ? 'fail' : 'na'}`}>
                <span className="mark">
                  {inv.status === 'pass' ? 'PASS' : inv.status === 'fail' ? 'FAIL' : 'n/a'}
                </span>
                <span>{inv.invariant}</span>
                {inv.findingIds.length > 0 && <span className="ids">{inv.findingIds.join(', ')}</span>}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function RowDiffTab({ report }: { report: Report }) {
  const withWalks = useMemo(
    () => report.targets.filter((t) => t.walks.some((w) => w.items.length > 0)),
    [report],
  );
  const [targetName, setTargetName] = useState<string>('');
  const [walkLabel, setWalkLabel] = useState<string>('');
  const target: TargetResult | undefined =
    withWalks.find((t) => t.name === targetName) ?? withWalks[0];
  const walk: WalkResult | undefined = useMemo(() => {
    if (!target) return undefined;
    return (
      target.walks.find((w) => w.label === walkLabel && w.items.length > 0) ??
      target.walks.find((w) => w.items.length > 0) ??
      target.walks[0]
    );
  }, [target, walkLabel]);

  if (!withWalks.length) {
    return <div className="empty">No walk data in this report.</div>;
  }

  const pages = new Map<number, typeof walk extends undefined ? never : NonNullable<typeof walk>['items']>();
  for (const item of walk?.items ?? []) {
    if (!pages.has(item.page)) pages.set(item.page, []);
    pages.get(item.page)!.push(item);
  }
  const dupeIds = new Set(walk?.duplicateIds ?? []);
  const isMutationWalk = (walk?.label ?? '').startsWith('mutation');

  return (
    <div className="card">
      <h2>Row diff — what the reader actually saw</h2>
      <p className="sub">
        Every row the probe collected, page by page. Duplicates pulse rose; the mutation probe row is
        violet. {isMutationWalk ? 'This is the mutation walk (a row was inserted mid-walk).' : ''}
      </p>
      <div className="walk-picker">
        {withWalks.map((t) => (
          <button
            key={t.name}
            className={`chip-btn${target?.name === t.name ? ' active' : ''}`}
            onClick={() => {
              setTargetName(t.name);
              setWalkLabel('');
            }}
          >
            {t.name}
          </button>
        ))}
        {target && target.walks.filter((w) => w.items.length > 0).length > 1 && (
          <select
            aria-label="Choose walk"
            className="chip-btn"
            value={walk?.label ?? ''}
            onChange={(e) => setWalkLabel(e.target.value)}
          >
            {target.walks
              .filter((w) => w.items.length > 0)
              .map((w) => (
                <option key={w.label} value={w.label}>
                  {w.label}
                </option>
              ))}
          </select>
        )}
      </div>
      <div className="rows">
        {[...pages.entries()].map(([page, items]) => (
          <div key={page}>
            <div className="page-label">page {page}</div>
            {items.map((it, i) => {
              const isMutation = it.itemId === 'aa-mutation-probe';
              const isDupe = dupeIds.has(it.itemId);
              return (
                <div
                  key={`${page}-${it.index}-${i}`}
                  className={`row${isMutation ? ' mutation' : isDupe ? ' dupe' : ''}`}
                >
                  <span className="idx">#{it.index + 1}</span>
                  <span>{it.itemId}</span>
                  {isDupe && <span className="badge err">duplicate</span>}
                  {isMutation && <span className="badge info">mutation probe</span>}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div className="legend">
        <span>
          <span className="swatch" style={{ background: 'rgba(244,63,94,0.4)' }} /> duplicate — the
          same row seen twice
        </span>
        <span>
          <span className="swatch" style={{ background: 'rgba(139,92,246,0.4)' }} /> mutation probe
          row
        </span>
        <span className="mono">
          union {walk?.unionCount ?? 0}
          {typeof walk?.total === 'number' ? ` / total ${walk.total}` : ''}
        </span>
      </div>
    </div>
  );
}

function BoundaryTab({ report }: { report: Report }) {
  return (
    <div className="card">
      <h2>Boundary probes</h2>
      <p className="sub">page 0 / −1 / abc / ∞, limit 0 / 1 / 100000, garbage cursors — 4xx is correct, 5xx is a bug.</p>
      {report.targets.map((t) => (
        <div key={t.name} style={{ marginBottom: 18 }}>
          <div className="target-head" style={{ marginBottom: 6 }}>
            <span className="target-name">{t.name}</span>
          </div>
          <div className="table-wrap" style={{ maxHeight: 260 }}>
            <table>
              <thead>
                <tr>
                  <th>Probe</th>
                  <th>Status</th>
                  <th>Verdict</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {t.probes.map((p) => (
                  <tr key={p.name}>
                    <td className="mono">{p.name}</td>
                    <td>
                      <span
                        className={`badge ${
                          p.verdict === 'server-error' ? 'err' : p.verdict === 'rejected' ? 'neutral' : p.verdict === 'ambiguous' ? 'warn' : 'ok'
                        }`}
                      >
                        {p.status}
                      </span>
                    </td>
                    <td>{p.verdict}</td>
                    <td className="mono" style={{ color: 'var(--faint)' }}>
                      {p.note ?? ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  );
}

function FindingsTab({ report }: { report: Report }) {
  return (
    <div className="card">
      <h2>Findings</h2>
      <p className="sub">Every finding carries id, target, evidence and a fix recipe.</p>
      <div className="findings-list">
        {report.findings.map((f, i) => (
          <div key={`${f.id}-${i}`} className={`finding ${f.severity}`}>
            <div className="head">
              <span className="id">{f.id}</span>
              <span className={`badge ${f.severity}`}>{f.severity}</span>
              <span className="title">{f.title}</span>
              <span className="loc">[{f.target}]</span>
            </div>
            <div className="detail">{f.detail}</div>
            {f.evidence.length > 0 && <div className="detail mono">{f.evidence.join(' · ')}</div>}
            <div className="fix">{f.fix}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function DocsTab() {
  return (
    <div className="card docs">
      <h3>Purpose</h3>
      <p>
        PageProof proves your API pagination is <em>correct</em>, not just fast. It walks your
        paginated endpoints and checks five invariant suites — including paging through a live
        concurrent mutation — the bug class that silently skips and duplicates rows in production.
      </p>
      <h3>How to run</h3>
      <pre>{`bun install
# start the bundled buggy fixture API
bun fixtures/demo-api/src/server.ts --port 3101
# probe it
bun packages/cli/src/index.ts probe --config pageproof.config.json

# target your own API
bun packages/cli/src/index.ts init        # writes pageproof.config.json
# edit targets, then:
bun packages/cli/src/index.ts probe --config pageproof.config.json`}</pre>
      <h3>How it works</h3>
      <p>
        A pure engine runs five suites over an injectable HTTP client: <strong>Completeness</strong>{' '}
        (full walk → no dupes/skips, total consistent), <strong>Stability under mutation</strong>{' '}
        (inserts a row mid-walk → catches offset shift), <strong>Cursor soundness</strong> (same
        cursor twice → same window), <strong>Tie-break audit</strong> (limit L vs L+1 sequences), and{' '}
        <strong>Boundary probes</strong> (page 0/−1/abc/∞, limit 0/1/100000, garbage cursors → 4xx
        not 5xx).
      </p>
      <h3>How it helps developers</h3>
      <ul>
        <li>Pre-merge pagination regression gate in CI — before users see double-charged carts.</li>
        <li>Proof, not vibes: the exact duplicated/skipped rows are in the report.</li>
        <li>Positive controls included: correct keyset pagination passes all suites.</li>
        <li>Boundary hardening: malformed input must 4xx, never 500.</li>
      </ul>
      <h3>Features</h3>
      <ul>
        <li>5 invariant suites, 7 stable finding ids (PP001–PP007)</li>
        <li>Offset and cursor strategies, per-target config (dot paths, limits, mutation hooks)</li>
        <li>Deterministic findings against deterministic targets</li>
        <li>SARIF 2.1.0 + JSON + human tables, baselines, exit-code gate, GitHub Action</li>
        <li>Animated row-diff dashboard (this UI) fed by engine JSON</li>
      </ul>
      <h3>Exit codes</h3>
      <ul>
        <li><code>0</code> all invariants hold</li>
        <li><code>1</code> findings at/above --fail-on</li>
        <li><code>2</code> config/connection error</li>
      </ul>
    </div>
  );
}
