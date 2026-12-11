#!/usr/bin/env sh
#
# Veronica Code installer.
#
#   ./install.sh              install the CLI globally from this checkout
#   ./install.sh --check      verify the checkout without installing
#
# Works on macOS, Linux and Windows (Git Bash / MSYS / WSL).

set -eu

REPO_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
CHECK_ONLY=0

for arg in "$@"; do
  case "$arg" in
    --check) CHECK_ONLY=1 ;;
    -h|--help)
      printf 'Usage: %s [--check]\n' "$0"
      exit 0
      ;;
    *)
      printf 'Unknown option: %s\n' "$arg" >&2
      exit 1
      ;;
  esac
done

printf '\n  Veronica Code installer\n  ========================\n\n'

if ! command -v node >/dev/null 2>&1; then
  printf '  Node.js 18 or newer is required and was not found on PATH.\n' >&2
  printf '  Install it from https://nodejs.org and run this script again.\n\n' >&2
  exit 1
fi

NODE_MAJOR=$(node -p "process.versions.node.split('.')[0]")
if [ "$NODE_MAJOR" -lt 18 ]; then
  printf '  Node.js 18 or newer is required (found %s).\n\n' "$(node --version)" >&2
  exit 1
fi

printf '  node       %s\n' "$(node --version)"
printf '  npm        %s\n' "$(npm --version)"
printf '  directory  %s\n\n' "$REPO_DIR"

if [ "$CHECK_ONLY" -eq 1 ]; then
  printf '  --check requested, nothing was installed.\n\n'
  exit 0
fi

cd "$REPO_DIR"

printf '  Installing dependencies…\n'
npm install --no-audit --no-fund

printf '  Building…\n'
npm run build

printf '  Linking the CLI globally…\n'
npm link

printf '\n  Done. Open a new terminal (or reload your shell) and run:\n\n'
printf '      vero --help\n'
printf '      veronica        # the same program, two more names\n\n'
printf '  Uninstall with: npm uninstall -g veronica-code\n\n'
