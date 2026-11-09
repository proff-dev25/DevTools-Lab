import type { FetchImpl } from './types.js';

const TIMEOUT_MS = 10_000;

/** Default HTTP layer: global fetch + hard timeout. Engine itself never depends on this. */
export const defaultFetch: FetchImpl = async (url, init) => {
  const started = performance.now();
  try {
    const res = await fetch(url, {
      method: init?.method ?? 'GET',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { accept: 'application/json' },
    });
    const body = await res.text();
    let json: unknown;
    try {
      json = JSON.parse(body);
    } catch {
      json = undefined;
    }
    return { status: res.status, body, json };
  } catch (err) {
    throw new Error(
      `Cannot reach ${url} — is the target API running? (${(err as Error).message})`,
    );
  } finally {
    void started;
  }
};
