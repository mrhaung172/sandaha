#!/usr/bin/env bash
# Invoked in a staged release, or from current/ for a rollback.
set -euo pipefail
root=/opt/sandaha
test -L "$root/current" || { echo 'Initialize current first. See deploy/README.md.' >&2; exit 1; }
old=$(readlink -f "$root/current")
new=$(pwd -P)
case "${1,,}" in
    frontend) cp -alT "$old/app" "$new/app" ;;
    backend) cp -alT "$old/web" "$new/web" ;;
    all) ;;
    rollback) test -L "$root/previous"; new=$(readlink -f "$root/previous") ;;
    *) exit 2 ;;
esac
test -f "$new/web/index.html"
test "$new" != "$old"
restart=false
unit=/etc/systemd/system/sandaha.service
upgrade_unit=false
if [[ ${1,,} != frontend ]] && ! cmp -s "$new/app/sandaha-server" "$old/app/sandaha-server"; then
    if [[ ! -x "$new/app/sandaha-server" || ! -s "$new/app/sandaha-server" ]]; then
        echo 'The selected release has no executable Rust backend.' >&2
        exit 1
    fi
    test "$(uname -m)" = x86_64
    restart=true
    busy=$(runuser -u postgres -- psql -XAt -d sandaha_game -c "SELECT count(*) FROM t_room_state WHERE status IN ('PLAYING','SETTLING')")
    if [[ $busy != 0 ]]; then echo "Active games: $busy. Try again after settlement." >&2; exit 1; fi
    install -d -m 700 "$root/backups"
    backup="$root/backups/$(date +%Y%m%d-%H%M%S).dump"
    (umask 077; runuser -u postgres -- pg_dump -Fc sandaha_game > "$backup")
    pg_restore -l "$backup" >/dev/null
    if [[ ! -f "$old/app/sandaha-server" ]]; then
        test -s "$new/sandaha.service"
        cp -p "$unit" "$backup.service"
        upgrade_unit=true
    fi
fi

switch_link() {
    ln -s "$1" "$root/$2.next"
    mv -Tf "$root/$2.next" "$root/$2"
}

check_release() {
    if $upgrade_unit; then
        install -m 644 "$new/sandaha.service" "$unit" || return 1
        systemctl daemon-reload || return 1
    fi
    if $restart; then
        local start
        start=$(stat -c %s "$root/logs/server.log") || return 1
        systemctl restart sandaha || return 1
        for i in {1..45}; do
            if tail -c "+$((start + 1))" "$root/logs/server.log" | grep -Fq '[recovery] ready'; then break; fi
            sleep 1
        done
        tail -c "+$((start + 1))" "$root/logs/server.log" | grep -Fq '[recovery] ready' || return 1
    fi
    systemctl is-active --quiet sandaha &&
        curl -fsS --max-time 5 http://127.0.0.1:8088/ | cmp - "$new/web/index.html" &&
        curl -fsS --max-time 5 http://127.0.0.1:8088/api/v1/gate/status | grep -q '"ok":true'
}

switch_link "$new" current
if ! check_release; then
    echo 'Release check failed. Restoring previous application.' >&2
    switch_link "$old" current
    if $upgrade_unit; then
        cp -p "$backup.service" "$unit"
        systemctl daemon-reload
    fi
    if $restart; then systemctl restart sandaha; fi
    exit 1
fi
switch_link "$old" previous
echo "Active: $new, previous: $old, backend restart: $restart"
