#!/bin/bash
# Veronica Code - Quick Install Script
# Set VERONICA_CODE_REPO to the GitHub repository slug before piping this script to bash.

set -e

REPO="${VERONICA_CODE_REPO:-}"
BINARY_NAME="vero"
INSTALL_DIR="${HOME}/.local/bin"
ALIASES="veronica veronika"
IS_WINDOWS=0

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

info() { echo -e "${BLUE}[INFO]${NC} $*"; }
success() { echo -e "${GREEN}[SUCCESS]${NC} $*"; }
warn() { echo -e "${YELLOW}[WARN]${NC} $*"; }
error() { echo -e "${RED}[ERROR]${NC} $*"; exit 1; }

if [ -z "$REPO" ]; then
    error "VERONICA_CODE_REPO is required (example: owner/veronica-code)"
fi

# Detect OS and architecture
OS=$(uname -s | tr '[:upper:]' '[:lower:]')
ARCH=$(uname -m)

case "$OS" in
    linux)
        case "$ARCH" in
            x86_64) TARGET="x86_64-unknown-linux-gnu"; ARTIFACT="vero-linux-x86_64" ;;
            aarch64|arm64) TARGET="aarch64-unknown-linux-gnu"; ARTIFACT="vero-linux-aarch64" ;;
            *) error "Unsupported architecture: $ARCH" ;;
        esac
        ;;
    darwin)
        case "$ARCH" in
            x86_64) TARGET="x86_64-apple-darwin"; ARTIFACT="vero-macos-x86_64" ;;
            arm64) TARGET="aarch64-apple-darwin"; ARTIFACT="vero-macos-aarch64" ;;
            *) error "Unsupported architecture: $ARCH" ;;
        esac
        ;;
    mingw*|msys*|cygwin*)
        TARGET="x86_64-pc-windows-msvc"
        ARTIFACT="vero-windows-x86_64.exe"
        IS_WINDOWS=1
        ;;
    *)
        error "Unsupported OS: $OS"
        ;;
esac

info "Detected: $OS/$ARCH -> $TARGET ($ARTIFACT)"

# Get latest release version
info "Fetching latest release..."
LATEST_URL="https://api.github.com/repos/${REPO}/releases/latest"
VERSION=$(curl -fsSL "$LATEST_URL" | grep '"tag_name"' | head -1 | sed 's/.*"tag_name": "\([^"]*\)".*/\1/')

if [ -z "$VERSION" ]; then
    error "Could not fetch latest version. Check repository: $REPO"
fi

info "Latest version: $VERSION"

# Download URL
DOWNLOAD_URL="https://github.com/${REPO}/releases/download/${VERSION}/${ARTIFACT}"

# Create install directory
mkdir -p "$INSTALL_DIR"

# Download
info "Downloading from $DOWNLOAD_URL..."
TEMP_FILE=$(mktemp)
curl -fsSL -o "$TEMP_FILE" "$DOWNLOAD_URL" || error "Download failed"

# Make executable
chmod +x "$TEMP_FILE"

# Install
if [ "$IS_WINDOWS" = "1" ]; then
    INSTALLED_BINARY="$BINARY_NAME.exe"
else
    INSTALLED_BINARY="$BINARY_NAME"
fi

info "Installing to $INSTALL_DIR/$INSTALLED_BINARY..."
mv "$TEMP_FILE" "$INSTALL_DIR/$INSTALLED_BINARY"

# Install the command aliases.
#
# The same binary answers to `vero`, `veronica`, and `veronika`. On Unix the
# aliases are symlinks to the real binary, so an update replaces all three at
# once. On Windows a small .cmd shim runs the binary beside it.
info "Installing aliases: $ALIASES"
for alias in $ALIASES; do
    if [ "$IS_WINDOWS" = "1" ]; then
        cat > "$INSTALL_DIR/$alias.cmd" <<'SHIM'
@echo off
"%~dp0vero.exe" %*
SHIM
    else
        ln -sf "$INSTALL_DIR/$INSTALLED_BINARY" "$INSTALL_DIR/$alias"
    fi
done

# Verify
if "$INSTALL_DIR/$INSTALLED_BINARY" --version >/dev/null 2>&1; then
    success "Veronica Code installed successfully!"
else
    error "Installation verification failed"
fi

# Check PATH
if [[ ":$PATH:" != *":$INSTALL_DIR:"* ]]; then
    warn "$INSTALL_DIR is not in your PATH"
    echo "Add this to your shell config (.bashrc, .zshrc, etc.):"
    echo "  export PATH=\"\$HOME/.local/bin:\$PATH\""
    echo ""
    echo "Then reload: source ~/.bashrc (or ~/.zshrc)"
fi

echo ""
echo "Get started:"
echo "  export VERO_API_KEY=\"your-api-key\""
echo "  cd your-project"
echo "  veronica        # or: veronika, or: vero"
echo ""
echo "Inside the tool: /models lists the provider's models, /use <n> switches."
echo ""
echo "Config: ~/.config/veronica-code/config.toml"
