'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Finding, MatrixRow, Report, Severity } from '../types';

const SOURCE_COLUMNS: Array<{ key: string; label: string }> = [
  { key: 'env-example', label: 'EX' },
  { key: 'env', label: 'ENV' },
  { key: 'env-local', label: 'LOCAL' },
  { key: 'compose', label: 'COMPOSE' },
  { key: 'dockerfile', label: 'DOCKER' },
  { key: 'workflows', label: 'CI' },
];

const TABS = ['Matrix', 'Findings', 'Schema', 'Docs'] as const;
type Tab = (typeof TABS)[number];

export default function Home() {
  const [tab, setTab] = useState<Tab>('Matrix');
  const [report, setReport] = useState<Report | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [paste, setPaste] = useState('');
  const [filter, setFilter] = useState<Severity | 'all'>('all');

  const loadReportText = useCallback((text: string, source: string) => {
    try {
      const parsed = JSON.parse(text) as Report;
      if (parsed.tool !== 'envledger' || typeof parsed.matrix !== 'object') {
        throw new Error('not an envledger report (missing tool/matrix fields)');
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
      .then((text) => loadReportText(text, 'report.sample.json'))
      .catch((err) => setLoadError(`report.sample.json: ${(err as Error).message}`));
  }, [loadReportText]);

  const findings = useMemo(() => {
    if (!report) return [];
    return filter === 'all' ? report.findings : report.findings.filter((f) => f.severity === filter);
  }, [report, filter]);

  return (
    <>
      <header className="header">
        <div className="header-inner">
          <span className="logo">
            env<span className="accent">ledger</span>
          </span>
          <span className="tagline">The environment-variable contract auditor</span>
          {report && (
            <span className="badge neutral mono" style={{ marginLeft: 'auto' }}>
              v{report.version} · schemaVersion {report.schemaVersion} · {report.filesScanned} files
            </span>
          )}
        </div>
      </header>

      <main>
        <div role="tablist" aria-label="EnvLedger views" className="tabs">
          {TABS.map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              className="tab"
              onClick={() => setTab(t)}
            >
              {t}
            </button>
          ))}
        </div>

        {loadError && <div className="error-box">{loadError}</div>}

        {!report && !loadError && <div className="empty">Loading engine report…</div>}

        {report && (
          <>
            <div className="stats">
              <div className="stat">
                <div className="num">{report.matrix.length}</div>
                <div className="lbl">Variables</div>
              </div>
              <div className="stat">
                <div className="num" style={{ color: 'var(--ok)' }}>
                  {report.matrix.filter((r) => r.used).length}
                </div>
                <div className="lbl">Used in code</div>
              </div>
              <div className="stat err">
                <div className="num">{report.summary.errors}</div>
                <div className="lbl">Errors</div>
              </div>
              <div className="stat warn">
                <div className="num">{report.summary.warnings}</div>
                <div className="lbl">Warnings</div>
              </div>
              <div className="stat info">
                <div className="num">{report.summary.info}</div>
                <div className="lbl">Info</div>
              </div>
            </div>

            <div className="card">
              <h2>Load your own report</h2>
              <p className="sub">
                This dashboard renders engine JSON only (parity by construction). Generate yours with{' '}
                <code className="mono">envledger scan &lt;dir&gt; --json</code>.
              </p>
              <div className="loader">
                <textarea
                  aria-label="Paste report JSON"
                  placeholder='Paste envledger --json output here…'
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

            {tab === 'Matrix' && <MatrixTab matrix={report.matrix} />}
            {tab === 'Findings' && (
              <FindingsTab findings={findings} filter={filter} setFilter={setFilter} />
            )}
            {tab === 'Schema' && <SchemaTab schema={report.schemaPreview} />}
            {tab === 'Docs' && <DocsTab />}
          </>
        )}
      </main>

      <footer className="footer">
        <div className="footer-inner">
          <span className="mono">
            envledger v{report?.version ?? '0.1.0'} · CLI ⇄ UI parity — rendered from engine report
            JSON
          </span>
          <span>MIT licensed · fixtures carry the planted-bug corpus</span>
        </div>
      </footer>
    </>
  );
}

