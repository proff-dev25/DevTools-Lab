/* BackfillKit UI — vanilla SPA. No build step, no CDNs, no dependencies.
 * Tabs: Dashboard | Run | Runs | Verify | Compare | History | Docs.
 * Tab data is lazy-loaded on first open and cached in memory.
 * The Run tab polls /api/runs/:id every second while a run is active.
 */
(() => {
  "use strict";

  // Spec helper: EVERY API call carries the XTransformPort marker.
  const api = (p, opts) =>
    fetch(p + (p.includes("?") ? "&" : "?") + "XTransformPort=" + window.XT_PORT, opts).then(async (r) => {
      if (!r.ok) {
        let body = null;
        let msg = "HTTP " + r.status;
        try {
          body = await r.json();
          if (body && body.error) msg = body.error;
        } catch (e) {
          /* non-JSON error */
        }
        const err = new Error(msg);
        err.body = body;
        throw err;
      }
      return r.json();
    });

  const state = {
    registry: null,
    plan: null,
    dryRun: null,
    dashboardDef: "normalize-emails",
    runDef: "normalize-emails",
    runId: null,
    runView: null,
    pollTimer: null,
    runs: [],
    selectedRunId: null,
    runDetail: null,
    verifyReport: null,
    compareResult: null,
    compareA: null,
    compareB: null,
    history: null,
    docs: null,
    loaded: { dashboard: false, run: false, runs: false, verify: false, compare: false, history: false, docs: false },
    dryRunBusy: false,
  };

  const $ = (sel) => document.querySelector(sel);
  const panes = {
    dashboard: $("#pane-dashboard"),
    run: $("#pane-run"),
    runs: $("#pane-runs"),
    verify: $("#pane-verify"),
    compare: $("#pane-compare"),
    history: $("#pane-history"),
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

  function toast(msg, kind) {
    const box = $("#toasts");
    if (!box) return;
    const el = document.createElement("div");
    el.className = "toast " + (kind === "err" ? "err" : kind === "ok" ? "ok" : "");
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => el.remove(), 3600);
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
      '<div class="card stat ' + cls + '" style="margin-bottom:0">' +
      '<div class="stat-label">' + esc(label) + '</div>' +
      '<div class="stat-value">' + esc(value) + "</div></div>"
    );
  }

  function statusChip(status) {
    return '<span class="chip ' + esc(status) + '"><span class="dot"></span>' + esc(status) + "</span>";
  }

  function fmtInt(n) {
    return Number(n || 0).toLocaleString("en-US");
  }

  function fmtAgo(iso) {
    return String(iso || "").replace("T", " ").slice(0, 19);
  }

  // ── findings cards ──────────────────────────────────────────
  function findingCard(f) {
    return (
      '<div class="finding">' +
      '<div class="finding-head">' +
      '<span class="code-chip ' + esc(f.severity) + '">' + esc(f.code) + "</span>" +
      '<span class="chip ' + esc(f.severity) + '">' + esc(f.severity) + "</span>" +
      '<span class="finding-title">' + esc(f.title) + "</span>" +
      "</div>" +
      '<div class="finding-msg">' + esc(f.detail) + "</div>" +
      (f.evidence ? '<div class="finding-loc">evidence: ' + esc(f.evidence) + "</div>" : "") +
      '<div class="finding-fix"><span class="arrow">→ Fix:</span> ' + esc(f.fix) + "</div>" +
      "</div>"
    );
  }

  // ── export (registry download: JSON / MD / CSV) ─────────────
  async function downloadExport(format) {
    const res = await fetch("/api/export?format=" + format + "&XTransformPort=" + window.XT_PORT);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const blob = await res.blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download =
      format === "md" ? "backfillkit-report.md"
      : format === "csv" ? "backfillkit-runs.csv"
      : "backfillkit-report.json";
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

  // ── Dashboard ───────────────────────────────────────────────
  function renderDashboard() {
    const plan = state.plan;
    const dry = state.dryRun;
    const defs = (state.registry && state.registry.defs) || [];

    const defChips = defs
      .map((d) => '<button class="def-chip" data-def="' + esc(d.defName) + '" type="button">' + esc(d.defName) + "</button>")
      .join("");

    let planHtml = '<div class="card"><div class="subtle">Press <b>Plan</b> to see the batch plan for a definition.</div></div>';
    if (plan) {
      const throttlePct = Math.min(100, Math.round((plan.throttleRowsPerSec / 5000) * 100));
      const unsafe = plan.warnings.some((w) => w.code === "B004");
      const eta = plan.etaSec >= 90 ? Math.round(plan.etaSec / 60) + " min" : Math.round(plan.etaSec * 10) / 10 + " s";
      planHtml =
        '<div class="stats">' +
        statCard("total", "Source rows", fmtInt(plan.sourceRows)) +
        statCard("batches", "Batches × size", plan.totalBatches + " × " + fmtInt(plan.batchSize)) +
        statCard("eta", "ETA @ throttle", eta) +
        statCard(plan.warnings.length ? "errors" : "eta", "Plan warnings", plan.warnings.length) +
        "</div>" +
        '<div class="card">' +
        '<h3 class="card-title">Plan — ' + esc(plan.defName) + "</h3>" +
        '<div class="kv">' +
        "<dt>description</dt><dd>" + esc(plan.description || "—") + "</dd>" +
        "<dt>transform</dt><dd>" + esc(plan.transform) + "</dd>" +
        "<dt>source</dt><dd>" + esc(plan.source) + " (" + fmtInt(plan.sourceRows) + " rows, sorted by " + esc(plan.batchKey) + ")</dd>" +
        "<dt>output</dt><dd>" + esc(plan.output) + "</dd>" +
        "<dt>throttle</dt><dd>" + fmtInt(plan.throttleRowsPerSec) + " rows/s" +
        ' <span class="bar-meter" style="display:inline-flex;vertical-align:middle;width:220px;margin-left:8px">' +
        '<span class="bartrack"><span class="bar' + (unsafe ? " failed" : "") + '" style="width:' + throttlePct + '%"></span><span class="unsafe-mark" title="5000 rows/s unsafe default"></span></span>' +
        "</span> <span class=\"subtle\">safe ≤ 5000</span></dd>" +
        "<dt>source sha256</dt><dd>" + esc(plan.sourceHash.slice(0, 24)) + "…</dd>" +
        "<dt>checks</dt><dd>" +
        (plan.checks.length
          ? plan.checks.map((c) => '<span class="chip pass" title="' + esc(c.check) + '">' + esc(c.id) + "</span>").join(" ")
          : '<span class="subtle">none declared</span>') +
        "</dd>" +
        "</div></div>";
      if (plan.warnings.length > 0) {
        planHtml += '<div class="card"><h3 class="card-title">Plan warnings</h3>' + plan.warnings.map(findingCard).join("") + "</div>";
      }
    }

    let dryHtml = "";
    if (dry) {
      const batches = dry.diffs
        .map((d) => {
          const rows = d.error !== null
            ? '<div class="diff-rows"><div class="diff-change"><span class="diff-field">ERROR</span><span class="diff-before">' + esc(d.error) + "</span></div></div>"
            : d.samples
                .map((s) =>
                  '<div class="diff-change">' +
                  '<span class="diff-id">#' + esc(s.id) + "</span>" +
                  s.changes
                    .map(
                      (c) =>
                        '<span class="diff-field">' + esc(c.field) + '</span>' +
                        '<span class="diff-before">' + esc(c.before) + '</span>' +
                        '<span class="diff-arrow">→</span>' +
                        '<span class="diff-after">' + esc(c.after) + "</span>",
                    )
                    .join(" ") +
                  "</div>",
                )
                .join("");
          return (
            '<div class="diff-batch' + (d.error !== null ? " err" : "") + '">' +
            '<div class="diff-batch-head"><span class="batch-id">batch ' + esc(d.batchId) + "</span>" +
            "<span>" + d.changedRows + "/" + d.rows + " changed</span>" +
            (d.error !== null ? '<span class="chip failed">transform error</span>' : "") +
            "</div>" +
            '<div class="diff-rows">' + rows + "</div></div>"
          );
        })
        .join("");
      const invs = dry.invariants
        .map((i) =>
          '<div class="inv-row"><span class="chip ' + (i.ok ? (i.skipped ? "skipped" : "pass") : "failed") + '">' +
          (i.skipped ? "skipped" : i.ok ? "pass" : "FAIL") + "</span>" +
          '<span class="chip">' + esc(i.id) + '</span><span class="inv-detail">' + esc(i.detail) + "</span></div>",
        )
        .join("");
      dryHtml =
        '<div class="card">' +
        '<h3 class="card-title">Dry-run — ' + esc(dry.meta.defName) + " <span class=\"subtle\">(zero writes)</span></h3>" +
        '<div class="stats">' +
        statCard("total", "Batches sampled", dry.batchesSampled + "/" + dry.batchesTotal) +
        statCard("batches", "Rows sampled", fmtInt(dry.rowsSampled)) +
        statCard("eta", "Changed rows", fmtInt(dry.changedRows)) +
        statCard(dry.transformErrors ? "errors" : "eta", "Transform errors", dry.transformErrors) +
        "</div>" +
        (dry.diffs.length ? batches : '<div class="empty">no batches sampled</div>') +
        "</div>" +
        (dry.invariants.length ? '<div class="card"><h3 class="card-title">Invariants (sample scope)</h3>' + invs + "</div>" : "") +
        (dry.findings.length ? '<div class="card"><h3 class="card-title">Dry-run findings</h3>' + dry.findings.map(findingCard).join("") + "</div>" : "");
    }

    panes.dashboard.innerHTML =
      '<div class="toolbar">' +
      "<div>" +
      '<h2 class="h-title">Dashboard</h2>' +
      '<div class="subtle">plan → dry-run → run → verify · every number below comes from the same engine the CLI runs</div>' +
      "</div>" +
      '<div>' +
      '<button class="btn ghost" id="export-json" type="button" title="Download the registry report as JSON">⬇ JSON</button>' +
      '<button class="btn ghost" id="export-md" type="button" title="Download the registry report as Markdown">⬇ MD</button>' +
      '<button class="btn ghost" id="export-csv" type="button" title="Download the runs table as CSV">⬇ CSV</button>' +
      "</div></div>" +
      '<div class="card target-card">' +
      '<h3 class="card-title">Backfill definition</h3>' +
      '<div class="target-row">' +
      '<input id="def-input" class="target-input" type="text" spellcheck="false" value="' + esc(state.dashboardDef) + '" placeholder="normalize-emails or fixtures/demo-dataset/backfills/normalize-emails.backfill.json" aria-label="Backfill definition" />' +
      '<select id="samples-select" class="tl-select" aria-label="Dry-run sample batches">' +
      [5, 10, 20, 40, 80].map((n) => '<option value="' + n + '"' + (n === 20 ? " selected" : "") + ">samples " + n + "</option>").join("") +
      "</select>" +
      '<button class="btn" id="plan-btn" type="button">Plan</button>' +
      '<button class="btn ghost" id="dryrun-btn" type="button">Dry-run</button>' +
      "</div>" +
      '<div class="def-chips">' + (defChips || '<span class="subtle">no bundled defs discovered</span>') + "</div>" +
      '<div id="def-status" class="subtle target-status" role="status"></div>' +
      "</div>" +
      planHtml +
      dryHtml;

    bindExportButtons();
    const defInput = $("#def-input");
    const planBtn = $("#plan-btn");
    const dryBtn = $("#dryrun-btn");
    const status = $("#def-status");

    panes.dashboard.querySelectorAll(".def-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        if (defInput) defInput.value = chip.dataset.def;
        state.dashboardDef = chip.dataset.def;
        void doPlan();
      });
    });
    if (planBtn) planBtn.addEventListener("click", () => void doPlan());
    if (dryBtn) dryBtn.addEventListener("click", () => void doDryRun());
    if (defInput) {
      defInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") void doPlan();
      });
      defInput.addEventListener("change", () => {
        state.dashboardDef = defInput.value.trim() || "normalize-emails";
      });
    }

    async function doPlan() {
      const def = defInput ? defInput.value.trim() : "";
      if (!def) {
        if (status) status.textContent = "✗ enter a definition name or path first";
        return;
      }
      state.dashboardDef = def;
      if (planBtn) planBtn.disabled = true;
      if (status) status.textContent = "planning…";
      try {
        const plan = await api("/api/plan?def=" + encodeURIComponent(def));
        state.plan = plan;
        state.dryRun = null;
        if (status) status.textContent = "✓ planned " + plan.defName + " — " + plan.totalBatches + " batches · " + plan.warnings.length + " warning(s)";
        renderDashboard();
        showError(false);
      } catch (err) {
        if (status) status.textContent = "✗ " + (err && err.message ? err.message : "plan failed");
        toast("plan failed: " + (err && err.message ? err.message : "?"), "err");
      } finally {
        if (planBtn) planBtn.disabled = false;
      }
    }

    async function doDryRun() {
      if (state.dryRunBusy) return;
      const def = defInput ? defInput.value.trim() : "";
      if (!def) {
        if (status) status.textContent = "✗ enter a definition name or path first";
        return;
      }
      const sel = $("#samples-select");
      const samples = sel ? Number(sel.value) : 20;
      state.dryRunBusy = true;
      state.dashboardDef = def;
      if (dryBtn) dryBtn.disabled = true;
      if (status) status.textContent = "dry-running… (in memory, zero writes)";
      try {
        const result = await api("/api/dry-run", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ def, samples }),
        });
        state.dryRun = result;
        state.runId = null;
        state.runView = null;
        if (status) {
          status.textContent =
            "✓ dry-run " + result.meta.defName + " — " + result.changedRows + " changed rows in " + result.batchesSampled + " batches · " +
            result.findings.length + " finding(s) · marker written";
        }
        toast("dry-run done — " + result.changedRows + " changed rows (0 writes)", result.findings.some((f) => f.severity === "critical" || f.severity === "high") ? "err" : "ok");
        renderDashboard();
        showError(false);
      } catch (err) {
        if (status) status.textContent = "✗ " + (err && err.message ? err.message : "dry-run failed");
        toast("dry-run failed: " + (err && err.message ? err.message : "?"), "err");
      } finally {
        state.dryRunBusy = false;
        if (dryBtn) dryBtn.disabled = false;
      }
    }
  }

  // ── Run tab ─────────────────────────────────────────────────
  function sparkline(samples) {
    if (!samples || samples.length < 2) return '<div class="subtle">collecting samples…</div>';
    const W = 560, H = 80, P = 5;
    const maxT = samples[samples.length - 1].t || 1;
    const maxR = Math.max(1, samples[samples.length - 1].rowsDone);
    const pts = samples
      .map((s) => {
        const x = P + (s.t / maxT) * (W - 2 * P);
        const y = H - P - (s.rowsDone / maxR) * (H - 2 * P);
        return x.toFixed(1) + "," + y.toFixed(1);
      })
      .join(" ");
    return (
      '<svg class="spark" viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none" role="img" aria-label="Throughput sparkline">' +
      '<polyline fill="none" stroke="var(--accent)" stroke-width="2" points="' + pts + '" />' +
      '<circle cx="' + pts.split(" ").pop().split(",")[0] + '" cy="' + pts.split(" ").pop().split(",")[1] + '" r="3" fill="var(--accent)" />' +
      "</svg>"
    );
  }

  function renderRunTab() {
    const view = state.runView;
    const runningAnywhere = (state.runs || []).some((r) => r.status === "running");

    let progressHtml = '<div id="run-progress-slot"><div class="card"><div class="subtle">No run selected — start one above' +
      (runningAnywhere ? " or adopt the running run below." : ".") + "</div></div></div>";
    if (view) {
      const l = view.ledger;
      const d = view.derived;
      const barClass = l.status === "running" ? " running" : l.status === "failed" ? " failed" : "";
      const failedRows = Object.keys(l.failedBatches)
        .sort((a, b) => Number(a) - Number(b))
        .map(
          (id) =>
            "<tr><td class=\"mono\">" + esc(id) + "</td><td class=\"mono\">" +
            esc(l.failedBatches[id].error) + "</td><td>×" + l.failedBatches[id].attempts + "</td></tr>",
        )
        .join("");
      const canPause = l.status === "running";
      const canResume = l.status === "paused" || l.status === "failed" || l.status === "cancelled";
      const canCancel = l.status === "running" || l.status === "paused" || l.status === "failed";
      progressHtml =
        '<div id="run-progress-slot"><div class="card">' +
        '<div class="run-head">' + statusChip(l.status) +
        '<span class="subtle">' + esc(l.runId) + "</span>" +
        '<span class="chip">' + esc(l.defName) + "</span>" +
        '<span class="chip">transform: ' + esc(l.transform) + "</span>" +
        (l.message ? '<span class="subtle" style="flex-basis:100%">' + esc(l.message) + "</span>" : "") +
        "</div>" +
        '<div class="bartrack progress-big"><div class="bar' + barClass + '" style="width:' + d.progressPct + '%"></div></div>' +
        '<div class="run-grid">' +
        '<div class="run-cell"><div class="stat-label">ROWS DONE</div><div class="stat-value">' + fmtInt(l.stats.rowsDone) + '<span class="subtle">/' + fmtInt(l.sourceRows) + "</span></div></div>" +
        '<div class="run-cell"><div class="stat-label">BATCHES</div><div class="stat-value">' + d.batchesDone + '<span class="subtle">/' + l.totalBatches + "</span></div></div>" +
        '<div class="run-cell"><div class="stat-label">CURRENT BATCH</div><div class="stat-value">' + (d.currentBatchId !== null ? "#" + esc(d.currentBatchId) : "—") + "</div></div>" +
        '<div class="run-cell"><div class="stat-label">THROUGHPUT</div><div class="stat-value">' + (d.throughputRowsPerSec !== null ? fmtInt(d.throughputRowsPerSec) : "—") + '<span class="subtle"> rows/s</span></div></div>' +
        '<div class="run-cell"><div class="stat-label">ETA</div><div class="stat-value">' + (d.etaSec !== null ? Math.ceil(d.etaSec) + "s" : "—") + "</div></div>" +
        '<div class="run-cell"><div class="stat-label">SKIPPED (RESUME)</div><div class="stat-value">' + l.skippedCompleted + "</div></div>" +
        "</div>" +
        '<div class="spark-wrap">' + '<div class="stat-label" style="margin-bottom:6px">THROUGHPUT SPARKLINE (rows done over time)</div>' + sparkline(l.stats.samples) + "</div>" +
        (Object.keys(l.failedBatches).length
          ? '<div style="margin-top:12px"><h3 class="card-title">Errors with retries</h3><div class="scroll-x"><table class="matrix"><thead><tr><th>BATCH</th><th>ERROR</th><th>ATTEMPTS</th></tr></thead><tbody>' + failedRows + "</tbody></table></div></div>"
          : "") +
        '<div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap">' +
        '<button class="btn ghost small" id="pause-btn" type="button"' + (canPause ? "" : " disabled") + ">⏸ Pause</button>" +
        '<button class="btn ghost small" id="resume-btn" type="button"' + (canResume ? "" : " disabled") + ">▶ Resume</button>" +
        '<button class="btn ghost small" id="retry-btn" type="button"' + (canResume && Object.keys(l.failedBatches).length ? "" : " disabled") + ' title="Resume and re-attempt the failed batches (--retry-failed)">↻ Retry failed</button>' +
        '<button class="btn danger small" id="cancel-btn" type="button"' + (canCancel ? "" : " disabled") + ">✕ Cancel</button>" +
        "</div></div></div>";
    }

    panes.run.innerHTML =
      '<div class="toolbar">' +
      "<div>" +
      '<h2 class="h-title">Run</h2>' +
      '<div class="subtle">checkpointed + throttled execution — the ledger on disk is the source of truth (CLI and UI share one runner)</div>' +
      "</div></div>" +
      '<div class="card">' +
      '<h3 class="card-title">Start a run</h3>' +
      '<div class="target-row">' +
      '<input id="run-def-input" class="target-input" type="text" spellcheck="false" value="' + esc(state.runDef) + '" placeholder="normalize-emails" aria-label="Backfill definition to run" />' +
      '<label class="check-row"><input id="iam-sure" type="checkbox" /> i-am-sure (required)</label>' +
      '<label class="check-row">stop-after-batches <input id="stop-after" class="num-input" type="number" min="1" style="width:84px" placeholder="—" aria-label="Stop after N batches (crash simulation)" /></label>' +
      '<label class="check-row"><input id="keep-going" type="checkbox" /> keep-going</label>' +
      '<button class="btn" id="start-btn" type="button" disabled>▶ Start run</button>' +
      "</div>" +
      '<div class="subtle" style="margin-top:8px">The start button stays disabled until <b>i-am-sure</b> is checked. stop-after-batches = crash simulation: the run pauses after N batches and <b>Resume</b> must skip every completed batch (zero re-work). A prior dry-run is required (B005).</div>' +
      '<div id="run-status" class="subtle target-status" role="status"></div>' +
      "</div>" +
      progressHtml;

    const defInput = $("#run-def-input");
    const sure = $("#iam-sure");
    const startBtn = $("#start-btn");
    const runStatus = $("#run-status");

    if (defInput) {
      state.runDef = state.runDef || "normalize-emails";
      defInput.addEventListener("change", () => {
        state.runDef = defInput.value.trim() || "normalize-emails";
      });
    }
    if (sure && startBtn) {
      sure.addEventListener("change", () => {
        startBtn.disabled = !sure.checked;
      });
    }
    if (startBtn) {
      startBtn.addEventListener("click", async () => {
        const def = defInput ? defInput.value.trim() : "";
        if (!def) {
          if (runStatus) runStatus.textContent = "✗ enter a definition first";
          return;
        }
        state.runDef = def;
        const stopRaw = $("#stop-after") ? $("#stop-after").value.trim() : "";
        const body = { def, iAmSure: true };
        if (stopRaw !== "") body.stopAfterBatches = Number(stopRaw);
        if ($("#keep-going") && $("#keep-going").checked) body.keepGoing = true;
        startBtn.disabled = true;
        if (runStatus) runStatus.textContent = "starting…";
        try {
          const view = await api("/api/run", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
          state.runId = view.ledger.runId;
          state.runView = view;
          if (runStatus) runStatus.textContent = "✓ started " + view.ledger.runId;
          toast("run started — " + view.ledger.runId, "ok");
          renderRunTab();
          startPolling();
        } catch (err) {
          const data = err && err.body;
          if (runStatus) runStatus.textContent = "✗ " + (err && err.message ? err.message : "start failed");
          toast("run refused" + (data && data.error ? " — " + data.error : ""), "err");
        } finally {
          startBtn.disabled = !(sure && sure.checked);
        }
      });
    }

    const bindControl = (id, fn) => {
      const btn = $(id);
      if (btn) btn.addEventListener("click", () => void fn());
    };
    bindControl("#pause-btn", doPause);
    bindControl("#resume-btn", doResume);
    bindControl("#retry-btn", () => doResume(true));
    bindControl("#cancel-btn", doCancel);

    if (view && view.derived.active && !state.pollTimer) startPolling();
  }

  function controlError(prefix, err) {
    toast(prefix + " failed: " + (err && err.message ? err.message : "?"), "err");
    showError(true);
  }

  async function doPause() {
    if (!state.runId) return;
    try {
      state.runView = await api("/api/runs/" + encodeURIComponent(state.runId) + "/pause", { method: "POST" });
      toast("pause requested — honored between batches", "ok");
      renderRunTab();
    } catch (err) {
      controlError("pause", err);
    }
  }

  async function doResume(retryFailed) {
    if (!state.runId) return;
    try {
      state.runView = await api("/api/runs/" + encodeURIComponent(state.runId) + "/resume", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(retryFailed ? { retryFailed: true } : {}),
      });
      toast("resumed — completed batches are skipped (zero re-work)", "ok");
      renderRunTab();
      startPolling();
    } catch (err) {
      controlError("resume", err);
    }
  }

  async function doCancel() {
    if (!state.runId) return;
    try {
      state.runView = await api("/api/runs/" + encodeURIComponent(state.runId) + "/cancel", { method: "POST" });
      toast("cancel requested — honored between batches", "ok");
      renderRunTab();
    } catch (err) {
      controlError("cancel", err);
    }
  }

  function startPolling() {
    stopPolling();
    const tick = async () => {
      state.pollTimer = null;
      if (!state.runId || !panes.run || panes.run.classList.contains("hidden")) {
        return; // paused polling while the tab is hidden — resumed on tab open
      }
      try {
        const view = await api("/api/runs/" + encodeURIComponent(state.runId));
        state.runView = view;
        renderRunProgress();
        if (view.derived.active) {
          state.pollTimer = setTimeout(tick, 1000);
        } else {
          toast("run " + view.ledger.status + " — " + view.ledger.stats.rowsDone + "/" + view.ledger.sourceRows + " rows", view.ledger.status === "completed" ? "ok" : "err");
          void loadRuns().then(() => {
            if (!panes.runs.classList.contains("hidden")) renderRuns();
            if (!panes.verify.classList.contains("hidden")) renderVerify();
          });
        }
      } catch (err) {
        showError(true);
        state.pollTimer = setTimeout(tick, 3000);
      }
    };
    void tick();
  }

  function stopPolling() {
    if (state.pollTimer) {
      clearTimeout(state.pollTimer);
      state.pollTimer = null;
    }
  }

  /** Re-render ONLY the progress card while polling (keeps inputs alive). */
  function renderRunProgress() {
    const card = document.getElementById("run-progress-slot");
    if (!card) {
      renderRunTab();
      return;
    }
    const view = state.runView;
    if (!view) return;
    const l = view.ledger;
    const d = view.derived;
    const failedCount = Object.keys(l.failedBatches).length;
    const failedRows = Object.keys(l.failedBatches)
      .sort((a, b) => Number(a) - Number(b))
      .map(
        (id) =>
          "<tr><td class=\"mono\">" + esc(id) + "</td><td class=\"mono\">" +
          esc(l.failedBatches[id].error) + "</td><td>×" + l.failedBatches[id].attempts + "</td></tr>",
      )
      .join("");
    card.innerHTML =
      '<div class="card">' +
      '<div class="run-head">' + statusChip(l.status) +
      '<span class="subtle">' + esc(l.runId) + "</span>" +
      '<span class="chip">' + esc(l.defName) + "</span>" +
      '<span class="chip">transform: ' + esc(l.transform) + "</span>" +
      (l.message ? '<span class="subtle" style="flex-basis:100%">' + esc(l.message) + "</span>" : "") +
      "</div>" +
      '<div class="bartrack progress-big"><div class="bar' + (l.status === "running" ? " running" : l.status === "failed" ? " failed" : "") + '" style="width:' + d.progressPct + '%"></div></div>' +
      '<div class="run-grid">' +
      '<div class="run-cell"><div class="stat-label">ROWS DONE</div><div class="stat-value">' + fmtInt(l.stats.rowsDone) + '<span class="subtle">/' + fmtInt(l.sourceRows) + "</span></div></div>" +
      '<div class="run-cell"><div class="stat-label">BATCHES</div><div class="stat-value">' + d.batchesDone + '<span class="subtle">/' + l.totalBatches + "</span></div></div>" +
      '<div class="run-cell"><div class="stat-label">CURRENT BATCH</div><div class="stat-value">' + (d.currentBatchId !== null ? "#" + esc(d.currentBatchId) : "—") + "</div></div>" +
      '<div class="run-cell"><div class="stat-label">THROUGHPUT</div><div class="stat-value">' + (d.throughputRowsPerSec !== null ? fmtInt(d.throughputRowsPerSec) : "—") + '<span class="subtle"> rows/s</span></div></div>' +
      '<div class="run-cell"><div class="stat-label">ETA</div><div class="stat-value">' + (d.etaSec !== null ? Math.ceil(d.etaSec) + "s" : "—") + "</div></div>" +
      '<div class="run-cell"><div class="stat-label">SKIPPED (RESUME)</div><div class="stat-value">' + l.skippedCompleted + "</div></div>" +
      "</div>" +
      '<div class="spark-wrap">' + '<div class="stat-label" style="margin-bottom:6px">THROUGHPUT SPARKLINE (rows done over time)</div>' + sparkline(l.stats.samples) + "</div>" +
      (failedCount
        ? '<div style="margin-top:12px"><h3 class="card-title">Errors with retries</h3><div class="scroll-x"><table class="matrix"><thead><tr><th>BATCH</th><th>ERROR</th><th>ATTEMPTS</th></tr></thead><tbody>' + failedRows + "</tbody></table></div></div>"
        : "") +
      '<div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap">' +
      '<button class="btn ghost small" id="pause-btn" type="button"' + (l.status === "running" ? "" : " disabled") + ">⏸ Pause</button>" +
      '<button class="btn ghost small" id="resume-btn" type="button"' + (["paused", "failed", "cancelled"].includes(l.status) ? "" : " disabled") + ">▶ Resume</button>" +
      '<button class="btn ghost small" id="retry-btn" type="button"' + (["paused", "failed", "cancelled"].includes(l.status) && failedCount ? "" : " disabled") + '>↻ Retry failed</button>' +
      '<button class="btn danger small" id="cancel-btn" type="button"' + (["running", "paused", "failed"].includes(l.status) ? "" : " disabled") + ">✕ Cancel</button>" +
      "</div></div>";
    const bindControl = (id, fn) => {
      const btn = $(id);
      if (btn) btn.addEventListener("click", () => void fn());
    };
    bindControl("#pause-btn", doPause);
    bindControl("#resume-btn", doResume);
    bindControl("#retry-btn", () => doResume(true));
    bindControl("#cancel-btn", doCancel);
  }

  // ── Runs tab ────────────────────────────────────────────────
  async function loadRuns() {
    try {
      const data = await api("/api/runs");
      state.runs = data.runs || [];
      return state.runs;
    } catch (err) {
      showError(true);
      return [];
    }
  }

  function renderRuns() {
    const runs = state.runs;
    const rows = runs
      .map(
        (r) =>
          '<tr class="clickable" data-run="' + esc(r.runId) + '">' +
          '<td class="mono">' + esc(r.runId) + "</td>" +
          "<td>" + esc(r.defName) + "</td>" +
          "<td>" + statusChip(r.status) + "</td>" +
          '<td class="mono">' + fmtInt(r.rowsDone) + "/" + fmtInt(r.sourceRows) + "</td>" +
          '<td class="mono">' + r.batchesDone + "/" + r.totalBatches + "</td>" +
          "<td>" + r.failedBatchCount + "</td>" +
          "<td>" + r.errors + "</td>" +
          "<td>" + (r.skippedCompleted > 0 ? '<span class="chip skipped">' + r.skippedCompleted + "</span>" : "0") + "</td>" +
          '<td class="mono">' + esc(fmtAgo(r.updatedAt)) + "</td>" +
          "</tr>",
      )
      .join("");

    let detailHtml = "";
    if (state.selectedRunId && state.runDetail) {
      const l = state.runDetail.ledger;
      const d = state.runDetail.derived;
      detailHtml =
        '<div class="card">' +
        '<h3 class="card-title">Ledger detail — <span class="subtle">' + esc(l.runId) + "</span></h3>" +
        '<dl class="kv">' +
        "<dt>status</dt><dd>" + esc(l.status) + (l.message ? " — " + esc(l.message) : "") + "</dd>" +
        "<dt>def</dt><dd>" + esc(l.defName) + " (" + esc(l.defPath) + ")</dd>" +
        "<dt>transform</dt><dd>" + esc(l.transform) + "</dd>" +
        "<dt>progress</dt><dd>" + fmtInt(l.stats.rowsDone) + "/" + fmtInt(l.sourceRows) + " rows · " + d.batchesDone + "/" + l.totalBatches + " batches · " + d.progressPct + "%</dd>" +
        "<dt>throttle</dt><dd>" + fmtInt(l.throttleRowsPerSec) + " rows/s · batch size " + fmtInt(l.batchSize) + "</dd>" +
        "<dt>skipped-completed</dt><dd>" + l.skippedCompleted + " batch(es) skipped on resume — the zero-rework counter</dd>" +
        "<dt>failed batches</dt><dd>" +
        (Object.keys(l.failedBatches).length
          ? Object.keys(l.failedBatches)
              .sort((a, b) => Number(a) - Number(b))
              .map((id) => "batch " + esc(id) + " ×" + l.failedBatches[id].attempts + " — " + esc(l.failedBatches[id].error))
              .join("<br>")
          : "none") +
        "</dd>" +
        "<dt>done batches</dt><dd>" + (l.doneBatchIds.length ? l.doneBatchIds.join(", ") : "none") + "</dd>" +
        "<dt>source</dt><dd>" + esc(l.source) + " (sha256 " + esc(l.sourceHash.slice(0, 16)) + "…)</dd>" +
        "<dt>output</dt><dd>" + esc(l.output) + "</dd>" +
        "<dt>started / updated</dt><dd>" + esc(fmtAgo(l.stats.startedAt)) + " → " + esc(fmtAgo(l.stats.updatedAt)) + "</dd>" +
        "</dl></div>";
    }

    panes.runs.innerHTML =
      '<div class="toolbar">' +
      "<div>" +
      '<h2 class="h-title">Runs</h2>' +
      '<div class="subtle">every ledger in data/backfills/ — survives server restarts; click a row for the full ledger</div>' +
      "</div>" +
      '<button class="btn ghost" id="runs-refresh" type="button">↻ Refresh</button>' +
      "</div>" +
      '<div class="card"><div class="scroll-x"><table class="matrix">' +
      "<thead><tr><th>RUN</th><th>DEF</th><th>STATUS</th><th>ROWS</th><th>BATCHES</th><th>FAILED</th><th>ERRORS</th><th>SKIPPED</th><th>UPDATED</th></tr></thead>" +
      "<tbody>" + (rows || '<tr><td colspan="9" class="subtle">no runs yet — start one on the Run tab</td></tr>') + "</tbody>" +
      "</table></div></div>" +
      detailHtml;

    const refresh = $("#runs-refresh");
    if (refresh) refresh.addEventListener("click", async () => { await loadRuns(); renderRuns(); toast("runs refreshed", "ok"); });
    panes.runs.querySelectorAll("tr.clickable").forEach((tr) => {
      tr.addEventListener("click", async () => {
        state.selectedRunId = tr.dataset.run;
        try {
          state.runDetail = await api("/api/runs/" + encodeURIComponent(state.selectedRunId));
          renderRuns();
        } catch (err) {
          toast("could not load ledger: " + (err && err.message ? err.message : "?"), "err");
        }
      });
    });
  }

  // ── Verify tab ──────────────────────────────────────────────
  function renderVerify() {
    const runs = state.runs;
    const options = runs
      .map((r) => {
        const label = r.defName + " · " + r.runId + " (" + r.status + ")";
        const selected = state.verifyRunId === r.runId ? " selected" : "";
        return '<option value="' + esc(r.runId) + '"' + selected + ">" + esc(label) + "</option>";
      })
      .join("");

    let reportHtml = '<div class="card"><div class="subtle">Pick a <b>completed</b> run and press Verify — recomputes ALL invariants over the FULL output + row-count diff + sample re-diff.</div></div>';
    if (state.verifyReport) {
      const rep = state.verifyReport;
      const invRows = rep.invariants
        .map(
          (i) =>
            '<div class="inv-row"><span class="chip ' + (i.ok ? (i.skipped ? "skipped" : "pass") : "failed") + '">' +
            (i.skipped ? "skipped" : i.ok ? "pass" : "FAIL") + "</span>" +
            '<span class="chip">' + esc(i.id) + "</span>" +
            '<span class="inv-detail">' + esc(i.check) + " — " + esc(i.detail) + "</span>" +
            (i.violations.length ? '<span class="chip failed">ids: ' + i.violations.join(", ") + "</span>" : "") +
            "</div>",
        )
        .join("");
      reportHtml =
        '<div class="verify-banner ' + (rep.ok ? "ok" : "bad") + '">' +
        (rep.ok ? "✓ verify PASSED" : "✗ verify FAILED") +
        " — run " + esc(rep.meta.runId) + " (" + esc(rep.meta.defName) + ")</div>" +
        '<div class="stats">' +
        statCard("total", "Source rows", fmtInt(rep.rowCountDiff.source)) +
        statCard("batches", "Output rows", fmtInt(rep.rowCountDiff.output)) +
        statCard(rep.rowCountDiff.equal ? "eta" : "errors", "Row count", rep.rowCountDiff.equal ? "match" : "MISMATCH") +
        statCard(rep.rediff.mismatches ? "errors" : "eta", "Re-diff mismatches", rep.rediff.mismatches) +
        "</div>" +
        '<div class="card"><h3 class="card-title">Invariants (full output)</h3>' + (invRows || '<div class="subtle">none declared</div>') + "</div>" +
        '<div class="card"><h3 class="card-title">Sample re-diff</h3><div class="subtle">' +
        rep.rediff.batches + " batch(es) · " + fmtInt(rep.rediff.rowsCompared) + " rows compared · " + rep.rediff.mismatches + " mismatch(es)" +
        (rep.rediff.first.length
          ? "</div><pre class=\"code\">" + esc(rep.rediff.first.map((m) => "batch " + m.batchId + " id " + m.id + " field " + m.field + ": " + m.expected + " → " + m.actual).join("\n")) + "</pre>"
          : "</div>") +
        "</div>" +
        (rep.findings.length ? '<div class="card"><h3 class="card-title">Findings</h3>' + rep.findings.map(findingCard).join("") + "</div>" : "");
    }

    panes.verify.innerHTML =
      '<div class="toolbar">' +
      "<div>" +
      '<h2 class="h-title">Verify</h2>' +
      '<div class="subtle">the last mile of a safe backfill: prove the output before you trust it (exit 1 on the CLI when it fails)</div>' +
      "</div></div>" +
      '<div class="card"><div class="target-row">' +
      '<select id="verify-select" class="tl-select" style="flex:1 1 320px">' + (options || '<option>no runs yet</option>') + "</select>" +
      '<button class="btn" id="verify-btn" type="button">Verify run</button>' +
      "</div></div>" +
      reportHtml;

    const btn = $("#verify-btn");
    const sel = $("#verify-select");
    if (btn && sel) {
      btn.addEventListener("click", async () => {
        const runId = sel.value;
        if (!runId) return;
        state.verifyRunId = runId;
        btn.disabled = true;
        btn.textContent = "verifying…";
        try {
          state.verifyReport = await api("/api/verify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ runId }),
          });
          renderVerify();
          toast(state.verifyReport.ok ? "verify PASSED" : "verify FAILED", state.verifyReport.ok ? "ok" : "err");
        } catch (err) {
          toast("verify failed: " + (err && err.message ? err.message : "?"), "err");
        } finally {
          btn.disabled = false;
          btn.textContent = "Verify run";
        }
      });
    }
  }

  // ── Compare tab ─────────────────────────────────────────────
  function fmtDelta(v, digits) {
    if (v === null || v === undefined) return "—";
    const s = digits ? Number(v).toFixed(digits) : String(v);
    return Number(v) > 0 ? "+" + s : s;
  }

  function renderCompare() {
    const runs = state.runs;
    const optHtml = (selectedId, fallbackId) =>
      runs
        .map((r) => {
          const selected = selectedId ? selectedId === r.runId : r.runId === fallbackId;
          return (
            '<option value="' + esc(r.runId) + '"' + (selected ? " selected" : "") + ">" +
            esc(r.runId + " · " + r.defName + " · " + r.status) + "</option>"
          );
        })
        .join("");
    const fallbackA = runs.length ? runs[0].runId : "";
    const fallbackB = runs.length > 1 ? runs[1].runId : fallbackA;
    const optionsA = optHtml(state.compareA, fallbackA);
    const optionsB = optHtml(state.compareB, fallbackB);

    let resultHtml =
      '<div class="card"><div class="subtle">Pick two runs and press Compare — side-by-side ledger stats, sample-derived throughput, B − A deltas and the doneBatchIds set diff. Read-only: compares the two ledger files, no history entries.</div></div>';
    if (state.compareResult) {
      const r = state.compareResult;
      const d = r.deltas;
      const bs = r.batchSet;
      const rows = [
        ["Rows done", fmtInt(r.a.rowsDone), fmtInt(r.b.rowsDone), fmtDelta(d.rowsDone)],
        ["Batches done", r.a.batchesDone + "/" + r.a.totalBatches, r.b.batchesDone + "/" + r.b.totalBatches, fmtDelta(d.batchesDone)],
        ["Errors", String(r.a.errors), String(r.b.errors), fmtDelta(d.errors)],
        ["Skipped-completed", String(r.a.skippedCompleted), String(r.b.skippedCompleted), fmtDelta(d.skippedCompleted)],
        [
          "Duration (s)",
          r.a.durationSec === null ? "—" : r.a.durationSec.toFixed(2),
          r.b.durationSec === null ? "—" : r.b.durationSec.toFixed(2),
          fmtDelta(d.durationSec, 2),
        ],
        [
          "Avg throughput (rows/s)",
          r.a.avgThroughputRowsPerSec === null ? "—" : r.a.avgThroughputRowsPerSec.toFixed(1),
          r.b.avgThroughputRowsPerSec === null ? "—" : r.b.avgThroughputRowsPerSec.toFixed(1),
          fmtDelta(d.avgThroughputRowsPerSec, 1),
        ],
        [
          "Peak throughput (rows/s)",
          r.a.peakThroughputRowsPerSec === null ? "—" : r.a.peakThroughputRowsPerSec.toFixed(1),
          r.b.peakThroughputRowsPerSec === null ? "—" : r.b.peakThroughputRowsPerSec.toFixed(1),
          "—",
        ],
        ["Progress", r.a.progressPct + "%", r.b.progressPct + "%", fmtDelta(r.b.progressPct - r.a.progressPct)],
      ];
      const trs = rows
        .map(
          (row) =>
            "<tr><td>" + esc(row[0]) + '</td><td class="mono">' + esc(row[1]) + '</td><td class="mono">' + esc(row[2]) +
            '</td><td class="mono">' + esc(row[3]) + "</td></tr>",
        )
        .join("");
      resultHtml =
        '<div class="card">' +
        '<h3 class="card-title">Side-by-side — <span class="subtle">A = ' + esc(r.a.runId) + " · B = " + esc(r.b.runId) + " · Δ = B − A</span></h3>" +
        '<div class="scroll-x"><table class="matrix">' +
        "<thead><tr><th>METRIC</th><th>A</th><th>B</th><th>Δ</th></tr></thead>" +
        "<tbody>" + trs + "</tbody>" +
        "</table></div>" +
        '<div class="subtle" style="margin-top:8px">same def: ' + (r.sameDef ? "yes" : "no") + " · same source: " + (r.sameSource ? "yes" : "no") +
        " — " + esc(r.note) + "</div>" +
        "</div>" +
        '<div class="card"><h3 class="card-title">Batch sets (doneBatchIds)</h3>' +
        '<div class="stats">' +
        statCard("total", "Shared", fmtInt(bs.shared)) +
        statCard("batches", "Only in A", fmtInt(bs.onlyInA)) +
        statCard("eta", "Only in B", fmtInt(bs.onlyInB)) +
        statCard(bs.onlyInA + bs.onlyInB > 0 ? "errors" : "eta", "Set difference", fmtInt(bs.onlyInA + bs.onlyInB)) +
        "</div>" +
        '<div class="subtle">sample only-in-A: ' + esc(bs.sampleOnlyInA.join(", ") || "(none)") +
        " · sample only-in-B: " + esc(bs.sampleOnlyInB.join(", ") || "(none)") + " — ids capped at 8</div>" +
        "</div>";
    }

    panes.compare.innerHTML =
      '<div class="toolbar">' +
      "<div>" +
      '<h2 class="h-title">Compare</h2>' +
      '<div class="subtle">two run ledgers side by side — throughput from stats.samples, batch sets from doneBatchIds (read-only)</div>' +
      "</div>" +
      '<button class="btn ghost" id="compare-refresh" type="button">↻ Refresh</button>' +
      "</div>" +
      '<div class="card"><div class="target-row">' +
      '<select id="compare-select-a" class="tl-select" style="flex:1 1 300px" aria-label="Run A">' + (optionsA || '<option>no runs yet</option>') + "</select>" +
      '<select id="compare-select-b" class="tl-select" style="flex:1 1 300px" aria-label="Run B">' + (optionsB || '<option>no runs yet</option>') + "</select>" +
      '<button class="btn" id="compare-btn" type="button"' + (runs.length ? "" : " disabled") + ">Compare</button>" +
      "</div></div>" +
      resultHtml;

    const refresh = $("#compare-refresh");
    if (refresh) refresh.addEventListener("click", async () => { await loadRuns(); renderCompare(); toast("runs refreshed", "ok"); });
    const btn = $("#compare-btn");
    const selA = $("#compare-select-a");
    const selB = $("#compare-select-b");
    if (btn && selA && selB && runs.length) {
      btn.addEventListener("click", async () => {
        const a = selA.value;
        const b = selB.value;
        if (!a || !b) return;
        state.compareA = a;
        state.compareB = b;
        btn.disabled = true;
        btn.textContent = "comparing…";
        try {
          state.compareResult = await api("/api/compare?a=" + encodeURIComponent(a) + "&b=" + encodeURIComponent(b));
          renderCompare();
          showError(false);
        } catch (err) {
          toast("compare failed: " + (err && err.message ? err.message : "?"), "err");
        } finally {
          btn.disabled = false;
          btn.textContent = "Compare";
        }
      });
    }
  }

  // ── History tab ─────────────────────────────────────────────
  function renderHistory() {
    const entries = (state.history && state.history.entries) || [];
    panes.history.innerHTML =
      '<div class="toolbar">' +
      "<div>" +
      '<h2 class="h-title">History</h2>' +
      '<div class="subtle">the last ' + 8 + " actions — plan, dry-run, run, pause/resume/cancel, verify, reset (newest first)</div>" +
      "</div></div>" +
      '<div class="history-list">' +
      (entries.length
        ? entries
            .map(
              (e) =>
                '<div class="history-item">' +
                '<span class="history-target"><span class="chip" style="margin-right:8px">' + esc(e.action) + "</span>" + esc(e.target) + " — " + esc(e.summary) + "</span>" +
                '<span class="history-meta">' + esc(fmtAgo(e.at)) + "</span>" +
                "</div>",
            )
            .join("")
        : '<div class="empty">no actions recorded yet</div>') +
      "</div>";
  }

  // ── Docs tab ────────────────────────────────────────────────
  function renderDocs(data) {
    panes.docs.innerHTML = '<div class="docs">' + data.html + "</div>";
  }

  // ── tab loading (lazy, cached) ──────────────────────────────
  async function loadTab(tab) {
    if (tab === "creator") { state.loaded.creator = true; return; } /* __creator_tab_support__ */
    const pane = panes[tab];
    if (tab === "dashboard") {
      if (!state.registry) {
        pane.innerHTML = SKELETON_DASH;
        try {
          state.registry = await api("/api/report");
          setVersion(state.registry.meta.version);
        } catch (err) {
          pane.innerHTML = '<div class="empty">Could not load the registry.</div>';
          showError(true);
          return;
        }
      }
      if (!state.plan && !state.dryRun && state.registry.defs.length > 0) {
        // auto-plan the first bundled def so the dashboard is never empty
        try {
          state.plan = await api("/api/plan?def=" + encodeURIComponent(state.registry.defs[0].defName));
        } catch (err) {
          /* leave the empty state */
        }
      }
      renderDashboard();
      state.loaded.dashboard = true;
      return;
    }
    if (tab === "run") {
      renderRunTab();
      state.loaded.run = true;
      // adopt the most recent active run (survives a page reload mid-run)
      if (!state.runView || (!state.runView.derived.active && ["completed", "failed", "cancelled"].includes(state.runView.ledger.status))) {
        try {
          const data = await api("/api/runs");
          const active = (data.runs || []).find((r) => r.status === "running");
          if (active && (!state.runId || state.runId !== active.runId)) {
            state.runId = active.runId;
            state.runView = await api("/api/runs/" + encodeURIComponent(active.runId));
            renderRunTab();
            startPolling();
          } else if (state.runId) {
            state.runView = await api("/api/runs/" + encodeURIComponent(state.runId));
            renderRunTab();
            if (state.runView.derived.active) startPolling();
          }
        } catch (err) {
          /* keep whatever is rendered */
        }
      } else if (state.runView && state.runView.derived.active && !state.pollTimer) {
        startPolling();
      }
      return;
    }
    if (tab === "runs") {
      pane.innerHTML = SKELETON_LIST;
      await loadRuns();
      renderRuns();
      state.loaded.runs = true;
      return;
    }
    if (tab === "verify") {
      pane.innerHTML = SKELETON_LIST;
      await loadRuns();
      renderVerify();
      state.loaded.verify = true;
      return;
    }
    if (tab === "compare") {
      pane.innerHTML = SKELETON_LIST;
      await loadRuns();
      renderCompare();
      state.loaded.compare = true;
      return;
    }
    if (tab === "history") {
      pane.innerHTML = SKELETON_LIST;
      try {
        state.history = await api("/api/history");
        renderHistory();
      } catch (err) {
        pane.innerHTML = '<div class="empty">Could not load history.</div>';
        showError(true);
      }
      state.loaded.history = true;
      return;
    }
    // docs
    pane.innerHTML = SKELETON_PRE;
    try {
      if (!state.docs) state.docs = await api("/api/docs");
      renderDocs(state.docs);
    } catch (err) {
      pane.innerHTML = '<div class="empty">Could not load the docs.</div>';
      showError(true);
    }
    state.loaded.docs = true;
  }

  function switchTab(tab) {
    document.querySelectorAll(".tab").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tab);
      b.setAttribute("aria-selected", b.dataset.tab === tab ? "true" : "false");
    });
    Object.entries(panes).forEach(([name, el]) => el.classList.toggle("hidden", name !== tab));
    if (tab !== "run") {
      // keep polling while hidden? No — the runner is server-side; resume polling on return.
      stopPolling();
    }
    void loadTab(tab);
  }

  document.querySelectorAll(".tab").forEach((b) => {
    b.addEventListener("click", () => switchTab(b.dataset.tab));
  });

  switchTab("dashboard");
})();
