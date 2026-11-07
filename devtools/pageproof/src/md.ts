/**
 * Minimal escape-first markdown → HTML renderer (no dependencies).
 * All input is HTML-escaped BEFORE any markdown transform, so rendered docs can
 * never inject markup. Supports: headings, bold/italic/inline code, fenced code
 * blocks, unordered/ordered lists, links, blockquotes, pipe tables and <hr>s.
 */

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Inline transforms on ALREADY-ESCAPED text. */
function inline(escaped: string): string {
  let s = escaped;
  s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>');
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  s = s.replace(/_([^_]+)_/g, "<em>$1</em>");
  return s;
}

export function mdToHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let para: string[] = [];
  let list: { type: "ul" | "ol"; items: string[] } | null = null;
  let quote: string[] = [];
  let code: { lang: string; body: string[] } | null = null;
  let table: string[] | null = null;

  const flushPara = () => { if (para.length) { out.push(`<p>${inline(escapeHtml(para.join(" ")))}</p>`); para = []; } };
  const flushList = () => {
    if (list) {
      out.push(`<${list.type}>${list.items.map((i) => `<li>${inline(escapeHtml(i))}</li>`).join("")}</${list.type}>`);
      list = null;
    }
  };
  const flushQuote = () => { if (quote.length) { out.push(`<blockquote><p>${inline(escapeHtml(quote.join(" ")))}</p></blockquote>`); quote = []; } };
  const flushTable = () => {
    if (table && table.length >= 2) {
      const rows = table.map((r) => r.replace(/^\s*\|/, "").replace(/\|\s*$/, "").split("|").map((c) => c.trim()));
      const head = rows[0];
      const body = rows.slice(2); // row 1 is the |---| separator
      out.push(
        `<table><thead><tr>${head.map((c) => `<th>${inline(escapeHtml(c))}</th>`).join("")}</tr></thead>` +
        `<tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${inline(escapeHtml(c))}</td>`).join("")}</tr>`).join("")}</tbody></table>`,
      );
    }
    table = null;
  };
  const flushAll = () => { flushPara(); flushList(); flushQuote(); flushTable(); };

  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");

    if (code) {
      if (/^```/.test(line)) { out.push(`<pre><code>${escapeHtml(code.body.join("\n"))}</code></pre>`); code = null; }
      else code.body.push(raw);
      continue;
    }

    if (!line.trim()) { flushAll(); continue; }

    const fence = /^```(\w*)/.exec(line);
    if (fence) { flushAll(); code = { lang: fence[1] ?? "", body: [] }; continue; }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) { flushAll(); const n = heading[1].length; out.push(`<h${n}>${inline(escapeHtml(heading[2]))}</h${n}>`); continue; }

    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { flushAll(); out.push("<hr>"); continue; }

    const ulItem = /^\s*[-*]\s+(.*)$/.exec(line);
    const olItem = /^\s*\d+\.\s+(.*)$/.exec(line);
    if (ulItem || olItem) {
      flushPara(); flushQuote(); flushTable();
      const type = ulItem ? "ul" : "ol";
      if (!list || list.type !== type) { flushList(); list = { type, items: [] }; }
      list.items.push((ulItem ?? olItem)![1]);
      continue;
    }

    if (/^\s*>\s?/.test(line)) { flushPara(); flushList(); flushTable(); quote.push(line.replace(/^\s*>\s?/, "")); continue; }

    if (line.includes("|") && /^\s*\|/.test(line)) {
      flushPara(); flushList(); flushQuote();
      if (!table) table = [];
      table.push(line);
      continue;
    }

    flushList(); flushQuote(); flushTable();
    para.push(line.trim());
  }
  if (code) out.push(`<pre><code>${escapeHtml(code.body.join("\n"))}</code></pre>`);
  flushAll();
  return out.join("\n");
}
