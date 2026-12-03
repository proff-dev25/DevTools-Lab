/* CronAtlas UI — vanilla SPA. No build step, no CDNs, no dependencies.
 * Tabs: Schedules | Findings | Timeline | Codegen | Docs.
 * Tab data is lazy-loaded on first open and cached in memory.
 */
(() => {
  "use strict";

  // Spec helper: every API call carries the XTransformPort marker.
  const api = (p, opts) =>
    fetch(p + (p.includes("?") ? "&" : "?") + "XTransformPort=" + window.XT_PORT, opts).then((r) => {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    });

  const SEV_RANK = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
  const FILTERS = ["all", "critical", "high", "medium", "low", "info"];
  const HOT_MINUTE_RE = /^(\*|\*\/1|\@minutely)$/;

  const state = {
    report: null,
    codegen: null,
    timeline: null,
    history: null,
    docs: null,
    filter: "all",
    loaded: { schedules: false, findings: false, timeline: false, codegen: false, docs: false },
  };

  const $ = (sel) => document.querySelector(sel);
  const panes = {
    schedules: $("#pane-schedules"),
    findings: $("#pane-findings"),
    timeline: $("#pane-timeline"),
    codegen: $("#pane-codegen"),
    docs: $("#pane-docs"),
    creator: $("#pane-creator") /* __creator_tab_support__ */,
  };
  const errorBanner = $("#error-banner");

  const esc = (s) =>
    String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  function showError(on) {
    errorBanner.classList.toggle("hidden", !on);
  }

  function setVersion(v) {
    const badge = $("#version-badge");
    if (badge && v) badge.textContent = "v" + v;
  }

  const SKELETON_DASH =
    '<div class="skeleton card-skel"></div><div class="skeleton card-skel"></div>' +
    '<div class="skeleton card-skel"></div><div class="skeleton card-skel"></div>' +
    '<div class="skeleton" style="height:260px"></div>';
  const SKELETON_LIST =
    '<div class="skeleton card-skel"></div><div class="skeleton card-skel"></div>' +
    '<div class="skeleton card-skel"></div><div class="skeleton card-skel"></div>';
  const SKELETON_PRE = '<div class="skeleton" style="height:320px"></div>';

  function statCard(cls, label, value) {
    return (
      '<div class="card stat ' + cls + '">' +
      '<div class="stat-label">' + esc(label) + '</div>' +
      '<div class="stat-value">' + esc(value) + '</div></div>'
    );
  }

  // ── Schedules (census) ──────────────────────────────────────
  function freqChip(entry) {
    const expr = String(entry.expr || "");
    if (!entry.valid) return '<span class="freq-chip invalid">invalid</span>';
    if (entry.intervalMs !== undefined && entry.intervalMs !== null) {
      const ms = entry.intervalMs;
      const label = ms <= 60000 ? "every minute or less" : "interval";
      return '<span class="freq-chip' + (ms <= 60000 ? " hot" : "") + '">' + esc(label) + "</span>";
    }
    const isHot = HOT_MINUTE_RE.test(expr);
    if (isHot) return '<span class="freq-chip hot">every minute</span>';
    const fields = expr.split(/\s+/);
    if (fields.length !== 5) return '<span class="freq-chip">alias</span>';
    const [m, h, dom, mon, dow] = fields;
    const wildcardish = (f) => f === "*" || f === "*/1";
    const hourList = h.split(",").filter((x) => x !== "");
    if (!wildcardish(m) && wildcardish(h) && wildcardish(dom) && wildcardish(mon) && wildcardish(dow)) {
      return '<span class="freq-chip">hourly</span>';
    }
    if (wildcardish(dom) && wildcardish(mon) && wildcardish(dow) && hourList.length === 1) {
      return '<span class="freq-chip">daily</span>';
    }
    if (wildcardish(dom) && wildcardish(mon) && !wildcardish(dow)) return '<span class="freq-chip">weekly-ish</span>';
    if (!wildcardish(dom) && wildcardish(dow)) return '<span class="freq-chip">monthly-ish</span>';
    return '<span class="freq-chip">custom</span>';
  }

  function kindBadge(kind) {
    return '<span class="kind-badge ' + esc(kind) + '">' + esc(kind) + "</span>";
  }

  function formatRuns(entry) {
    if (!entry.valid || !entry.nextRunsIso || entry.nextRunsIso.length === 0) return "—";
    return entry.nextRunsIso
      .map((iso) => {
        const d = new Date(iso);
        const p = (n) => String(n).padStart(2, "0");
        return p(d.getUTCMonth() + 1) + "-" + p(d.getUTCDate()) + " " + p(d.getUTCHours()) + ":" + p(d.getUTCMinutes());
      })
      .join(" · ");
  }

  function renderSchedules(report) {
    const s = report.stats;
    const invalid = report.schedules.filter((x) => !x.valid).length;
    const hotLoops = s.byCode.C003 || 0;
    const dstRisks = s.byCode.C004 || 0;

    const rows = report.schedules
      .map((entry) => {
        const exprCell =
          '<td class="expr' + (entry.valid ? "" : " invalid") + '">' + esc(entry.expr) +
          (entry.hint ? ' <span class="subtle">(' + esc(entry.hint) + ")</span>" : "") + "</td>";
        const status = entry.valid
          ? '<td class="status-ok">✓ ok</td>'
          : '<td class="status-bad" title="' + esc(entry.error || "") + '">✗ invalid</td>';
        return (
          "<tr>" +
          exprCell +
          '<td class="human">' + esc(entry.valid ? humanizeCell(entry) : "unparseable") + "</td>" +
          "<td>" + kindBadge(entry.kind) + "</td>" +
          '<td class="loc">' + esc(entry.file) + ":" + entry.line + "</td>" +
          '<td class="tz">' + (entry.tz ? esc(entry.tz) : "—") + "</td>" +
          '<td class="runs">' + esc(formatRuns(entry)) + "</td>" +
          "<td>" + freqChip(entry) + "</td>" +
          status +
          "</tr>"
        );
      })
      .join("");

    panes.schedules.innerHTML =
      '<div class="toolbar">' +
      "<div>" +
      '<h2 class="h-title">Schedules</h2>' +
      '<div class="subtle">scanned ' + esc(report.meta.dir) + " · " + report.meta.filesScanned +
      " files · " + report.schedules.length + " schedules found</div>" +
      "</div>" +
      '<button class="btn" id="rescan" type="button">↻ Re-scan</button>' +
      '<button class="btn ghost" id="export-json" type="button" title="Download the current report as JSON">⬇ JSON</button>' +
      '<button class="btn ghost" id="export-md" type="button" title="Download the current report as Markdown">⬇ MD</button>' +
      '<button class="btn ghost" id="export-csv" type="button" title="Download the schedule census as CSV">⬇ CSV</button>' +
      "</div>" +
      '<div class="card target-card">' +
      '<h3 class="card-title">Analyze any project</h3>' +
      '<div class="subtle" style="margin-bottom:8px">Point CronAtlas at any project folder on this machine (absolute path, or relative to the CronAtlas root) to census its schedules — same engine as the CLI.</div>' +
      '<div class="target-row">' +
      '<input id="target-path" class="target-input" type="text" spellcheck="false" placeholder="/home/z/my-project/devtools/cronatlas" aria-label="Project folder to analyze" />' +
      '<button class="btn" id="analyze" type="button">Analyze</button>' +
      '<button class="btn ghost" id="scan-demo" type="button" title="Return to the bundled demo fixture">Demo fixture</button>' +
      "</div>" +
      '<div id="target-status" class="subtle" role="status"></div>' +
      "</div>" +
      '<div class="card" id="history-card">' +
      '<h3 class="card-title">Recent scans</h3>' +
      '<div class="subtle" style="margin-bottom:8px">The last scans across every target — click one to reopen its full report.</div>' +
      '<div id="history-list" class="history-list"><div class="subtle">loading…</div></div>' +
      "</div>" +
      '<div class="stats">' +
      statCard("total", "Total schedules", report.schedules.length) +
      statCard("invalid", "Invalid", invalid) +
      statCard("hot", "Hot loops", hotLoops) +
      statCard("dst", "DST risks", dstRisks) +
      "</div>" +
      '<div class="card">' +
      '<h3 class="card-title">Schedule census</h3>' +
      '<div class="scroll-x">' +
      '<table class="matrix">' +
      "<thead><tr>" +
      "<th>EXPRESSION</th>" +
      "<th>SCHEDULE</th>" +
      "<th>KIND</th>" +
      "<th>LOCATION</th>" +
      "<th>TZ</th>" +
      "<th>NEXT 3 RUNS (UTC)</th>" +
      "<th>FREQUENCY</th>" +
      "<th>STATUS</th>" +
      "</tr></thead>" +
      "<tbody>" + (rows || '<tr><td colspan="8" class="subtle">no schedules found</td></tr>') + "</tbody>" +
      "</table></div></div>";

    const btn = $("#rescan");
    if (btn) btn.addEventListener("click", onRescan);
    const analyze = $("#analyze");
    if (analyze) analyze.addEventListener("click", onAnalyze);
    const demo = $("#scan-demo");
    if (demo) demo.addEventListener("click", onScanDemo);
    const input = $("#target-path");
    if (input) input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") onAnalyze();
    });
    bindExportButtons();
    loadHistory();
  }

  // humanized cell — the server pre-computes humanized strings only in tables,
  // so the UI derives a compact human phrase from the expression itself.
  function humanizeCell(entry) {
    const expr = String(entry.expr || "");
    if (entry.intervalMs !== undefined && entry.intervalMs !== null) {
      const ms = entry.intervalMs;
      if (ms >= 3600000 && ms % 3600000 === 0) {
        const h = ms / 3600000;
        return h === 1 ? "every hour" : "every " + h + " hours";
      }
      if (ms >= 60000 && ms % 60000 === 0) {
        const m = ms / 60000;
        return m === 1 ? "every minute" : "every " + m + " minutes";
      }
      const sec = Math.round(ms / 1000);
      return sec === 1 ? "every second" : "every " + sec + " seconds";
    }
    const ALIASES = {
      "@minutely": "every minute", "@hourly": "hourly", "@daily": "daily", "@midnight": "daily",
      "@weekly": "weekly", "@monthly": "monthly", "@yearly": "yearly", "@annually": "yearly",
    };
    if (ALIASES[expr.toLowerCase()]) return ALIASES[expr.toLowerCase()];
    const fields = expr.split(/\s+/);
    if (fields.length !== 5) return "custom";
    const [m, h, dom, mon, dow] = fields;
    const wildcardish = (f) => f === "*" || f === "*/1";
    if (wildcardish(m) && wildcardish(h)) return "every minute";
    const step = /^\*\/(\d+)$/.exec(m);
    if (step && wildcardish(h) && wildcardish(dom) && wildcardish(mon) && wildcardish(dow)) {
      return "every " + step[1] + " minutes";
    }
    const times = h.split(",").flatMap((hh) =>
      m.split(",").map((mm) => String(hh).padStart(2, "0") + ":" + String(mm).padStart(2, "0")));
    let out = "at " + times.join(", ");
    if (!wildcardish(dom)) out += ", day " + dom + " of the month";
    else if (!wildcardish(dow)) out += ", on " + dow.split(",").map(dayName).join(", ");
    if (mon !== "*") out += ", in month " + mon;
    return out;
  }

  const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  function dayName(v) {
    const n = Number(v);
    return Number.isInteger(n) && n >= 0 && n <= 7 ? DAY_NAMES[n % 7] : v;
  }

  // ── Export (report download: JSON / Markdown) ───────────────
  async function downloadExport(format) {
    const res = await fetch("/api/export?format=" + format + "&XTransformPort=" + window.XT_PORT);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const blob = await res.blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download =
      format === "md" ? "cronatlas-report.md"
      : format === "csv" ? "cronatlas-schedules.csv"
      : "cronatlas-report.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  function bindExportButtons() {
    const bind = (id, format) => {
      const btn = $(id);
      if (!btn) return;
      btn.addEventListener("click", async () => {
        const label = btn.textContent;
        btn.disabled = true;
        btn.textContent = "…";
        try {
          await downloadExport(format);
          btn.textContent = "✓ downloaded";
        } catch (err) {
          btn.textContent = "✗ failed";
          showError(true);
        } finally {
          setTimeout(() => {
            btn.textContent = label;
            btn.disabled = false;
          }, 1500);
        }
      });
    };
    bind("#export-json", "json");
    bind("#export-md", "md");
    bind("#export-csv", "csv");
  }

  // ── Recent scans (history) ──────────────────────────────────
  function renderHistory(entries) {
    const list = $("#history-list");
    if (!list) return;
    if (!entries || entries.length === 0) {
      list.innerHTML = '<div class="subtle">no scans recorded yet</div>';
      return;
    }
    list.innerHTML = entries
      .map((e) => {
        const t = String(e.at || "").replace("T", " ").slice(0, 19);
        return (
          '<button class="history-item" data-id="' + e.id + '" type="button">' +
          '<span class="history-target">' + esc(e.target) + "</span>" +
          '<span class="history-meta">' + esc(t) + " · " + esc(e.summary) + "</span>" +
          "</button>"
        );
      })
      .join("");
    list.querySelectorAll(".history-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        const entry = (state.history ?? []).find((x) => String(x.id) === btn.dataset.id);
        if (!entry) return;
        applyReport(entry.report);
        const status = $("#target-status");
        if (status) status.textContent = "✓ restored scan #" + entry.id + " — " + entry.target;
      });
    });
  }

  async function loadHistory() {
    try {
      const data = await api("/api/history");
      state.history = data.entries ?? [];
      renderHistory(state.history);
    } catch (err) {
      // history is a pro feature — never break the schedules tab over it
    }
  }

  function applyReport(report) {
    state.report = report;
    state.loaded.schedules = true;
    state.loaded.findings = true;
    // Codegen output depends on the report — invalidate the cache.
    state.codegen = null;
    state.loaded.codegen = false;
    // The burst timeline depends on the report too — same staleness rule.
    state.timeline = null;
    state.loaded.timeline = false;
    setVersion(report.meta.version);
    renderSchedules(report);
    renderFindings(report);
    loadHistory();
  }

  async function scanTarget(body, statusText) {
    const analyze = $("#analyze");
    const demo = $("#scan-demo");
    const status = $("#target-status");
    if (analyze) analyze.disabled = true;
    if (demo) demo.disabled = true;
    if (status) status.textContent = statusText;
    try {
      const report = await api("/api/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      applyReport(report);
      if (status) status.textContent = "✓ scanned " + report.meta.dir + " — " + report.stats.total + " finding(s)";
      showError(false);
    } catch (err) {
      if (status) status.textContent = "✗ " + (err && err.message ? err.message : "scan failed");
      showError(true);
    } finally {
      if (analyze) analyze.disabled = false;
      if (demo) demo.disabled = false;
    }
  }

  async function onAnalyze() {
    const input = $("#target-path");
    const path = input && input.value ? input.value.trim() : "";
    if (!path) {
      const status = $("#target-status");
      if (status) status.textContent = "✗ enter a project folder path first";
      return;
    }
    await scanTarget({ path }, "scanning…");
  }

  async function onScanDemo() {
    const input = $("#target-path");
    if (input) input.value = "";
    const status = $("#target-status");
    if (status) status.textContent = "restoring demo fixture…";
    const analyze = $("#analyze");
    const demo = $("#scan-demo");
    if (analyze) analyze.disabled = true;
    if (demo) demo.disabled = true;
    try {
      const report = await api("/api/scan/reset", { method: "POST" });
      applyReport(report);
      if (status) status.textContent = "✓ demo fixture restored — " + report.stats.total + " finding(s)";
      showError(false);
    } catch (err) {
      if (status) status.textContent = "✗ " + (err && err.message ? err.message : "reset failed");
      showError(true);
    } finally {
      if (analyze) analyze.disabled = false;
      if (demo) demo.disabled = false;
    }
  }

  async function onRescan() {
    const btn = $("#rescan");
    if (btn) btn.disabled = true;
    try {
      const report = await api("/api/scan", { method: "POST" });
      applyReport(report);
      showError(false);
    } catch (err) {
      showError(true);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  // ── Findings ────────────────────────────────────────────────
  function renderFindings(report) {
    const counts = report.stats.bySeverity;
    const chips = FILTERS.map((f) => {
      const label = f === "all" ? "All" : f.charAt(0).toUpperCase() + f.slice(1);
      const n = f === "all" ? report.findings.length : counts[f] ?? 0;
      return (
        '<button class="filter-chip ' + (state.filter === f ? "active" : "") +
        '" data-filter="' + f + '" type="button">' + label + " (" + n + ")</button>"
      );
    }).join("");

    const list = report.findings.filter((f) => state.filter === "all" || f.severity === state.filter);
    const cards = list.length
      ? list
          .map(
            (f) =>
              '<div class="finding">' +
              '<div class="finding-head">' +
              '<span class="code-chip ' + f.severity + '">' + esc(f.code) + "</span>" +
              '<span class="finding-title">' + esc(f.title) + "</span>" +
              "</div>" +
              '<div class="finding-msg">' + esc(f.message) + "</div>" +
              '<div class="finding-loc">' + (f.file ? esc(f.file) + ":" + (f.line ?? 0) : "—") + "</div>" +
              '<div class="finding-fix"><span class="arrow">→ Fix:</span> ' + esc(f.fix) + "</div>" +
              "</div>",
          )
          .join("")
      : '<div class="empty">No ' +
        (state.filter === "all" ? "" : esc(state.filter) + " ") +
        "findings — the schedule atlas is clean at this severity. 🎉</div>";

    panes.findings.innerHTML =
      '<h2 class="h-title">Findings</h2>' +
      '<div class="filters">' + chips + "</div>" +
      cards;

    panes.findings.querySelectorAll(".filter-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        state.filter = chip.dataset.filter;
        if (state.report) renderFindings(state.report);
      });
    });
  }

  // ── Codegen ─────────────────────────────────────────────────
  function renderCodegen(data) {
    panes.codegen.innerHTML =
      '<div class="toolbar">' +
      "<div>" +
      '<h2 class="h-title">Codegen</h2>' +
      '<div class="subtle">' + esc(data.file) + " — typed schedule manifest generated from the scanned census (interface + SCHEDULES + describeCron + nextRuns)</div>" +
      "</div>" +
      '<button class="btn ghost" id="copy-schema" type="button">⧉ Copy</button>' +
      "</div>" +
      '<pre class="code" id="schema-pre">' + esc(data.content) + "</pre>";

    const btn = $("#copy-schema");
    if (btn) {
      btn.addEventListener("click", async () => {
        const text = data.content;
        let ok = false;
        try {
          await navigator.clipboard.writeText(text);
          ok = true;
        } catch (err) {
          // textarea fallback for non-secure contexts
          const ta = document.createElement("textarea");
          ta.value = text;
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          try {
            ok = document.execCommand("copy");
          } catch (err2) {
            ok = false;
          }
          ta.remove();
        }
        btn.textContent = ok ? "✓ Copied" : "✗ Copy failed";
        setTimeout(() => {
          btn.textContent = "⧉ Copy";
        }, 1600);
      });
    }
  }

  // ── Timeline (burst timeline & collision radar, v0.2.0) ────
  function shortHour(iso) {
    return String(iso || "").slice(0, 16).replace("T", " ");
  }

  function renderTimeline(t) {
    const body = $("#timeline-body");
    if (!body) return;
    const label = $("#timeline-hours-label");
    if (label) label.textContent = String(t.meta.hours);
    const win = $("#timeline-window");
    if (win) {
      win.textContent = t.meta.fromIso + " → " + t.meta.toIso + " · " + t.meta.windowNote;
    }

    const totals = t.totals;
    const maxRuns = Math.max(1, ...t.perHour.map((h) => h.runs));

    const chart = t.perHour
      .map((h) => {
        const pct = Math.round((h.runs / maxRuns) * 100);
        const busiest = totals.busiestHourIso && h.hourIso === totals.busiestHourIso;
        return (
          '<div class="tl-row' + (busiest ? " busiest" : "") + '">' +
          '<span class="tl-hour">' + esc(shortHour(h.hourIso)) + "</span>" +
          '<div class="tl-bartrack"><div class="tl-bar' + (h.runs === 0 ? " zero" : "") +
          '" style="width:' + pct + '%"></div></div>' +
          '<span class="tl-count">' + h.runs + "</span>" +
          "</div>"
        );
      })
      .join("");

    const collisions = t.collisions.length
      ? t.collisions
          .map(
            (c) =>
              '<div class="collision">' +
              '<div class="collision-head"><span class="tl-minute">' + esc(c.minuteIso) + "</span>" +
              '<span class="chip high">×' + c.count + "</span></div>" +
              '<div class="collision-jobs">' +
              c.jobs
                .map(
                  (j) =>
                    '<span class="job-chip"><span class="job-expr">' + esc(j.expr) + "</span> — " +
                    esc((j.file || "?") + (j.line === undefined || j.line === null ? "" : ":" + j.line)) + "</span>",
                )
                .join("") +
              "</div></div>",
          )
          .join("")
      : '<div class="empty">No collision minutes in this window. ✨</div>';

    body.innerHTML =
      '<div class="stats">' +
      statCard("total", "Estimated runs", totals.estimatedRuns) +
      statCard("hot", "Collision minutes", totals.collisionMinutes) +
      statCard("dst", "Busiest hour", totals.busiestHourIso ? shortHour(totals.busiestHourIso) : "—") +
      statCard("", "Quiet hours", totals.quietHours) +
      "</div>" +
      '<div class="card">' +
      '<h3 class="card-title">Per-hour runs (UTC) — peak ' + maxRuns + "</h3>" +
      '<div class="tl-chart">' + chart + "</div>" +
      "</div>" +
      '<div class="card" style="margin-top:16px">' +
      '<h3 class="card-title">Collisions — ≥2 distinct schedules firing in the same UTC minute</h3>' +
      collisions +
      "</div>";
  }

  function setTimelineBusy(on) {
    const btn = $("#timeline-refresh");
    const sel = $("#timeline-hours");
    if (btn) btn.disabled = on;
    if (sel) sel.disabled = on;
  }

  async function loadTimeline() {
    const body = $("#timeline-body");
    if (!body) return;
    const sel = $("#timeline-hours");
    const hours = sel && Number.isInteger(Number(sel.value)) ? Number(sel.value) : 24;
    body.innerHTML = SKELETON_DASH;
    setTimelineBusy(true);
    try {
      // api() appends the XTransformPort marker after the existing query.
      const data = await api("/api/timeline?hours=" + hours);
      state.timeline = data;
      state.loaded.timeline = true;
      renderTimeline(data);
      showError(false);
    } catch (err) {
      body.innerHTML = '<div class="empty">Could not load the timeline.</div>';
      showError(true);
    } finally {
      setTimelineBusy(false);
    }
  }

  // ── Docs ────────────────────────────────────────────────────
  function renderDocs(data) {
    panes.docs.innerHTML = '<div class="docs">' + data.html + "</div>";
  }

  // ── tab loading (lazy, cached) ──────────────────────────────
  async function loadTab(tab) {
    if (tab === "creator") { state.loaded.creator = true; return; } /* __creator_tab_support__ */
    if (state.loaded[tab]) return;
    const pane = panes[tab];
    if (tab === "timeline") {
      // the toolbar is static in index.html — only the body is (re-)rendered
      if (state.timeline) renderTimeline(state.timeline);
      else await loadTimeline();
      return;
    }
    pane.innerHTML =
      tab === "schedules" ? SKELETON_DASH : tab === "codegen" ? SKELETON_PRE : SKELETON_LIST;
    try {
      if (tab === "schedules" || tab === "findings") {
        const report = state.report ?? (await api("/api/report"));
        state.report = report;
        setVersion(report.meta.version);
        if (tab === "schedules") renderSchedules(report);
        else renderFindings(report);
      } else if (tab === "codegen") {
        if (!state.codegen) state.codegen = await api("/api/codegen");
        renderCodegen(state.codegen);
      } else {
        const data = state.docs ?? (await api("/api/docs"));
        state.docs = data;
        renderDocs(data);
      }
      state.loaded[tab] = true;
      showError(false);
    } catch (err) {
      pane.innerHTML = '<div class="empty">Could not load this tab.</div>';
      showError(true);
    }
  }

  function switchTab(tab) {
    document.querySelectorAll(".tab").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tab);
      b.setAttribute("aria-selected", b.dataset.tab === tab ? "true" : "false");
    });
    Object.entries(panes).forEach(([name, el]) => el.classList.toggle("hidden", name !== tab));
    loadTab(tab);
  }

  document.querySelectorAll(".tab").forEach((b) => {
    b.addEventListener("click", () => switchTab(b.dataset.tab));
  });

  // The Timeline toolbar is static in index.html — bind its controls once.
  const tlHours = $("#timeline-hours");
  if (tlHours) tlHours.addEventListener("change", () => { void loadTimeline(); });
  const tlRefresh = $("#timeline-refresh");
  if (tlRefresh) tlRefresh.addEventListener("click", () => { void loadTimeline(); });

  switchTab("schedules");
})();
