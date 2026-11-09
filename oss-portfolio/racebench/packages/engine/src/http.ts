import type { FetchImpl } from './types.js';

const TIMEOUT_MS = 15_000;

/** Default HTTP layer: global fetch + hard timeout. The engine itself stays injectable. */
export const defaultFetch: FetchImpl = async (url, init) => {
  let res: Response;
  try {
    res = await fetch(url, {
      method: init?.method ?? 'GET',
      headers: init?.headers,
      body: init?.body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new Error(`Cannot reach ${url} — is the target API running? (${(err as Error).message})`);
  }
  const body = await res.text();
  return { status: res.status, body };
};
