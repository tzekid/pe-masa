#!/bin/bash
# Map only this account and one of its delegated UIDs and GIDs.
set -eu
account=$(id -un)
subid() {
    awk -F: -v user="$account" '$1==user && $3>=18942 {print $2+18941;found=1;exit} END {exit !found}' "$1"
}
uid=$(subid /etc/subuid)
gid=$(subid /etc/subgid)
# Chromium and the optional store CLI must see the real, non-root UID.
# Use explicit ranges so newgidmap permits dropping all inherited groups.
if [[ ${1:-} == --helper ]];then
    shift
    u=$(id -u)
    g=$(id -g)
    [[ $u != 0 && $u != 18942 && $g != 18942 ]]
    exec unshare --user --map-users="$u:$u:1" --map-groups="$g:$g:1" \
        --map-users="18942:$uid:1" --map-groups="18942:$gid:1" --keep-caps \
        setpriv --clear-groups --no-new-privs --bounding-set=-all --inh-caps=-all --ambient-caps=-all "$@"
fi
exec unshare --user --map-root-user --map-users="18942:$uid:1" --map-groups="18942:$gid:1" --keep-caps \
    setpriv --clear-groups --no-new-privs "$@"
