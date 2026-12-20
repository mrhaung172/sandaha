#!/usr/bin/env bash
# Run once as root in a private directory on the database host.
set -euo pipefail
umask 077
case "${1:-}" in
  production) role=sandaha; db=sandaha_game ;;
  rehearsal) role=sandaha_check; db=sandaha_check ;;
  *) echo 'Usage: provision-postgres.sh production|rehearsal' >&2; exit 2 ;;
esac
test ! -e postgres.env
password=$(openssl rand -hex 32)
runuser -u postgres -- psql -X -v ON_ERROR_STOP=1 -d postgres <<SQL
CREATE ROLE $role LOGIN PASSWORD '$password';
CREATE DATABASE $db OWNER $role ENCODING 'UTF8' TEMPLATE template0;
REVOKE CONNECT ON DATABASE $db FROM PUBLIC;
ALTER DATABASE $db SET timezone TO 'Asia/Shanghai';
SQL
cat > postgres.env <<ENV
DB_USER=$role
DB_PASSWORD=$password
DB_URL=jdbc:postgresql://127.0.0.1:5432/$db?reWriteBatchedInserts=true
ENV
