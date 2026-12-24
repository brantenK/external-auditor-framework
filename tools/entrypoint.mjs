/**
 * entrypoint.mjs - shared direct-invocation detection for EAF entry points.
 *
 * Compares canonical real paths so a CLI launched through a symlinked path
 * (for example macOS /var/folders -> /private/var/folders) still detects that
 * it is the main module. Any missing argv entry or realpath error returns
 * false rather than crashing at import time.
 *
 * Node 22, zero npm dependencies.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function isInvokedDirectly(moduleUrl, argv = process.argv) {
  if (typeof moduleUrl !== "string" || moduleUrl.length === 0) return false;
  const entry = argv[1];
  if (typeof entry !== "string" || entry.length === 0) return false;
  try {
    const realEntry = fs.realpathSync(path.resolve(entry));
    const realModule = fs.realpathSync(fileURLToPath(moduleUrl));
    return process.platform === "win32"
      ? realEntry.toLowerCase() === realModule.toLowerCase()
      : realEntry === realModule;
  } catch {
    return false;
  }
}