function MatrixTab({ matrix }: { matrix: MatrixRow[] }) {
  return (
    <div className="card">
      <h2>Drift matrix</h2>
      <p className="sub">
        One row per variable: where it&apos;s declared (✓) and whether code uses it.
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Variable</th>
              <th>Used</th>
              {SOURCE_COLUMNS.map((c) => (
                <th key={c.key}>{c.label}</th>
              ))}
              <th>Type</th>
              <th>Secret</th>
            </tr>
          </thead>
          <tbody>
            {matrix.map((row) => (
              <tr key={row.name}>
                <td className="mono">{row.name}</td>
                <td>
                  {row.used ? (
                    <span className="badge ok">✓ {row.usageCount}</span>
                  ) : (
                    <span className="badge neutral">·</span>
                  )}
                </td>
                {SOURCE_COLUMNS.map((c) => (
                  <td key={c.key}>{row.sources[c.key] ? '✓' : '·'}</td>
                ))}
                <td>
                  <span className="badge neutral">{row.typeGuess}</span>
                </td>
                <td>{row.secret ? <span className="badge warn">secret</span> : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FindingsTab({
  findings,
  filter,
  setFilter,
}: {
  findings: Finding[];
  filter: Severity | 'all';
  setFilter: (s: Severity | 'all') => void;
}) {
  return (
    <div className="card">
      <h2>Findings</h2>
      <p className="sub">Every finding carries an id, severity, file:line, explanation and fix.</p>
      <div className="filter-row">
        {(['all', 'error', 'warning', 'info'] as const).map((s) => (
          <button
            key={s}
            className={`chip-btn${filter === s ? ' active' : ''}`}
            onClick={() => setFilter(s)}
          >
            {s}
          </button>
        ))}
      </div>
      {findings.length === 0 ? (
        <div className="empty">No findings at this severity. The env contract is clean.</div>
      ) : (
        <div className="findings-list">
          {findings.map((f, i) => (
            <div key={`${f.id}-${i}`} className={`finding ${f.severity}`}>
              <div className="head">
                <span className="id">{f.id}</span>
                <span className={`badge ${f.severity}`}>{f.severity}</span>
                <span className="title">{f.title}</span>
                {f.file && (
                  <span className="loc">
                    {f.file}
                    {f.line ? `:${f.line}` : ''}
                  </span>
                )}
              </div>
              <div className="detail">{f.detail}</div>
              <div className="fix">{f.fix}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function SchemaTab({ schema }: { schema: string }) {
  return (
    <div className="card">
      <h2>Generated Zod schema</h2>
      <p className="sub">
        From <code className="mono">envledger codegen --zod</code> — boot-time validation, fail-fast
        on missing/invalid vars.
      </p>
      <pre className="code">{schema}</pre>
    </div>
  );
}

function DocsTab() {
  return (
    <div className="card docs">
      <h3>Purpose</h3>
      <p>
        EnvLedger builds the full cross-file lineage of your environment variables — code usage ⇄
        .env.example ⇄ .env ⇄ docker-compose ⇄ Dockerfile ⇄ GitHub Actions — and turns it into an
        auditable contract with a CI fail gate.
      </p>
      <h3>How to run</h3>
      <pre>{`bun install
bun packages/cli/src/index.ts scan fixtures/demo-app          # drift matrix
bun packages/cli/src/index.ts audit fixtures/demo-app --fail-on error   # CI gate (exit 1 on drift)
bun packages/cli/src/index.ts codegen fixtures/demo-app -o env.schema.ts # typed Zod schema
bun packages/cli/src/index.ts snapshot -o envledger.snapshot.json        # contract snapshot
bun packages/cli/src/index.ts diff --against envledger.snapshot.json     # PR drift diff`}</pre>
      <h3>How it works</h3>
      <p>
        A pure TypeScript engine (ts-morph + yaml) scans usage sites (
        <code>process.env.X</code>, <code>import.meta.env.X</code>) and declaration surfaces (.env*,
        compose, Dockerfile, workflows), joins them into a drift matrix, then applies 8 rules. The
        CLI and this UI both render the same report JSON — the UI never re-implements logic.
      </p>
      <h3>How it helps developers</h3>
      <ul>
        <li>Catch &quot;works locally, 500s in prod&quot; missing-var bugs in CI, not on-call.</li>
        <li>Kill secret rot: flagged secrets sitting in compose files and workflows.</li>
        <li>Onboard contributors instantly: .env.example is always complete.</li>
        <li>Boot-time validation via generated Zod schemas instead of undefined at runtime.</li>
      </ul>
      <h3>Features</h3>
      <ul>
        <li>Drift matrix across 6 declaration surfaces + code usage</li>
        <li>8-rule engine (ENV001–ENV008) with severities, fix recipes and docs links</li>
        <li>Zod schema codegen (int/bool/url inference)</li>
        <li>SARIF 2.1.0, JSON, human table outputs</li>
        <li>Baselines for legacy repos, snapshot + drift diff</li>
        <li>Exit-code fail gate + composite GitHub Action</li>
      </ul>
      <h3>Exit codes</h3>
      <ul>
        <li><code>0</code> clean (or findings below --fail-on)</li>
        <li><code>1</code> findings at/above threshold</li>
        <li><code>2</code> usage/config error</li>
      </ul>
    </div>
  );
}
