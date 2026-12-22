#!/bin/zsh
set -eu
host=${REWE_SSH_HOST:?Set REWE_SSH_HOST to your SSH destination}
uid_remote=$(ssh -o ExitOnForwardFailure=yes "$host" id -u)
[[ "$uid_remote" == <-> ]] || exit 1
tmp=$(mktemp -d /tmp/pe-masa.XXXXXX)
port=$((31000 + RANDOM % 16000))
close_view() {
  ssh -S "$tmp/ssh" -O exit "$host" >/dev/null 2>&1 || true
  rmdir "$tmp" 2>/dev/null || true
}
trap close_view EXIT
echo 'Opening your private REWE browser over SSH…'
ssh -o ExitOnForwardFailure=yes -o ServerAliveInterval=20 "$host" 'systemctl --user start pe-rewe-view.socket'
ssh -S "$tmp/ssh" -M -N -f -o ExitOnForwardFailure=yes -o ServerAliveInterval=20 \
  -L "127.0.0.1:$port:/run/user/$uid_remote/pe-rewe/view" "$host"
echo "Local viewer only · 127.0.0.1::$port"
echo 'Sign in at www.rewe.de and select your market. Close the viewer when you finish.'
'/Applications/VNC Viewer.app/Contents/MacOS/vncviewer' "127.0.0.1::$port"
