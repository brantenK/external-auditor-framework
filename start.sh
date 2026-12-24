#!/usr/bin/env sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
cd "$SCRIPT_DIR"

echo ""
echo "  External Auditor Framework - starting the local app"
echo "  ------------------------------------------------------------"
echo ""

if ! command -v node >/dev/null 2>&1; then
  echo "  Node.js 22 or newer is required, and \"node\" was not found on PATH." >&2
  echo "  Install Node.js LTS from https://nodejs.org/ and run this script again." >&2
  exit 2
fi

NODE_MAJOR=$(node -p "process.versions.node.split('.')[0]")
if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "  Node.js 22 or newer is required. This computer has Node $NODE_MAJOR." >&2
  exit 2
fi

if [ -n "${EAF_PYTHON:-}" ]; then
  PY_BIN="$EAF_PYTHON"
elif command -v python3 >/dev/null 2>&1; then
  PY_BIN="python3"
elif command -v python >/dev/null 2>&1; then
  PY_BIN="python"
else
  echo "  Python 3.11 or newer is required, and neither \"python3\" nor \"python\" was found." >&2
  echo "  Install Python 3.11+ and run: pip install -r requirements.txt" >&2
  exit 3
fi

PY_VER=$("$PY_BIN" -c "import sys; print(sys.version_info[0]*100 + sys.version_info[1])")
if [ "$PY_VER" -lt 311 ]; then
  echo "  Python 3.11 or newer is required. Found version code $PY_VER via $PY_BIN." >&2
  exit 3
fi

if ! "$PY_BIN" -c "import openpyxl" >/dev/null 2>&1; then
  echo "  Missing Python package: openpyxl." >&2
  echo "  Install it with: $PY_BIN -m pip install -r requirements.txt" >&2
  exit 4
fi

for req in "server.mjs" "engine/audit_engine.py" "tools/startup.mjs"; do
  if [ ! -f "$req" ]; then
    echo "  Required file missing: $SCRIPT_DIR/$req" >&2
    exit 2
  fi
done

echo "  Node $NODE_MAJOR, Python ($PY_BIN) ready, openpyxl ready."
echo ""

export EAF_PYTHON="$PY_BIN"
exec node "$SCRIPT_DIR/tools/startup.mjs" --install "$SCRIPT_DIR" "$@"
