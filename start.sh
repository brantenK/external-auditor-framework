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

if [ ! -f "tools/startup.mjs" ]; then
  echo "  Some of the app's files are missing from $SCRIPT_DIR. Extract the whole ZIP first, then try again." >&2
  exit 2
fi

# startup.mjs finds Python, checks the rest and explains anything that is missing.
exec node "$SCRIPT_DIR/tools/startup.mjs" --install "$SCRIPT_DIR" "$@"
