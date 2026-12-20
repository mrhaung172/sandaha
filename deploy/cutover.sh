#!/usr/bin/env bash
# One-time conversion of the original /opt/sandaha MySQL installation.
# Run inside production/ after provision-postgres.sh production.
set -euo pipefail
umask 077
root=/opt/sandaha
unit=/etc/systemd/system/sandaha.service
release=$root/releases/${1:?staged release id required}
[[ $1 =~ ^[0-9]{8}-[0-9]{6}-[0-9]{3}$ ]]
test -f "$release/web/index.html"
test -s "$release/app/game-server.jar"
test ! -e "$root/current"
test ! -e original
grep -q 'jdbc:mysql://127.0.0.1:3307/sandaha_game' "$unit"
grep -q '^DB_URL=jdbc:postgresql://127.0.0.1:5432/sandaha_game?' postgres.env
set -a
source ./postgres.env
export PGUSER=$DB_USER PGPASSWORD=$DB_PASSWORD PGDATABASE=sandaha_game
source "$root/app.env"
set +a
export MYSQL_PWD=$DB_PASSWORD
mysql_args=(-h127.0.0.1 -P3307 -u "$DB_USER")
busy=$(mysql "${mysql_args[@]}" -NB sandaha_game -e "SELECT count(*) FROM t_room_state WHERE status IN ('PLAYING','SETTLING')")
if [[ $busy != 0 ]]; then echo "Active games: $busy. Aborting." >&2; exit 1; fi
mkdir original
cp -p "$unit" "$root/app.env" original/
cp postgres.env app.env
grep -E '^(AUTH_SECRET|GATE_PASSWORD)=' original/app.env >> app.env
test "$(grep -cE '^(AUTH_SECRET|GATE_PASSWORD)=.+' app.env)" = 2

restore_mysql() {
    echo 'Cutover failed. Restoring the original application.' >&2
    systemctl stop sandaha
    for item in app web; do
        if [[ -d original/$item ]]; then
            if [[ -L $root/$item ]]; then unlink "$root/$item"; fi
            mv "original/$item" "$root/$item"
        fi
    done
    if [[ -L $root/current ]]; then unlink "$root/current"; fi
    cp -p original/app.env "$root/app.env"
    cp -p original/sandaha.service "$unit"
    systemctl daemon-reload
    systemctl start sandaha
}

trap restore_mysql EXIT
systemctl stop sandaha
mysqldump "${mysql_args[@]}" --single-transaction --skip-lock-tables --quick --hex-blob \
    --set-gtid-purged=OFF --no-tablespaces --default-character-set=utf8mb4 sandaha_game | gzip > original/sandaha_game.sql.gz
gzip -t original/sandaha_game.sql.gz
python3 ../migrate-mysql.py
install -m 600 app.env "$root/app.env"
install -m 644 ../sandaha.service "$unit"
ln -s "$release" "$root/current"
for item in app web; do
    mv "$root/$item" "original/$item"
    ln -s "current/$item" "$root/$item"
done
systemctl daemon-reload
start=$(stat -c %s "$root/logs/server.log")
errors=$(stat -c %s "$root/logs/server.err.log")
systemctl start sandaha
for i in {1..30}; do
    if tail -c "+$((start + 1))" "$root/logs/server.log" | grep -Fq '[recovery] ready'; then break; fi
    sleep 1
done
tail -c "+$((start + 1))" "$root/logs/server.log" | grep -F '[recovery] ready'
sleep 1
test "$(stat -c %s "$root/logs/server.err.log")" = "$errors"
curl -fsS --max-time 5 http://127.0.0.1:8088/ | cmp - "$release/web/index.html"
curl -fsS --max-time 5 http://127.0.0.1:8088/api/v1/gate/status | grep -q '"ok":true'
systemctl is-active --quiet sandaha
trap - EXIT
echo 'PostgreSQL active. Original MySQL database left untouched for verification.'
