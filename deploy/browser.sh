#!/bin/sh
set -eu
umask 077
export DISPLAY=:113 XAUTHORITY="$XDG_RUNTIME_DIR/pe-rewe/Xauthority"
mkdir -p "$HOME/.local/share/pe-rewe"
touch "$XAUTHORITY"
xauth add "$DISPLAY" . "$(mcookie)"
Xvfb "$DISPLAY" -auth "$XAUTHORITY" -nolisten tcp -screen 0 1360x850x24 >/dev/null 2>&1 &
display_pid=$!
trap 'kill "$display_pid" 2>/dev/null || true' EXIT
for n in $(seq 1 50); do
  if xdpyinfo >/dev/null 2>&1; then break; fi
  sleep 0.1
done
xdpyinfo >/dev/null
openbox --sm-disable >/dev/null 2>&1 &
exec /usr/bin/chromium --user-data-dir="$HOME/.local/share/pe-rewe" \
 --no-first-run --no-default-browser-check --disable-sync --disable-background-networking \
 --disable-extensions --disable-notifications --start-maximized --lang=de-DE \
 https://www.rewe.de/shop/
