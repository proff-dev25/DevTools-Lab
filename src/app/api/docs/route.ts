import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NextResponse } from "next/server";
import { renderMarkdown } from "@/lib/markdown";

/**
 * GET /api/docs — Lab Docs tab (same pattern as each tool’s GET /api/docs).
 * Serves markdown + HTML for `devtools/docs/DOCS.md`.
 */
export const dynamic = "force-dynamic";

const DOCS_MD = join(process.cwd(), "devtools", "docs", "DOCS.md");

export async function GET(): Promise<NextResponse> {
  try {
    const markdown = readFileSync(DOCS_MD, "utf8");
    return NextResponse.json(
      { markdown, html: renderMarkdown(markdown) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error("[api/docs]", err);
    return NextResponse.json(
      { error: "Lab docs missing — expected devtools/docs/DOCS.md" },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }
}
