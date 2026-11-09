'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Report, ScenarioResult } from '../types';

const TABS = ['Scenarios', 'Timeline', 'Audit', 'Findings', 'Docs'] as const;
type Tab = (typeof TABS)[number];

export default function Home() {
  const [tab, setTab] = useState<Tab>('Scenarios');
  const [report, setReport] = useState<Report | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [paste, setPaste] = useState('');

  const loadReportText = useCallback((text: string, source: string) => {
    try {
      const parsed = JSON.parse(text) as Report;
      if (parsed.tool !== 'racebench' || !Array.isArray(parsed.scenarios)) {
        throw new Error('not a racebench report (missing tool/scenarios fields)');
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
            race<span className="accent">bench</span>
          </span>
          <span className="tagline">Concurrency property testing for your API</span>
          {report && (
            <span className="badge neutral mono" style={{ marginLeft: 'auto' }}>
              v{report.version} · schemaVersion {report.schemaVersion}
            </span>
          )}
        </div>
      </header>

      <main>
        <div role="tablist" aria-label="RaceBench views" className="tabs">
          {TABS.map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} className="tab" onClick={() => setTab(t)}>
              {t}
            </button>
          ))}
        </div>

        {loadError && <div className="error-box">{loadError}</div>}
        {!report && !loadError && <div className="empty">Loading engine report…</div>}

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
                  {report.scenarios.filter((s) => s.invariants.every((i) => i.status === 'pass')).length}
                </div>
                <div className="lbl">Proven scenarios</div>
              </div>
              <div className="stat">
                <div className="num">
                  {report.scenarios.reduce((n, s) => n + s.burst.length, 0)}
                </div>
                <div className="lbl">Requests fired</div>
              </div>
            </div>

            <div className="card">
              <h2>Load your own report</h2>
              <p className="sub">
                Generate yours with{' '}
                <code className="mono">racebench run --config racebench.scenarios.json --json</code>.
              </p>
              <div className="loader">
                <textarea
                  aria-label="Paste report JSON"
                  placeholder="Paste racebench --json output here…"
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

            {tab === 'Scenarios' && <ScenariosTab report={report} />}
            {tab === 'Timeline' && <TimelineTab report={report} />}
            {tab === 'Audit' && <AuditTab report={report} />}
            {tab === 'Findings' && <FindingsTab report={report} />}
            {tab === 'Docs' && <DocsTab />}
          </>
        )}
      </main>

      <footer className="footer">
        <div className="footer-inner">
          <span className="mono">
            racebench v{report?.version ?? '0.1.0'} · CLI ⇄ UI parity — rendered from engine report
            JSON
          </span>
          <span>MIT licensed · fixtures carry the planted-bug corpus</span>
        </div>
      </footer>
    </>
  );
}

