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

# The shell completions are optional: they are only copied when the folder
# the shell reads them from already exists. Nothing is created silently.
install_completions() {
  COMPLETIONS_DIR="$REPO_DIR/completions"
  [ -d "$COMPLETIONS_DIR" ] || return 0

  BASH_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/bash-completion/completions"
  if [ -d "$BASH_DIR" ]; then
    cp "$COMPLETIONS_DIR/vero.bash" "$BASH_DIR/vero" 2>/dev/null || true
    printf '  bash completion  %s\n' "$BASH_DIR/vero"
  fi

  FISH_DIR="$HOME/.config/fish/completions"
  if [ -d "$FISH_DIR" ]; then
    cp "$COMPLETIONS_DIR/vero.fish" "$FISH_DIR/vero.fish" 2>/dev/null || true
    printf '  fish completion  %s\n' "$FISH_DIR/vero.fish"
  fi
}

printf '  Installing the shell completions…\n'
install_completions

printf '\n  Done. Open a new terminal (or reload your shell) and run:\n\n'
printf '      vero --help\n'
printf '      veronica        # the same program, two more names\n\n'
printf '  Uninstall with: npm uninstall -g veronica-code\n\n'
