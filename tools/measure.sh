#!/bin/bash
# Linux only. One disposable database per run, on the checkout's filesystem.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
test -x ./pe-masa
mkdir -p build
cc -std=c23 -D_GNU_SOURCE -O2 tools/measure.c -lcurl -o build/measure
port=19747
secret=$(printf local-synthetic | sha256sum | cut -d' ' -f1)
child=
trial=$(mktemp -d "$PWD/build/measure.XXXXXXXX")
cleanup(){
    if [[ -n "$child" ]]; then
        kill "$child" 2>/dev/null || true
        wait "$child" || true
    fi
    find "$trial" -depth -delete
}
trap cleanup EXIT
for label in c1 c2 c3 c4 c5; do
    dir=$trial/$label
    mkdir "$dir"
    cp deploy/household.example.json "$dir/household.json"
    sqlite3 "$dir/home.sqlite" < src/schema.sql
    sqlite3 "$dir/home.sqlite" "insert into members(actor) values(0),(1);
 insert into sessions values('$secret',0,unixepoch()*1000+1209600000);
 update household set data=json_set(data,'$.meals',json('{\"2030-01-02/2\":{\"agreed\":{\"id\":\"pork\",\"time\":\"19:00\",\"by\":1,\"at\":\"08:00\",\"cook\":1},\"apart\":false,\"chat\":[]}}'));
 WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<12) INSERT INTO updates SELECT -i,0,'tasks',json_object('target','tasks','kind','task','title','Test household','detail','Test task','when',unixepoch()*1000,'read',json('false'),'rev',-i),0 from n;
 INSERT INTO settings VALUES('initial-requests','1');"
    PORT=$port HOME_DATA=$dir BASKET_CLI='' ./pe-masa >"$dir/service.log" 2>&1 &
    child=$!
    for i in {1..80}; do
        kill -0 "$child"
        if curl --noproxy '*' -sf -H 'Host: home.example.org' http://127.0.0.1:$port/ >/dev/null; then break; fi
        sleep .06
    done
    kill -0 "$child"
    build/measure "$child" "$port" "$label"
    awk -v t="$label" '/^(Pss:|Rss:|Private_Dirty:)/{print t,$1,$2}' "/proc/$child/smaps_rollup"
    kill -TERM "$child"
    wait "$child"
    child=
done
