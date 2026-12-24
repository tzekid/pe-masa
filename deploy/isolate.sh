#!/bin/bash
# Run inside identity.sh. The only writable persistent mount holds SQLite.
set -eu
base=${BASE:-"$HOME/services/pe-masa"}
[[ $(id -u) == 0 && $(stat -c %u "$base/state") == 18942 ]]
shop=()
if [[ -n ${SHOP_DIR:-} ]]; then
    [[ -S "$SHOP_DIR/requests" ]]
    shop=(--ro-bind "$SHOP_DIR" /shop --setenv SHOP_SOCKET /shop/requests)
fi
exec bwrap --die-with-parent --new-session --unshare-pid --unshare-ipc --unshare-uts \
    --ro-bind /usr /usr --symlink usr/lib /lib --symlink usr/lib /lib64 --symlink usr/bin /bin \
    --ro-bind /etc/ca-certificates /etc/ca-certificates --ro-bind /etc/ssl /etc/ssl --ro-bind /etc/hosts /etc/hosts --ro-bind /etc/nsswitch.conf /etc/nsswitch.conf \
    --ro-bind "$(readlink -f /etc/resolv.conf)" /etc/resolv.conf --chmod 0755 /etc \
    --dev /dev --proc /proc --tmpfs /tmp --chmod 1777 /tmp \
    --ro-bind "$base/current" /app --ro-bind "$base/config" /config --bind "$base/state" /data \
    --chdir /app --clearenv --setenv PATH /usr/bin --setenv LANG C.UTF-8 --setenv HOME /tmp \
    --setenv HOME_DATA /data --setenv HOME_CONFIG /config --setenv PORT "${PORT:-18942}" "${shop[@]}" \
    -- setpriv --reuid=18942 --regid=18942 --clear-groups --no-new-privs \
    --bounding-set=-all --inh-caps=-all --ambient-caps=-all /app/pe-masa "$@"
