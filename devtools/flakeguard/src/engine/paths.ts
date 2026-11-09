/**
 * PATH RULE — every tool-owned filesystem path anchors to this module's URL
 * via import.meta.url. NEVER process.cwd(): the CLI and the server behave
 * identically no matter where they are invoked from.
 */
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

/** .../flakeguard/ */
export const ROOT_DIR = fileURLToPath(new URL("../..", import.meta.url));
/** .../flakeguard/data — the append-only store (created on demand). */
export const DATA_DIR = resolve(ROOT_DIR, "data");
/** .../flakeguard/fixtures/demo-ci — the bundled deterministic fixture. */
export const FIXTURE_DIR = resolve(ROOT_DIR, "fixtures", "demo-ci");
