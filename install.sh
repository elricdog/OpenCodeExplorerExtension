#!/usr/bin/env bash
# OpenCode Explorer — one-command installer (macOS / Linux).
# Run:  curl -fsSL https://raw.githubusercontent.com/elricdog/OpenCodeExplorerExtension/main/install.sh | bash
set -euo pipefail
REPO="https://github.com/elricdog/OpenCodeExplorerExtension.git"
TARGET="${OPENCODE_EXPLORER_DIR:-$HOME/.local/share/OpenCodeExplorer}"

step() { printf '  %s\n' "$1"; }
ok() { printf '  %s\n' "$1"; }
warn() { printf '  %s\n' "$1"; }

if [ ! -d "$TARGET/.git" ]; then
  step "Downloading OpenCode Explorer to $TARGET ..."
  if command -v git >/dev/null 2>&1; then
    git clone --depth 1 "$REPO" "$TARGET" >/dev/null
  else
    warn "git not found; install git and re-run."
    exit 1
  fi
else
  step "Updating existing install ..."
  git -C "$TARGET" pull >/dev/null
fi

if command -v npm >/dev/null 2>&1; then
  step "Installing dependencies (npm) ..."
  (cd "$TARGET" && npm install --omit=dev --no-audit --no-fund >/dev/null)
else
  warn "npm not found: the GUI works, but the server may need Node.js >= 20."
fi

CFG="${OPENCODE_CONFIG_DIR:-$HOME/.config/opencode}"
mkdir -p "$CFG"
FILE="$CFG/opencode.jsonc"
[ -f "$FILE" ] || FILE="$CFG/opencode.json"
PKG="$TARGET"
if grep -qF "$PKG" "$FILE" 2>/dev/null; then
  ok "Already registered in $FILE"
else
  ENTRY="{ \"package\": \"$PKG\", \"options\": {} }"
  if grep -q '"plugins"[[:space:]]*:[[:space:]]*\[' "$FILE" 2>/dev/null; then
    sed -i.bak "s|\"plugins\"[[:space:]]*:[[:space:]]*\[|\"plugins\": [ $ENTRY,|" "$FILE"
  elif [ ! -s "$FILE" ] || [ "$(tr -d '[:space:]' < "$FILE")" = "{}" ]; then
    printf '{ "plugins": [ %s ] }\n' "$ENTRY" > "$FILE"
  else
    sed -i.bak "s|{|{ \"plugins\": [ $ENTRY ],|" "$FILE"
  fi
  rm -f "$FILE.bak"
  ok "Registered in $FILE"
fi

printf '\n'
ok "OpenCode Explorer installed. Restart the app (or reload plugins) and press Ctrl+Shift+E."