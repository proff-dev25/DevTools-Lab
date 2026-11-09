import { NextResponse } from "next/server";

/**
 * Server-side health proxy for the DevTools Lab status strip.
 *
 * The hub page fetches `/api/health?XTransformPort=<port>` relative to its own
 * origin. When the page is served through the Caddy gateway (:81) that path is
 * proxied straight to the tool. When the page is served by Next itself (e.g.
 * the platform preview panel on :3000) there was no such route, so the strip
 * never resolved. This handler performs the check server-side so the hub shows
 * Live/Offline correctly on ANY origin.
 *
 * Additive only: no existing route, page, or tool behavior is modified.
 */

export const dynamic = "force-dynamic";

const ALLOWED_PORTS = new Set(["3101", "3102", "3103", "3104", "3105", "3106", "3107", "3108", "3109", "3110", "3111", "3114"]);
const UPSTREAM_TIMEOUT_MS = 2000;

export async function GET(request: Request): Promise<NextResponse> {
  const port = new URL(request.url).searchParams.get("XTransformPort") ?? "";

  if (!ALLOWED_PORTS.has(port)) {
    return NextResponse.json(
      { ok: false, error: `unknown tool port: ${port || "(missing)"}` },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

    const upstream = await fetch(`http://127.0.0.1:${port}/api/health`, {
      signal: controller.signal,
      cache: "no-store",
    });
    clearTimeout(timer);

    const body: unknown = await upstream.json();
    return NextResponse.json(body, {
      status: upstream.ok ? 200 : 502,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "tool unreachable" },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
