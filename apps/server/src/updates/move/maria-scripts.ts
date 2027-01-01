const common = `set -eu
from() { for name in "$@"; do eval "value=\\\${$name:-}; file=\\\${\${name}_FILE:-}"; if [ -n "$value" ]; then printf %s "$value"; return; elif [ -n "$file" ]; then cat "$file"; return; fi; done; }
client="$(command -v mariadb || command -v mysql)"
secret="$(from MARIADB_ROOT_PASSWORD MYSQL_ROOT_PASSWORD)"
say() { MYSQL_PWD="$secret" "$client" --no-defaults -N -B -u root "$@"; }
`;
const quoted = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;
const inShell = (script: string) => `exec sh -c ${quoted(common + script)}`;
const own = `('mysql', 'information_schema', 'performance_schema', 'sys')`;

export const look = inShell(`[ -n "$client" ] || { echo 'no client' >&2; exit 3; }
say -e "select 'version', version(); select 'folder', @@datadir; select 'size', coalesce(sum(data_length + index_length), 0) from information_schema.tables; select 'native', count(*) from mysql.user where plugin = 'mysql_native_password' and user not like 'mysql.%' and user not like 'mariadb.%'"
say -e 'show replica status' 2>/dev/null | head -n 1 | sed 's/^.*/replica	1/' || true
printf 'free\\t%s\\n' "$(df -Pk "$(say -e 'select @@datadir')" | awk 'NR == 2 { print $4 }')"
say -e "select 'table', table_schema, table_name from information_schema.tables where table_type = 'BASE TABLE' and table_schema not in ${own} order by 2, 3"
`);
export const settle =
  inShell(`say -e 'set global read_only = 1; set global innodb_max_dirty_pages_pct_lwm = 0; set global innodb_max_dirty_pages_pct = 0'
for round in $(seq 1 120); do
  dirty="$(say -e "select variable_value from performance_schema.global_status where variable_name = 'Innodb_buffer_pool_pages_dirty'" 2>/dev/null || say -e "select variable_value from information_schema.global_status where variable_name = 'INNODB_BUFFER_POOL_PAGES_DIRTY'")"
  [ "\${dirty:-0}" -lt 100 ] && exit 0
  sleep 1
done
`);
export const release = inShell(`say -e 'set global read_only = 0; set global innodb_max_dirty_pages_pct = default'`);
export const check = inShell(`say -e "select 'version', version()"
say -e "select concat('check table ', char(96), table_schema, char(96), '.', char(96), table_name, char(96), ' for upgrade;') from information_schema.tables where table_type = 'BASE TABLE' and table_schema not in ${own}" | say > /tmp/labstead-check
if grep -iE '	(error|warning)	' /tmp/labstead-check >&2; then exit 4; fi
if command -v mariadb-upgrade >/dev/null 2>&1 && MYSQL_PWD="$secret" mariadb-upgrade --no-defaults -u root --check-if-upgrade-is-needed >/dev/null 2>&1; then echo 'the system tables are not upgraded yet' >&2; exit 5; fi
say -e "select 'table', table_schema, table_name from information_schema.tables where table_type = 'BASE TABLE' and table_schema not in ${own} order by 2, 3"
`);
