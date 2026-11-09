'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { GraphNode, Report, Severity } from '../types';

const TABS = ['Topology', 'Findings', 'Live', 'Docs'] as const;
type Tab = (typeof TABS)[number];

interface Placed {
  x: number;
  y: number;
  w: number;
  h: number;
  node: { type: 'queue' | 'exchange' | 'worker'; name: string; source: string; id: string };
  findings: string[];
}

const NODE_W = 190;
const NODE_H = 46;
const GAP_X = 90;
const GAP_Y = 18;

export default function Home() {
  const [tab, setTab] = useState<Tab>('Topology');
  const [report, setReport] = useState<Report | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [paste, setPaste] = useState('');
  const [selected, setSelected] = useState<string | null>(null);

  const loadReportText = useCallback((text: string, source: string) => {
    try {
      const parsed = JSON.parse(text) as Report;
      if (parsed.tool !== 'queuelens' || !parsed.graph) {
        throw new Error('not a queuelens report (missing tool/graph fields)');
      }
      setReport(parsed);
      setLoadError(null);
      setSelected(null);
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

  // Deterministic layered layout: producers | queues/exchanges | workers
  const layout = useMemo(() => {
    if (!report) return null;
    const g = report.graph;
    const findingsFor = (name: string): string[] =>
      report.findings.filter((f) => f.title.includes(`"${name}"`)).map((f) => f.id);

    const queues = g.nodes.filter((n) => n.kind === 'queue');
    const exchanges = g.nodes.filter((n) => n.kind === 'exchange');
    const workers = g.workers;

    const col1: Placed[] = g.producers.map((p, i) => ({
      x: 16,
      y: 16 + i * (NODE_H + GAP_Y),
      w: NODE_W,
      h: NODE_H,
      node: {
        type: 'queue',
        name: `${p.kind} → ${p.target}${p.repeatPattern ? ` ⏱ ${p.repeatPattern}` : ''}`,
        source: p.source,
        id: p.id,
      },
      findings: [],
    }));

    const mid: (Placed | null)[] = [...queues, ...exchanges].map((n: GraphNode, i) => ({
      x: 16 + NODE_W + GAP_X,
      y: 16 + i * (NODE_H + GAP_Y),
      w: NODE_W,
      h: NODE_H,
      node: { type: n.kind, name: n.name, source: n.source, id: n.id },
      findings: findingsFor(n.name),
    }));

    const col3: Placed[] = workers.map((w, i) => ({
      x: 16 + (NODE_W + GAP_X) * 2,
      y: 16 + i * (NODE_H + GAP_Y),
      w: NODE_W,
      h: NODE_H,
      node: { type: 'worker', name: w.queueName, source: w.source, id: w.id },
      findings: report.findings
        .filter((f) => f.file === w.file && f.line === w.line)
        .map((f) => f.id),
    }));

    const midNodes = mid.filter((m): m is Placed => m !== null);
    const height = Math.max(col1.length, midNodes.length, col3.length) * (NODE_H + GAP_Y) + 32;
    const width = (NODE_W + GAP_X) * 2 + NODE_W + 32;

    const edges: Array<{ from: Placed; to: Placed; dashed: boolean; label?: string }> = [];
    const byName = (list: Placed[], name: string) => list.find((p) => p.node.name === name);

    for (const p of col1) {
      const target = p.node.name.replace(/^(enqueue|publish) → /, '').replace(/ ⏱ .*$/, '');
      const dest = byName(midNodes, target);
      if (dest) edges.push({ from: p, to: dest, dashed: p.node.name.includes('⏱') });
    }
    for (const b of g.bindings) {
      const ex = midNodes.find((m) => m.node.type === 'exchange' && m.node.name === b.exchange);
      const q = midNodes.find((m) => m.node.type === 'queue' && m.node.name === b.queue);
      if (ex && q) edges.push({ from: ex, to: q, dashed: false, label: b.pattern });
    }
    for (const w of col3) {
      const q = midNodes.find((m) => m.node.type === 'queue' && m.node.name === w.node.name);
      if (q) edges.push({ from: q, to: w, dashed: false });
    }

    return { col1, mid: midNodes, col3, edges, width, height };
  }, [report]);

  return (
    <>
      <header className="header">
        <div className="header-inner">
          <span className="logo">
            queue<span className="accent">lens</span>
          </span>
          <span className="tagline">X-ray for your BullMQ &amp; RabbitMQ topology</span>
          {report && (
            <span className="badge neutral mono" style={{ marginLeft: 'auto' }}>
              v{report.version} · schemaVersion {report.schemaVersion} · {report.filesScanned} files
            </span>
          )}
        </div>
      </header>

      <main>
        <div role="tablist" aria-label="QueueLens views" className="tabs">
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
              <div className="stat">
                <div className="num">{report.graph.nodes.length}</div>
                <div className="lbl">Queues / exchanges</div>
              </div>
              <div className="stat">
                <div className="num">{report.graph.workers.length}</div>
                <div className="lbl">Workers</div>
              </div>
              <div className="stat">
                <div className="num">{report.graph.producers.length}</div>
                <div className="lbl">Producers</div>
              </div>
              <div className="stat err">
                <div className="num">{report.summary.errors}</div>
                <div className="lbl">Errors</div>
              </div>
              <div className="stat warn">
                <div className="num">{report.summary.warnings}</div>
                <div className="lbl">Warnings</div>
              </div>
            </div>

            <div className="card">
              <h2>Load your own report</h2>
              <p className="sub">
                Generate yours with{' '}
                <code className="mono">queuelens scan &lt;dir&gt; --json</code> (add live stats with{' '}
                <code className="mono">queuelens probe --redis …</code>).
              </p>
              <div className="loader">
                <textarea
                  aria-label="Paste report JSON"
                  placeholder="Paste queuelens --json output here…"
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

            {tab === 'Topology' && layout && (
              <div className="card">
                <h2>Topology graph</h2>
                <p className="sub">
                  Publishers → queues/exchanges → consumers. Dashed = repeatable schedule. Click a
                  node to highlight its edges and findings.
                </p>
                <div className="graph-scroll">
                  <svg
                    className="topology"
                    width={layout.width}
                    height={layout.height}
                    role="img"
                    aria-label="Queue topology graph"
                  >
                    {layout.edges.map((e, i) => {
                      const x1 = e.from.x + e.from.w;
                      const y1 = e.from.y + e.from.h / 2;
                      const x2 = e.to.x;
                      const y2 = e.to.y + e.to.h / 2;
                      const midX = (x1 + x2) / 2;
                      const isActive =
                        selected === e.from.node.id ||
                        selected === e.to.node.id ||
                        (selected !== null &&
                          (e.from.node.name.includes(selected) || e.to.node.name.includes(selected)));
                      const dim = selected !== null && !isActive;
                      return (
                        <path
                          key={i}
                          className={`tedge${e.dashed ? ' dashed' : ''}${dim ? ' dim' : ''}${isActive ? ' hot' : ''}`}
                          d={`M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`}
                          stroke={e.dashed ? 'var(--warn)' : '#52525b'}
                        />
                      );
                    })}
                    {[...layout.col1, ...layout.mid, ...layout.col3].map((p, i) => {
                      const isError = p.findings.some((f) => f === 'QL002' || f === 'QL003' || f === 'QL004');
                      const isWarn = !isError && p.findings.length > 0;
                      const fill =
                        p.node.type === 'exchange'
                          ? '#3f3f46'
                          : p.node.type === 'worker'
                            ? '#27272a'
                            : '#1c1c1f';
                      const stroke = isError ? 'var(--err)' : isWarn ? 'var(--warn)' : 'var(--border)';
                      const active = selected === p.node.id || p.node.name.includes(selected ?? '\u0000');
                      return (
                        <g
                          key={i}
                          className="tnode"
                          onClick={() => setSelected(active ? null : p.node.id)}
                          tabIndex={0}
                          role="button"
                          aria-label={`${p.node.type}: ${p.node.name}`}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              setSelected(active ? null : p.node.id);
                            }
                          }}
                        >
                          <rect x={p.x} y={p.y} width={p.w} height={p.h} fill={fill} stroke={stroke} />
                          <text className="kind" x={p.x + 12} y={p.y + 16}>
                            {p.node.type} · {p.node.source}
                          </text>
                          <text x={p.x + 12} y={p.y + 33}>
                            {p.node.name.length > 28 ? p.node.name.slice(0, 27) + '…' : p.node.name}
                          </text>
                          {p.findings.length > 0 && (
                            <text x={p.x + p.w - 10} y={p.y + 16} textAnchor="end" fill={isError ? 'var(--err)' : 'var(--warn)'} fontSize={10}>
                              {p.findings.join(',')}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </svg>
                </div>
                <div className="legend">
                  <span>
                    <span className="swatch" style={{ background: 'var(--err)' }} /> node with error
                    findings
                  </span>
                  <span>
                    <span className="swatch" style={{ background: 'var(--warn)' }} /> node with
                    warnings
                  </span>
                  <span>
                    <span className="swatch" style={{ background: 'var(--warn)', opacity: 0.4 }} />{' '}
                    dashed = repeatable
                  </span>
                  {selected && <span className="mono">selected: {selected}</span>}
                </div>
              </div>
            )}

            {tab === 'Findings' && <FindingsTab report={report} />}
            {tab === 'Live' && <LiveTab report={report} />}
            {tab === 'Docs' && <DocsTab />}
          </>
        )}
      </main>

      <footer className="footer">
        <div className="footer-inner">
          <span className="mono">
            queuelens v{report?.version ?? '0.1.0'} · CLI ⇄ UI parity — rendered from engine report
            JSON
          </span>
          <span>MIT licensed · fixtures carry the planted-bug corpus</span>
        </div>
      </footer>
    </>
  );
}

function FindingsTab({ report }: { report: Report }) {
  const [filter, setFilter] = useState<Severity | 'all'>('all');
  const findings = filter === 'all' ? report.findings : report.findings.filter((f) => f.severity === filter);
  return (
    <div className="card">
      <h2>Findings</h2>
      <p className="sub">Every finding carries id, severity, file:line, explanation and fix.</p>
      <div className="filter-row">
        {(['all', 'error', 'warning', 'info'] as const).map((s) => (
          <button key={s} className={`chip-btn${filter === s ? ' active' : ''}`} onClick={() => setFilter(s)}>
            {s}
          </button>
        ))}
      </div>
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
    </div>
  );
}

function LiveTab({ report }: { report: Report }) {
  const live = report.live;
  if (!live) {
    return (
      <div className="card">
        <h2>Live BullMQ stats</h2>
        <div className="empty" style={{ marginTop: 12 }}>
          No probe data attached. Run{' '}
          <code className="mono">queuelens probe --redis redis://… --dir . --json</code> and load the
          result here — the UI renders the joined static+live report.
        </div>
      </div>
    );
  }
  return (
    <div className="card">
      <h2>Live BullMQ stats</h2>
      <p className="sub">
        Joined with the static topology from <span className="mono">{live.redisUrl}</span>.
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Queue</th>
              <th>Waiting</th>
              <th>Active</th>
              <th>Failed</th>
              <th>Completed</th>
              <th>Delayed</th>
              <th>Repeat</th>
            </tr>
          </thead>
          <tbody>
            {live.queues.map((q) => (
              <tr key={q.queue}>
                <td className="mono">{q.queue}</td>
                <td>{q.waiting}</td>
                <td>{q.active}</td>
                <td>{q.failed}</td>
                <td>{q.completed}</td>
                <td>{q.delayed}</td>
                <td>{q.repeat}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function DocsTab() {
  return (
    <div className="card docs">
      <h3>Purpose</h3>
      <p>
        Queues are load-bearing infrastructure that nobody audits. QueueLens statically extracts your
        BullMQ and RabbitMQ topology — every producer, queue, exchange, binding and worker — and
        flags the rot: orphan consumers, black-hole producers, missing failure handlers, unbounded
        retries, overlapping cron schedules, typos in queue names.
      </p>
      <h3>How to run</h3>
      <pre>{`bun install
bun packages/cli/src/index.ts scan fixtures/demo-app                 # topology + findings
bun packages/cli/src/index.ts graph fixtures/demo-app --format dot   # Graphviz export
bun packages/cli/src/index.ts audit fixtures/demo-app --fail-on error  # CI gate
bun packages/cli/src/index.ts probe --redis redis://localhost:6379    # live stats`}</pre>
      <h3>How it works</h3>
      <p>
        ts-morph resolves <code>new Queue</code>/<code>new Worker</code>/<code>queue.add</code>/
        <code>worker.on</code> and amqplib <code>assertQueue/assertExchange/bindQueue/publish/consume</code>{' '}
        (including same-file const aliases) into a topology graph, then a 10-rule pack runs over it
        (plus a fixed-window cron-overlap simulation). The engine is pure and deterministic.
      </p>
      <h3>How it helps developers</h3>
      <ul>
        <li>Find dead flows before launch: orphan consumers and black-hole producers.</li>
        <li>Prevent crashes: workers without <code>error</code> listeners take down the process.</li>
        <li>Enforce retry/backoff/DLQ hygiene as PR gates, not code-review folklore.</li>
        <li>Map the queue system when onboarding — the graph export is the whiteboard diagram.</li>
        <li>Catch cron pileups before they DDoS your own database.</li>
      </ul>
      <h3>Features</h3>
      <ul>
        <li>Static topology graph for BullMQ + amqplib (JSON / Graphviz DOT)</li>
        <li>10-rule engine (QL001–QL010) with severities, fix recipes, docs links</li>
        <li>7-day cron overlap simulation with deterministic window</li>
        <li>Live Redis probe joining BullMQ stats with the static graph</li>
        <li>SARIF 2.1.0, JSON, human tables; baselines; exit-code gate; GitHub Action</li>
        <li>Interactive SVG topology dashboard (this UI)</li>
      </ul>
      <h3>Exit codes</h3>
      <ul>
        <li><code>0</code> clean · <code>1</code> findings ≥ --fail-on · <code>2</code> usage/probe error</li>
      </ul>
    </div>
  );
}
