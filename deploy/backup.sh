#!/bin/bash
# Run via identity.sh. Private recovery key stays on the receiving computer.
set -euo pipefail
umask 077
cd "${BASE:-$HOME/services/pe-masa}"
mkdir -p backups/daily
tmp=$(mktemp -d backups/.snapshot.XXXXXXXX)
trap 'rm -rf -- "$tmp"' EXIT
[[ $(stat -c %u state) == 18942 && ! -L state/home.sqlite ]]
# The reader can see only the live database directory and one private output directory.
mkdir "$tmp/store"
chown 18942:18942 "$tmp/store"
bwrap --die-with-parent --unshare-net --unshare-pid --ro-bind /usr /usr \
    --symlink usr/lib /lib --symlink usr/lib /lib64 --dev /dev --proc /proc \
    --bind "$PWD/state" /data --bind "$PWD/$tmp/store" /out \
    -- setpriv --reuid=18942 --regid=18942 --clear-groups --no-new-privs \
    sqlite3 -readonly /data/home.sqlite '.timeout 10000' '.backup /out/home.sqlite'
mv "$tmp/store/home.sqlite" "$tmp/home.sqlite"
[[ $(sqlite3 "file:$tmp/home.sqlite?immutable=1" 'PRAGMA integrity_check') == ok ]]
cp config/household.json "$tmp/"
files=(home.sqlite household.json)
if [[ -f config/openai.env ]]; then cp config/openai.env "$tmp/";files+=(openai.env);fi
tar -C "$tmp" -cf - "${files[@]}" | openssl cms -encrypt -binary -aes-256-gcm -outform DER -out "$tmp/backup.cms" backup.crt
name=$(date -u +%Y%m%dT%H%M%SZ).cms
mv "$tmp/backup.cms" "backups/daily/$name"
find backups/daily -type f -name '????????T??????Z.cms' -mtime +30 -delete
echo "Verified and encrypted $name"
