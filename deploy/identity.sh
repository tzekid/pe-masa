#!/bin/bash
# Map only this account and one of its delegated UIDs and GIDs.
set -eu
account=$(id -un)
subid() {
    awk -F: -v user="$account" '$1==user && $3>=18942 {print $2+18941;found=1;exit} END {exit !found}' "$1"
}
uid=$(subid /etc/subuid)
gid=$(subid /etc/subgid)
exec unshare --user --map-root-user --map-users="18942:$uid:1" --map-groups="18942:$gid:1" --keep-caps \
    setpriv --clear-groups --no-new-privs "$@"
