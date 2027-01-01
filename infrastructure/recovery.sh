#!/usr/bin/env bash
# Disposable local drill only. Requires PostgreSQL binaries, uv, curl and Python cryptography.
set -euo pipefail
umask 077
root=$(mktemp -d)
export PGDATA="$root/original" PYTHONPATH=services/api-gateway

export DATABASE_URL=postgresql://sentinel@127.0.0.1:55879/postgres
gateway='' worker=''
stop() { if [[ -n "$1" ]]; then kill "$1" 2>/dev/null || true; wait "$1" || true; fi; }
cleanup(){
 stop "$worker"; stop "$gateway"
 if [[ -e "$PGDATA/postmaster.pid" ]]; then pg_ctl -D "$PGDATA" -w stop; fi

 rm -rf -- "$root"
}
trap cleanup EXIT
start_db(){ pg_ctl -D "$PGDATA" -o "-p 55879 -k '' -h 127.0.0.1" -l "$root/database.log" -w start; }
start_api(){
 .venv/bin/python -m uvicorn gateway.main:app --app-dir "$1" --port 58079 >"$root/api.log" 2>&1 &
 gateway=$!
 for n in {1..50}; do
   kill -0 "$gateway"
   if curl -fs http://127.0.0.1:58079/ready; then echo; return; fi
   sleep .2
 done
 cat "$root/api.log";return 1
}
counts(){
 .venv/bin/python - <<'PY'
from gateway.db import connect
from psycopg import sql
with connect() as db:
 for table in db.execute("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY 1").fetchall():
    name=table["tablename"]
    print(name,db.execute(sql.SQL("SELECT count(*) AS n FROM {}").format(sql.Identifier(name))).fetchone()["n"])
PY
}
initdb -D "$PGDATA" -U sentinel -A trust >/dev/null
start_db
.venv/bin/python -m gateway.db
.venv/bin/python - <<'PY'
from gateway.db import connect
with connect() as db:
 db.execute("INSERT INTO organizations(name) SELECT 'Fixture '||i FROM generate_series(1,3) i")
PY
start_api services/api-gateway
for n in 1 2; do
 .venv/bin/python -m gateway.ingest >"$root/worker.log" 2>&1 &
 worker=$!
 sleep 3; kill -0 "$worker"; echo "worker $n alive"
 stop "$worker"; worker=''
done
counts >"$root/before"
pg_ctl -D "$PGDATA" -w stop
test "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:58079/ready)" = 503
curl -fs http://127.0.0.1:58079/health
stop "$gateway"; gateway=''
.venv/bin/python -c 'from cryptography.fernet import Fernet;print(Fernet.generate_key().decode())' >"$root/key"
archive(){
 .venv/bin/python -c 'import sys
from cryptography.fernet import Fernet
cipher=Fernet(open(sys.argv[1],"rb").read().strip())
sys.stdout.buffer.write(getattr(cipher,sys.argv[2])(sys.stdin.buffer.read()))' "$root/key" "$1"
}
tar -C "$PGDATA" -czf - . | archive encrypt >"$root/cold.enc"
export PGDATA="$root/restored"
mkdir "$PGDATA"
begin=$(date +%s%3N)
archive decrypt <"$root/cold.enc" | tar -C "$PGDATA" -xzf -
start_db
counts >"$root/after"
diff -u "$root/before" "$root/after"
echo "Restored and checked $(wc -l <"$root/after") tables in $(($(date +%s%3N)-begin)) ms"
grep -E 'organizations|schema_versions' "$root/after"
git archive "${ROLLBACK_REF:?set ROLLBACK_REF to a compatible revision}" services/api-gateway | tar -C "$root" -xf -
start_api "$root/services/api-gateway"
curl -fs http://127.0.0.1:58079/health
