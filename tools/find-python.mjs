// Finds a Python the engine can run on, by running each candidate. On Windows a name on PATH is not enough:
// "python3" is often a Microsoft Store shortcut that only prints a message.
import { spawnSync } from "node:child_process";

const ASK = "import sys\nprint(sys.version.split()[0]);print(sys.executable)\ntry:\n import openpyxl;print(openpyxl.__version__)\nexcept Exception: print('')";

function ask([command, ...args]) {
  const res = spawnSync(command, [...args, "-c", ASK], { encoding: "utf8", timeout: 15000, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
  if (res.error || res.status !== 0) return null;
  const [version = "", executable = "", openpyxl = ""] = String(res.stdout).split(/\r?\n/).map((line) => line.trim());
  return /^\d+\.\d+/.test(version) ? { version, executable: executable || command, openpyxl } : null;
}

/** The first Python that is ready, else the first that only lacks openpyxl, else one that is too old. */
export function choosePython({ env = process.env, platform = process.platform, probe = ask } = {}) {
  const named = String(env.EAF_PYTHON || "").trim();
  const candidates = named ? [[named]] : [["python3"], ["python"], ...(platform === "win32" ? [["py", "-3"]] : [])];
  const found = [];
  for (const candidate of candidates) {
    const seen = probe(candidate);
    if (!seen) continue;
    const [major, minor] = seen.version.split(".").map(Number);
    const entry = { ...seen, tooOld: major < 3 || (major === 3 && minor < 11) };
    if (!entry.tooOld && entry.openpyxl) return entry;
    found.push(entry);
  }
  return found.find((entry) => !entry.tooOld) || found[0] || { version: "", executable: "", openpyxl: "", tooOld: false };
}
