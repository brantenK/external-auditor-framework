/**
 * cli-engine.mjs - transport between the CLI and the Python audit engine.
 *
 * It decides nothing about audits. It builds the environment that points the
 * engine at a data root, runs one subcommand, and maps a typed refusal to the
 * shared exit codes:
 *
 *   0 ok   1 usage   2 validation   3 revision   4 locked   5 not found
 *   6 refused by role   7 engine failure
 *
 * Node 22, zero npm dependencies.
 */

import { spawnSync } from "node:child_process";
import { join } from "node:path";

import { engineInput } from "./command.mjs";
import { ENGINE_ENTRY, INSTALL_DIR } from "./cli-workspace.mjs";

export const EXIT = {
  ok: 0,
  usage: 1,
  validation: 2,
  revision: 3,
  locked: 4,
  notfound: 5,
  role: 6,
  engine: 7,
};

const CODE_TO_EXIT = {
  validation: EXIT.validation,
  revision: EXIT.revision,
  locked: EXIT.locked,
  notfound: EXIT.notfound,
  role: EXIT.role,
  sealed: EXIT.validation,
};

let cachedPython = null;

function defaultProbeExecutable(candidate) {
  try {
    const res = spawnSync(candidate, ["-c", "import sys; print(sys.version_info[0])"], {
      encoding: "utf8",
      timeout: 8000,
      windowsHide: true,
    });
    return !res.error && res.status === 0;
  } catch {
    return false;
  }
}

/**
 * Resolve Python executable in priority order:
 *   EAF_TEST_PYTHON -> EAF_PYTHON -> python3 -> python
 * Accepts optional overrides for testing.
 */
export function resolvePython({ env = process.env, probeFn = defaultProbeExecutable, useCache = true } = {}) {
  if (env.EAF_TEST_PYTHON && String(env.EAF_TEST_PYTHON).trim()) {
    return String(env.EAF_TEST_PYTHON).trim();
  }
  if (env.EAF_PYTHON && String(env.EAF_PYTHON).trim()) {
    return String(env.EAF_PYTHON).trim();
  }
  if (useCache && cachedPython) return cachedPython;
  for (const candidate of ["python3", "python"]) {
    if (probeFn(candidate)) {
      if (useCache) cachedPython = candidate;
      return candidate;
    }
  }
  return process.platform === "win32" ? "python" : "python3";
}

export function resetPythonCache() {
  cachedPython = null;
}

export const PYTHON = resolvePython();

/** Environment that pins the engine to this data root. */
export function engineEnv(root, extra = {}) {
  return {
    ...process.env,
    PYTHONDONTWRITEBYTECODE: "1",
    PYTHONIOENCODING: "utf-8",
    EAF_ROOT: root,
    EAF_DATA: root,
    EAF_APP_DIR: join(root, "_app"),
    EAF_SYNC_DIR: join(root, "_sync"),
    EAF_LIVE_FILE: join(root, "_engine", "live.ndjson"),
    ...extra,
  };
}

/**
 * Run one engine subcommand synchronously.
 * @param {string} root data root
 * @param {string[]} argv subcommand and its flags
 * @param {{input?: object|string, timeoutMs?: number, cwd?: string, env?: object, python?: string}} [options]
 */
export function runEngine(root, argv, options = {}) {
  const pythonExe = options.python || resolvePython();
  const args = ["-B", ENGINE_ENTRY, "--root", root, "--error-format", "json", ...argv];
  const source = options.input === undefined ? null
    : engineInput(root, typeof options.input === "string" ? options.input : JSON.stringify(options.input));
  let result;
  try {
    result = spawnSync(pythonExe, args, {
      stdio: [source ? source.fd : "ignore", "pipe", "pipe"],
      cwd: options.cwd || INSTALL_DIR,
      encoding: "utf8",
      timeout: options.timeoutMs ?? 240_000,
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true,
      env: engineEnv(root, options.env || {}),
    });
  } finally {
    source?.close();
  }

  const stdout = result.stdout || "";
  const stderr = result.stderr || "";
  const status = typeof result.status === "number" ? result.status : -1;
  const missing = Boolean(result.error && result.error.code === "ENOENT");

  let data = null;
  if (stdout.trim()) {
    try {
      data = JSON.parse(stdout);
    } catch {
      const start = stdout.trim().lastIndexOf("\n{");
      if (start >= 0) {
        try {
          data = JSON.parse(stdout.trim().slice(start + 1));
        } catch {
          data = null;
        }
      }
    }
  }

  let code = "";
  let message = stderr.trim();
  const trimmedErr = stderr.trim();
  if (trimmedErr.startsWith("{") || trimmedErr.includes("\n{")) {
    const line = trimmedErr.split(/\r?\n/).reverse().find((l) => l.trim().startsWith("{"));
    if (line) {
      try {
        const payload = JSON.parse(line);
        if (payload && payload.ok === false) {
          code = String(payload.code || "");
          message = String(payload.message || "");
        }
      } catch {
        // not a typed refusal
      }
    }
  }
  if (!message && missing) message = `Python could not be started (${pythonExe}).`;
  if (!message && status !== 0) message = `The engine exited with ${status}.`;

  return {
    ok: status === 0 && !missing,
    status,
    exit: status === 0 ? EXIT.ok : CODE_TO_EXIT[code] ?? EXIT.validation,
    data,
    stdout,
    stderr,
    code: code || (status === 0 ? "" : "validation"),
    message,
    missing,
  };
}

/**
 * A refusal the CLI raises itself: wrong flags, unknown engagement, a stale
 * revision read before calling the engine, a dry run that found nothing.
 */
export class CliError extends Error {
  constructor(exit, message, code = "") {
    super(message);
    this.exit = exit;
    this.code = code;
  }
}

/** Python availability and the openpyxl version, for doctor and health. */
export function probePython(timeoutMs = 30_000, pythonExe = resolvePython()) {
  const probe = spawnSync(
    pythonExe,
    ["-c", "import sys;print(sys.version.split()[0]);import openpyxl;print(openpyxl.__version__)"],
    {
      encoding: "utf8",
      timeout: timeoutMs,
      windowsHide: true,
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
    },
  );
  if (probe.error || probe.status !== 0) {
    return {
      ok: false,
      python: pythonExe,
      version: null,
      openpyxl: null,
      message: (probe.stderr || probe.error?.message || "python not found").trim(),
    };
  }
  const [version, openpyxl] = (probe.stdout || "").trim().split(/\r?\n/);
  return { ok: true, python: pythonExe, version: version || null, openpyxl: openpyxl || null, message: "" };
}
