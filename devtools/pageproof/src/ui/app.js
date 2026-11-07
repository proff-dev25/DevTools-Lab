/* PageProof SPA — vanilla JS, no build step, no CDNs. */
(() => {
  const api = (p) =>
    fetch(p + (p.includes("?") ? "&" : "?") + "XTransformPort=" + window.XT_PORT).then((r) => {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    });
  const apiPost = (p, body) =>
    fetch(p + (p.includes("?") ? "&" : "?") + "XTransformPort=" + window.XT_PORT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).then((r) => {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    });

  const state = { configs: null, invariants: [], fixture: null, report: null, runLoaded: false, docsLoaded: false, running: false };

  const $ = (sel) => document.querySelector(sel);
  const esc = (s) =>
    String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  const banner = $("#error-banner");
  const showBanner = () => banner.classList.remove("hidden");
  const hideBanner = () => banner.classList.add("hidden");

  // ------------------------------------------------------------ tabs ----
  document.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => activateTab(btn.dataset.tab));
  });

  function activateTab(name) {
    document.querySelectorAll(".tab").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === name);
      b.setAttribute("aria-selected", b.dataset.tab === name ? "true" : "false");
    });
    document.querySelectorAll(".tab-panel").forEach((p) => {
      p.classList.toggle("active", p.id === "tab-" + name);
    });
    if (name === "run") loadRunTab();
    if (name === "results") loadResultsTab();
    if (name === "docs") loadDocsTab();
  }

  const skeletons = (n) => Array.from({ length: n }, () => '<div class="skeleton"></div>').join("");

  // ------------------------------------------------------------ run tab ----
  async function loadRunTab() {
    const panel = $("#tab-run");
    if (state.runLoaded && state.configs) return renderRunTab();
    panel.innerHTML = skeletons(2);
    try {
      const [cfg, fixture] = await Promise.all([api("/api/configs"), api("/api/fixture/status")]);
      state.configs = cfg.configs[0] ?? null;
      state.invariants = cfg.invariants ?? [];
      state.fixture = fixture;
      hideBanner();
      state.runLoaded = true;
      renderRunTab();
    } catch {
      showBanner();
      panel.innerHTML = '<div class="empty-note">Could not load target config.</div>';
    }
  }

  function renderRunTab() {
    const panel = $("#tab-run");
    const target = state.configs;
    const fixture = state.fixture;
    const running = fixture && fixture.running;
    const chips = (target.endpoints || [])
      .map(
        (e) =>
          `<span class="chip">${esc(e.name)} <span class="mode-badge ${esc(e.mode)}">${esc(e.mode)}</span></span>`,
      )
      .join(" ");
    const invariants = state.invariants
      .map(
        (inv) => `
        <label class="invariant-row">
          <input type="checkbox" class="inv-check" value="${esc(inv.name)}" checked>
          <span class="inv-name">${esc(inv.name)}</span>
          <span class="inv-desc">${esc(inv.description)}</span>
        </label>`,
      )
      .join("");

    panel.innerHTML = `
      <div class="card">
        <h2>Target <span class="hint">bundled demo config — CLI ⇄ UI parity</span></h2>
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
          <span class="inv-name" style="font-size:15px">${esc(target.name)}</span>
          <span class="mono muted">${esc(target.baseUrl)}</span>
          <span class="pill ${running ? "running" : "stopped"}" id="fixture-pill">
            <span class="dot"></span>${running ? `running :${fixture.port}` : "stopped"}
          </span>
          <button class="btn small" id="fixture-start">Start</button>
          <button class="btn small" id="fixture-stop">Stop</button>
        </div>
        <div style="margin-top:12px">${chips}</div>
      </div>
      <div class="card">
        <h2>Invariants <span class="hint">checked invariants run against every endpoint</span></h2>
        ${invariants}
        <div style="margin-top:14px">
          <button class="btn primary" id="run-btn">▶ Run invariants</button>
        </div>
      </div>`;

    $("#fixture-start").addEventListener("click", () => fixtureAction("start"));
    $("#fixture-stop").addEventListener("click", () => fixtureAction("stop"));
    $("#run-btn").addEventListener("click", runInvariants);
  }

  async function fixtureAction(what) {
    try {
      state.fixture = await apiPost(`/api/fixture/${what}`);
      renderRunTab();
    } catch {
      showBanner();
    }
  }

  async function runInvariants() {
    if (state.running) return;
    const btn = $("#run-btn");
    const checked = [...document.querySelectorAll(".inv-check:checked")].map((c) => c.value);
    state.running = true;
    btn.disabled = true;
    btn.textContent = "Running…";
    try {
      const report = await apiPost("/api/run", checked.length ? { invariants: checked } : {});
      state.report = report;
      state.running = false;
      activateTab("results");
    } catch (err) {
      showBanner();
      state.running = false;
      btn.disabled = false;
      btn.textContent = "▶ Run invariants";
    }
  }

  // ------------------------------------------------------------ results tab ----
  async function loadResultsTab() {
    const panel = $("#tab-results");
    if (state.report) return renderResults();
    if (state.resultsLoadedEmpty) return renderResults();
    panel.innerHTML = skeletons(3);
    try {
      state.report = await api("/api/report");
      hideBanner();
      renderResults();
    } catch {
      hideBanner(); // a missing report is not an API outage
      panel.innerHTML =
        '<div class="card"><div class="empty-note">No report yet — run the invariants from the Run tab.</div></div>';
      state.resultsLoadedEmpty = true;
    }
  }

  function summaryStrip(report) {
    const s = report.stats;
    return `
      <div class="summary-strip">
        <span class="count pass">✓ ${s.pass} pass</span>
        <span class="count fail">✗ ${s.fail} fail</span>
        <span class="count warn">! ${s.warn} warn</span>
        <span class="meta">${esc(report.meta.target)} · ${s.totalRequests} requests · ${(s.durationMs / 1000).toFixed(2)}s</span>
      </div>`;
  }

  function evidenceHtml(f) {
    const ev = f.evidence || {};
    const out = [];
    if (Array.isArray(ev.duplicateIds) && ev.duplicateIds.length) {
      out.push(
        `<div class="evidence-block"><div class="evidence-label">Duplicated ids</div><div class="id-chips">` +
          ev.duplicateIds.map((id) => `<span class="id-chip dup">${esc(id)}</span>`).join("") + `</div></div>`,
      );
    }
    if (Array.isArray(ev.skippedIds) && ev.skippedIds.length) {
      out.push(
        `<div class="evidence-block"><div class="evidence-label">Skipped ids</div><div class="id-chips">` +
          ev.skippedIds.map((id) => `<span class="id-chip skip">${esc(id)}</span>`).join("") + `</div></div>`,
      );
    }
    if (Array.isArray(ev.probes) && ev.probes.length) {
      out.push(
        `<div class="evidence-block"><div class="evidence-label">Probe results</div><div class="mono muted" style="font-size:12px">` +
          ev.probes.map((p) => esc(JSON.stringify(p))).join("<br>") + `</div></div>`,
      );
    }
    if (ev.firstFetch || ev.secondFetch) {
      out.push(
        `<div class="evidence-block"><div class="evidence-label">Page-repeat probe</div>` +
          `<div class="mono muted" style="font-size:12px">first [${esc((ev.firstFetch || []).join(", "))}] → second [${esc((ev.secondFetch || []).join(", "))}]</div></div>`,
      );
    }
    return out.join("");
  }

  function timelineHtml(stats) {
    const tl = stats.writerTimeline;
    if (!Array.isArray(tl) || tl.length === 0) return "";
    const maxTs = Math.max(...tl.map((b) => b.ts || 0), 1);
    const bars = tl
      .map(
        (b, i) =>
          `<span class="bar ${b.status >= 400 ? "err" : ""}" style="left:${((b.ts || 0) / maxTs) * 100}%" title="insert #${i + 1} · HTTP ${b.status} · ${b.ms}ms · t+${b.ts || 0}ms"></span>`,
      )
      .join("");
    return `
      <div class="evidence-block">
        <div class="evidence-label">Writer timeline — ${tl.length} inserts while the reader paged</div>
        <div class="timeline">${bars}</div>
        <div class="timeline-caption">t=0 → t+${maxTs}ms</div>
      </div>`;
  }

  function extraStats(stats) {
    const known = ["requests", "items", "durationMs", "writerTimeline"];
    const extras = Object.entries(stats)
      .filter(([k, v]) => !known.includes(k) && (typeof v === "string" || typeof v === "number" || typeof v === "boolean"))
      .map(([k, v]) => `${k}: ${esc(String(v))}`);
    return extras.length ? `<div class="mono muted" style="font-size:11.5px;margin-top:6px">${extras.join(" · ")}</div>` : "";
  }

  function resultCard(r) {
    const findings = r.findings
      .map(
        (f) => `
        <div class="finding">
          <div class="finding-head">
            <span class="sev-badge ${esc(f.severity)}">${esc(f.severity)}</span>
            <span class="mono muted">${esc(f.id)}</span>
            <span class="finding-title">${esc(f.title)}</span>
          </div>
          <div class="finding-detail">${esc(f.detail)}</div>
          ${evidenceHtml(f)}
          ${f.fix ? `<div class="fix-line">→ Fix: ${esc(f.fix)}</div>` : ""}
        </div>`,
      )
      .join("");
    const s = r.stats;
    const statsLine = `${s.requests} reqs · ${s.items} items · ${s.durationMs}ms`;
    const badge = r.status === "pass" ? "✓ PASS" : r.status === "fail" ? "✗ FAIL" : "! WARN";
    return `
      <div class="card result-card">
        <div class="result-header">
          <span class="inv-title">${esc(r.invariant)}</span>
          <span class="chip">${esc(r.endpoint)}</span>
          <span class="status-badge ${esc(r.status)}">${badge}</span>
          <span class="stats">${esc(statsLine)}</span>
        </div>
        ${findings}
        ${timelineHtml(s)}
        ${extraStats(s)}
      </div>`;
  }

  function renderResults() {
    const panel = $("#tab-results");
    const report = state.report;
    if (!report) {
      panel.innerHTML = '<div class="card"><div class="empty-note">No report yet.</div></div>';
      return;
    }
    const endpoints = [...new Set(report.results.map((r) => r.endpoint))];
    const grouped = endpoints
      .map((ep) => {
        const rows = report.results.filter((r) => r.endpoint === ep);
        const cards = rows.map(resultCard).join("");
        return `<h2 style="margin:20px 0 10px;font-size:15px">${esc(ep)} <span class="hint muted">endpoint results</span></h2>${cards}`;
      })
      .join("");
    panel.innerHTML = summaryStrip(report) + grouped;
  }

  // ------------------------------------------------------------ docs tab ----
  async function loadDocsTab() {
    const panel = $("#tab-docs");
    if (state.docsLoaded) return;
    panel.innerHTML = skeletons(4);
    try {
      const docs = await api("/api/docs");
      panel.innerHTML = `<div class="card docs-body">${docs.html}</div>`;
      state.docsLoaded = true;
    } catch {
      showBanner();
      panel.innerHTML = '<div class="empty-note">Could not load docs.</div>';
    }
  }

  // ------------------------------------------------------------ boot ----
  loadRunTab();
})();