function ScenariosTab({ report }: { report: Report }) {
  return (
    <div>
      {report.scenarios.map((s) => {
        const failed = s.invariants.filter((i) => i.status === 'fail').length;
        return (
          <div key={s.name} className="scenario-card">
            <div className="scenario-head">
              <span className="scenario-name">{s.name}</span>
              {failed > 0 ? (
                <span className="badge err">FAIL</span>
              ) : (
                <span className="badge ok">PASS</span>
              )}
              <span className="badge neutral mono">
                {s.burst.length} requests
              </span>
            </div>
            {s.description && <p className="sub" style={{ marginTop: 0 }}>{s.description}</p>}
            {s.invariants.map((inv, i) => (
              <div key={i} className={`inv ${inv.status === 'pass' ? 'pass' : 'fail'}`}>
                <span className="mark">{inv.status === 'pass' ? '✓ PASS' : '✗ FAIL'}</span>
                <span className="mono">{inv.spec.type}</span>
                <span className="evidence">{inv.evidence.join(' · ')}</span>
                {inv.findingIds.length > 0 && (
                  <span className="badge err">{inv.findingIds.join(', ')}</span>
                )}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function TimelineTab({ report }: { report: Report }) {
  const withBursts = report.scenarios.filter((s) => s.burst.length > 0);
  const [name, setName] = useState('');
  const scenario: ScenarioResult | undefined =
    withBursts.find((s) => s.name === name) ?? withBursts[0];
  const [windowMs, setWindowMs] = useState<number | null>(null);

  if (!scenario) return <div className="empty">No burst data in this report.</div>;

  const maxOffset = Math.max(...scenario.burst.map((b) => b.offsetMs), 1);
  const maxDuration = Math.max(...scenario.burst.map((b) => b.durationMs), 1);
  const window = windowMs ?? Math.min(maxOffset, 40);

  const visible = scenario.burst.filter(
    (b) => b.offsetMs <= window + maxDuration && b.offsetMs >= window - maxDuration,
  );
  const t0 = Math.max(0, window - 60);
  const t1 = window + 60;

  return (
    <div className="card">
      <h2>Request timeline</h2>
      <p className="sub">
        Each bar is one request: left = when it was dispatched, width = duration. Color = status
        class. Scrub through the burst to inspect the interleaving.
      </p>
      <div className="picker">
        {withBursts.map((s) => (
          <button
            key={s.name}
            className={`chip-btn${scenario.name === s.name ? ' active' : ''}`}
            onClick={() => {
              setName(s.name);
              setWindowMs(null);
            }}
          >
            {s.name}
          </button>
        ))}
      </div>
      <div className="scrub-row">
        <label htmlFor="scrub" style={{ color: 'var(--muted)', fontSize: 13 }}>
          scrub
        </label>
        <input
          id="scrub"
          type="range"
          min={0}
          max={Math.max(maxOffset, 1)}
          value={window}
          onChange={(e) => setWindowMs(Number(e.target.value))}
        />
        <span className="mono" style={{ color: 'var(--faint)' }}>
          t = {Math.round(window)}ms · {visible.length} in view
        </span>
      </div>
      <div className="timeline" role="img" aria-label="Request timeline">
        <div className="track">
          {visible.map((b) => {
            const left = ((b.offsetMs - t0) / (t1 - t0)) * 100;
            const width = Math.max((b.durationMs / (t1 - t0)) * 100, 0.4);
            if (left < -5 || left > 105) return null;
            const cls = b.status >= 500 ? 's5' : b.status >= 400 ? 's4' : 's2';
            return (
              <div
                key={b.index}
                className={`bar ${cls}`}
                style={{ left: `${Math.max(left, 0)}%`, width: `${width}%`, top: `${(b.index % 64) * 3.4 + 6}px` }}
                title={`#${b.index} · ${b.status} · ${b.durationMs}ms @ ${Math.round(b.offsetMs)}ms`}
              />
            );
          })}
        </div>
        <div className="axis">
          {Array.from({ length: 7 }, (_, i) => (
            <span key={i}>{Math.round(t0 + ((t1 - t0) * i) / 6)}ms</span>
          ))}
        </div>
      </div>
      <div className="legend">
        <span>
          <span className="swatch" style={{ background: 'var(--ok)' }} /> 2xx
        </span>
        <span>
          <span className="swatch" style={{ background: 'var(--warn)' }} /> 4xx
        </span>
        <span>
          <span className="swatch" style={{ background: 'var(--err)' }} /> 5xx
        </span>
        <span className="mono">total burst window ≈ {Math.round(maxOffset)}ms</span>
      </div>
    </div>
  );
}

function AuditTab({ report }: { report: Report }) {
  if (!report.audit) {
    return (
      <div className="card">
        <h2>Idempotency audit</h2>
        <div className="empty" style={{ marginTop: 12 }}>
          This report has no audit section. Run{' '}
          <code className="mono">racebench audit &lt;dir&gt; --json</code> and load it here.
        </div>
      </div>
    );
  }
  return (
    <div className="card">
      <h2>Idempotency audit</h2>
      <p className="sub">
        {report.audit.routesScanned} mutating routes scanned — guards found: idempotency keys,
        If-Match preconditions, upserts, transactions, row locks.
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Method</th>
              <th>Route</th>
              <th>Status</th>
              <th>Signals</th>
              <th>Location</th>
            </tr>
          </thead>
          <tbody>
            {report.audit.routes.map((r) => (
              <tr key={r.id}>
                <td className="mono">{r.method}</td>
                <td className="mono">{r.route}</td>
                <td>
                  {r.guarded ? (
                    <span className="badge ok">guarded</span>
                  ) : (
                    <span className="badge err">RB005</span>
                  )}
                </td>
                <td className="mono" style={{ color: 'var(--faint)' }}>
                  {r.signals.join(', ') || '—'}
                </td>
                <td className="mono" style={{ color: 'var(--faint)' }}>
                  {r.file}:{r.line}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FindingsTab({ report }: { report: Report }) {
  return (
    <div className="card">
      <h2>Findings</h2>
      <p className="sub">Every finding carries id, scenario, evidence and a fix recipe.</p>
      <div className="findings-list">
        {report.findings.map((f, i) => (
          <div key={`${f.id}-${i}`} className={`finding ${f.severity}`}>
            <div className="head">
              <span className="id">{f.id}</span>
              <span className={`badge ${f.severity}`}>{f.severity}</span>
              <span className="title">{f.title}</span>
              {f.scenario && <span className="loc">[{f.scenario}]</span>}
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
        Double-submit coupons, lost-update counters, overdrafts, duplicate receipts — every
        production system has concurrency bugs and almost nobody tests for them, because writing
        concurrency tests by hand is miserable. RaceBench makes it declarative: describe the burst
        and the invariant once, and let the runner fire 50 parallel requests and prove the invariant
        holds (or show exactly how it broke).
      </p>
      <h3>How to run</h3>
      <pre>{`bun install
# start the bundled buggy fixture API
bun fixtures/demo-api/src/server.ts --port 3102
# run the 6 scenarios (4 planted bugs fail, 2 positive controls pass)
bun packages/cli/src/index.ts run --config racebench.scenarios.json

# audit a repo for mutating endpoints without concurrency guards
bun packages/cli/src/index.ts audit fixtures/demo-app

# write specs for your own API
bun packages/cli/src/index.ts init`}</pre>
      <h3>How it works</h3>
      <p>
        A worker-pool burst runner fires <code>count</code> requests with <code>concurrency</code>{' '}
        lanes, records per-request status/timing, then evaluates invariants: <strong>exact-count</strong>{' '}
        (state must equal 2xx count), <strong>unique</strong> (no duplicate identifiers),{' '}
        <strong>monotonic</strong> (sequences strictly increase), <strong>floor</strong> (state never
        drops below a bound). The audit mode scans routes for guard signals (idempotency key,
        If-Match, ON CONFLICT, transactions, row locks).
      </p>
      <h3>How it helps developers</h3>
      <ul>
        <li>Prove concurrency fixes actually fix: re-run the scenario after the patch.</li>
        <li>Catch double-spend shapes (stale check-then-act) in CI, not in production.</li>
        <li>Audit every mutating endpoint for idempotency gaps as a PR gate.</li>
        <li>Timeline scrubber shows the interleaving that broke the invariant.</li>
      </ul>
      <h3>Features</h3>
      <ul>
        <li>Declarative scenario specs (JSON) with setup → burst → invariants</li>
        <li>4 invariant types, 7 stable finding ids (RB001–RB007)</li>
        <li>Worker-pool burst runner with per-request timeline data</li>
        <li>ts-morph audit for Express/Nest-style mutating routes</li>
        <li>SARIF 2.1.0, JSON, human tables; baselines; exit-code gate; GitHub Action</li>
        <li>Timeline-scrubber dashboard (this UI) fed by engine JSON</li>
      </ul>
      <h3>Exit codes</h3>
      <ul>
        <li><code>0</code> all invariants hold · <code>1</code> findings ≥ --fail-on · <code>2</code> config/connection error</li>
      </ul>
    </div>
  );
}
