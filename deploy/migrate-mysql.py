"""把本机三打哈 MySQL 小库一次性导入新建的 PostgreSQL 空库。源库只读。"""
import json
import os
from pathlib import Path
import subprocess

mysql = ["mysql", "-h127.0.0.1", "-P3307", "-u", os.environ["DB_USER"],
         "--default-character-set=utf8mb4", "-BNr", "sandaha_game"]
pg = ["psql", "-XqAt", "-v", "ON_ERROR_STOP=1", "-h127.0.0.1",
      "-U", os.environ["PGUSER"], "-d", os.environ["PGDATABASE"]]


def source(sql):
    return subprocess.check_output(mysql, input=sql, text=True, encoding="utf8",
                                   env=dict(os.environ, MYSQL_PWD=os.environ["DB_PASSWORD"])).splitlines()


schema = Path(__file__).with_name("schema.sql").read_text(encoding="utf8")
tables = source("SELECT table_name, auto_increment FROM information_schema.tables "
                "WHERE table_schema=DATABASE() ORDER BY table_name")
if len(tables) != 14 or any(f"CREATE TABLE IF NOT EXISTS {t.split()[0]} (" not in schema for t in tables):
    raise SystemExit("源库表集合与 schema.sql 不符")
if subprocess.check_output(pg + ["-c", "SELECT 1 FROM pg_tables WHERE schemaname='public' LIMIT 1"]):
    raise SystemExit("目标库非空，停止导入")

# mysql 客户端用十六进制传递原始字节，区分 NULL、空串、换行和二进制。
sql = ["BEGIN;", "SET LOCAL TIME ZONE 'Asia/Shanghai';", schema]
expected = {}
for entry in tables:
    table, next_id = entry.split()
    columns = source("SELECT column_name FROM information_schema.columns "
                     f"WHERE table_schema=DATABASE() AND table_name='{table}' ORDER BY ordinal_position")
    fields = ",".join(f"HEX(CAST(`{c}` AS BINARY))" for c in columns)
    rows = source(f"SELECT {fields} FROM {table}")
    sql.append(f"COPY {table} ({','.join(columns)}) FROM STDIN;")
    for row in rows:
        values = []
        for name, value in zip(columns, row.split("\t"), strict=True):
            if value == "NULL":
                values.append(r"\N")
            elif name in ("payload", "state_blob"):
                values.append(r"\\x" + value)
            else:
                text = bytes.fromhex(value).decode("utf8")
                values.append(text.replace("\\", "\\\\").replace("\r", "\\r")
                              .replace("\n", "\\n").replace("\t", "\\t"))
        sql.append("\t".join(values))
    sql.append(r"\.")
    if next_id != "NULL":
        sql.append(f"ALTER TABLE {table} ALTER COLUMN id RESTART WITH {int(next_id)};")
    expected[table] = len(rows)
    sql.append(f"DO $$ BEGIN IF (SELECT count(*) FROM {table}) <> {len(rows)} THEN "
               f"RAISE EXCEPTION '{table} count mismatch'; END IF; END $$;")

sql.append("COMMIT;")
subprocess.run(pg, input="\n".join(sql) + "\n", text=True, encoding="utf8", check=True)
print(json.dumps(expected, sort_keys=True))
