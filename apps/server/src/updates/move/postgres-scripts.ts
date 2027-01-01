export const ROLE = 'labstead_copy';
export const MARK = '.labstead-copy';
export const PASSWORD = 'LABSTEAD_COPY_PASSWORD';

const common = `set -eu
as() {
  if [ "$(id -u)" != 0 ]; then "$@"
  elif command -v gosu >/dev/null 2>&1; then gosu postgres "$@"
  elif command -v su-exec >/dev/null 2>&1; then su-exec postgres "$@"
  else setpriv --reuid postgres --regid postgres --init-groups "$@"; fi
}
from() { eval "value=\\\${$1:-}; file=\\\${$1_FILE:-}"; if [ -n "$value" ]; then printf %s "$value"; elif [ -n "$file" ]; then cat "$file"; fi; }
user="$(from POSTGRES_USER)"; user="\${user:-postgres}"
`;
export const inBash = (script: string) => `exec bash -c ${shellQuote(`set -o pipefail\n${common}${script}`)}`;
function shellQuote(text: string) {
  return `'${text.replaceAll("'", `'\\''`)}'`;
}

const ask = `export PGPASSWORD="$(from POSTGRES_PASSWORD)"
ask() { as psql -X -v ON_ERROR_STOP=1 -At -U "$user" "$@"; }
`;

export const look = inBash(`${ask}
[ -n "\${PGDATA:-}" ] || { echo 'no PGDATA' >&2; exit 3; }
ask -d postgres <<'SQL'
select json_build_object(
  'version', current_setting('server_version_num')::int,
  'folder', current_setting('data_directory'),
  'hba', current_setting('hba_file'),
  'super', (select rolsuper from pg_roles where rolname = current_user),
  'tablespaces', (select count(*) from pg_tablespace where spcname !~ '^pg_'),
  'slots', (select count(*) from pg_replication_slots),
  'prepared', (select count(*) from pg_prepared_xacts),
  'standby', pg_is_in_recovery(),
  'preload', current_setting('shared_preload_libraries'),
  'encoding', (select pg_encoding_to_char(encoding) from pg_database where datname = 'template1'),
  'collate', (select datcollate from pg_database where datname = 'template1'),
  'ctype', (select datctype from pg_database where datname = 'template1'),
  'locale', (select to_json(d) from pg_database d where datname = 'template1'),
  'databases', (select json_agg(json_build_object('name', datname, 'size', pg_database_size(oid)) order by datname) from pg_database where datallowconn and datname <> 'template0')
);
SQL
ask -d postgres -c "select datname from pg_database where datallowconn and datname <> 'template0' order by 1" | while IFS= read -r database; do
  ask -d "$database" -v name="$database" <<'SQL'
select json_build_object('database', :'name', 'extensions', coalesce(json_agg(json_build_object('name', extname, 'version', extversion)), '[]'), 'subscriptions', (select count(*) from pg_subscription where subdbid = (select oid from pg_database where datname = current_database()))) from pg_extension;
SQL
done
printf 'owner %s\\n' "$(stat -c %u "$PGDATA")"
mount="$PGDATA"
while ! awk -v at="$mount" '$5 == at { found = 1 } END { exit !found }' /proc/self/mountinfo; do
  [ "$mount" = / ] && break
  mount="$(dirname "$mount")"
done
printf 'mount %s\\n' "$mount"
printf 'free %s\\n' "$(df -Pk "$PGDATA" | awk 'NR == 2 { print $4 }')"
`);

export const shutDoor = inBash(`${ask}
hba="$(ask -d postgres -c 'show hba_file')"
[ -e "$hba.labstead" ] || as cp -p "$hba" "$hba.labstead"
ask -d postgres -q -v password="$${PASSWORD}" <<'SQL'
drop role if exists ${ROLE};
set password_encryption = 'scram-sha-256';
create role ${ROLE} superuser login password :'password';
SQL
printf '%s\\n' "local all \\"$user\\" trust" 'local all all reject' 'host all ${ROLE} all scram-sha-256' 'host all all all reject' > /tmp/labstead-hba
as sh -c 'cat > "$1"' sh "$hba" < /tmp/labstead-hba
ask -d postgres -c 'select pg_reload_conf()' >/dev/null
for round in $(seq 1 50); do
  left="$(ask -d postgres -c "select count(pg_terminate_backend(pid)) from pg_stat_activity where pid <> pg_backend_pid() and backend_type = 'client backend'")"
  [ "$left" = 0 ] && exit 0
  sleep 0.2
done
echo 'connections stay open' >&2
exit 4
`);

const putBack = `hba="$(ask -d postgres -c 'show hba_file')"
ask -d postgres -q -c 'drop role if exists ${ROLE}' 2>/dev/null || true
if [ -e "$hba.labstead" ]; then
  as sh -c 'cat "$1" > "$2" && rm "$1"' sh "$hba.labstead" "$hba"
fi
`;
export const openDoor = inBash(`${ask}${putBack}ask -d postgres -c 'select pg_reload_conf()' >/dev/null`);
export const leaveClosed = inBash(`${ask}${putBack}`);
export const startedAt = inBash(
  `${ask}ask -d postgres -c 'select extract(epoch from pg_postmaster_start_time())::bigint'`,
);
export const readRules = inBash(
  `${ask}hba="$(ask -d postgres -c 'show hba_file')"; if [ -e "$hba.labstead" ]; then cat "$hba.labstead"; else cat "$hba"; fi`,
);
export const whoRuns = inBash(
  `${ask}ask -d postgres -c "select current_setting('server_version_num') || ' ' || current_setting('data_directory')"`,
);

export const toolbox = inBash(`printf 'version %s\\n' "$(postgres --version | sed -E 's/^[^0-9]*([0-9]+).*/\\1/')"
share="$(pg_config --sharedir)"; library="$(pg_config --pkglibdir)"
for file in "$share"/extension/*.control; do name="\${file##*/}"; printf 'extension %s\\n' "\${name%.control}"; done
for file in "$library"/*.so; do name="\${file##*/}"; printf 'library %s\\n' "\${name%.so}"; done
printf 'owner %s\\n' "$(if [ "$(id -u)" = 0 ]; then id -u postgres; else id -u; fi)"
locale -a 2>/dev/null | sed 's/^/locale /' || true
`);

const near = `run=/tmp/labstead-run
fresh() { as psql -X -h "$run" -U "$user" "$@"; }
export PGPASSWORD="\${${PASSWORD}:-}"
old() { command="$1"; shift; as "$command" -h "$OLD_HOST" -p "\${PGPORT:-5432}" -U ${ROLE} "$@"; }
`;
export const freeFolder = inBash(`number=1; folder="$FOLDER"
while [ -e "$folder" ] && [ ! -e "$folder/${MARK}" ]; do number=$((number + 1)); folder="$FOLDER-$number"; done
printf '%s\n' "$folder"
`);
export const prepareNew = inBash(`${near}
if [ -e "$FOLDER" ] && [ ! -e "$FOLDER/${MARK}" ]; then echo "$FOLDER exists already" >&2; exit 5; fi
if [ -e "$FOLDER/postmaster.pid" ]; then as pg_ctl -D "$FOLDER" -m immediate -w stop >/dev/null 2>&1 || true; fi
rm -rf "$FOLDER"
mkdir -m 700 "$FOLDER"
[ "$(id -u)" != 0 ] || chown postgres "$FOLDER"
rm -rf "$run"; as mkdir -m 700 "$run"
secret="$(from POSTGRES_PASSWORD)"
printf '%s\\n' "\${secret:-$${PASSWORD}}" > "$run/secret"; chown "$(stat -c %u "$run")" "$run/secret" 2>/dev/null || true
as initdb -D "$FOLDER" -U "$user" --pwfile="$run/secret" $INIT >/dev/null
rm "$run/secret"
as touch "$FOLDER/${MARK}"
as pg_ctl -D "$FOLDER" -w -t 120 -l "$run/log" -o "-c listen_addresses='' -c unix_socket_directories=$run -c port=5432 -c max_wal_size=4GB -c autovacuum=off -c shared_preload_libraries='$PRELOAD'" start >/dev/null || { tail -n 5 "$run/log" >&2; exit 6; }
`);

export const copyRoles = inBash(`${near}
old pg_dumpall --globals-only --no-tablespaces | grep -vE '^(CREATE|ALTER) ROLE ${ROLE}\\b' > "$run/roles"
fresh -q -d postgres -f "$run/roles" 2> "$run/faults" >/dev/null || true
rm "$run/roles"
if grep -E '(ERROR|FATAL)' "$run/faults" | grep -vE 'role ".*" already exists' >&2; then exit 7; fi
`);
export const copyDatabase = inBash(`${near}
from=postgres; clean=
case "$DATABASE" in postgres) from=template1; clean='--clean --if-exists' ;; template1) from=postgres; clean='--clean --if-exists' ;; esac
old pg_dump --create $clean --no-tablespaces -d "$DATABASE" | fresh -q -v ON_ERROR_STOP=1 -d "$from" -f - >/dev/null
`);

const contents = `set extra_float_digits = 3; set timezone = 'UTC'; set datestyle = 'ISO, YMD'; set intervalstyle = 'postgres'; set bytea_output = 'hex'; set search_path = ''; set row_security = off;
select format('select %L, count(*), coalesce(sum((''x'' || substr(md5(labstead_row::text), 1, 16))::bit(64)::bigint::numeric), 0) from only %s labstead_row', 'table ' || c.oid::regclass, c.oid::regclass)
from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where (c.relkind = 'r' or (c.relkind = 'm' and c.relispopulated)) and n.nspname !~ '^(pg_|information_schema$)' and c.relpersistence <> 't' and not exists (select 1 from pg_catalog.pg_depend d where d.objid = c.oid and d.deptype = 'e')
order by c.oid::regclass::text collate "C" \\gexec
select 'sequence ' || quote_ident(schemaname) || '.' || quote_ident(sequencename), last_value from pg_catalog.pg_sequences;
select 'objects ' || c.relkind::text, count(*) from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace where n.nspname !~ '^(pg_|information_schema$)' and not exists (select 1 from pg_catalog.pg_depend d where d.objid = c.oid and d.deptype = 'e') group by c.relkind;
select 'constraints ' || contype::text, count(*) from pg_catalog.pg_constraint where contype <> 'n' and connamespace::regnamespace::text !~ '^(pg_|information_schema$)' group by contype;
select 'functions', count(*) from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace where n.nspname !~ '^(pg_|information_schema$)' and not exists (select 1 from pg_catalog.pg_depend d where d.objid = p.oid and d.deptype = 'e');
select 'triggers', count(*) from pg_catalog.pg_trigger where not tgisinternal;
select 'large objects', count(*) from pg_catalog.pg_largeobject_metadata;`;
const count = (who: string) => `${who} -X -At -v ON_ERROR_STOP=1 -d "$DATABASE" <<'SQL'\n${contents}\nSQL\n`;
export const countOld = inBash(`${near}${count('old psql')}`);
export const countNew = inBash(`${near}${count('fresh')}`);

const settings = `select name || ' ' || setting from pg_settings where source = 'configuration file' and name not in ('data_directory', 'hba_file', 'ident_file', 'listen_addresses', 'port', 'unix_socket_directories', 'dynamic_shared_memory_type', 'log_timezone', 'TimeZone', 'default_text_search_config', 'DateStyle', 'max_wal_size', 'min_wal_size', 'autovacuum', 'shared_preload_libraries') and name !~ '^lc_' order by 1`;
export const copySettings = inBash(`${near}
cat > "$run/rules"
old psql -X -At -d postgres -c "${settings}" > "$run/old"
fresh -At -d postgres -c "${settings}" > "$run/new"
{ grep -vxFf "$run/new" "$run/old" || true; } | while read -r name value; do
  fresh -q -d postgres -v value="$value" -v name="$name" >/dev/null 2>&1 <<'SQL' || echo "skipped $name"
alter system set :"name" = :'value';
SQL
done
[ -z "$PRELOAD" ] || fresh -q -d postgres -v value="$PRELOAD" <<'SQL'
alter system set shared_preload_libraries = :value;
SQL
as sh -c 'cat > "$1"' sh "$FOLDER/pg_hba.conf" < "$run/rules"
`);
export const finishNew = inBash(`${near}
fresh -q -d postgres -c 'drop role if exists ${ROLE}'
as vacuumdb -h "$run" -U "$user" --all --analyze-only -q
as pg_ctl -D "$FOLDER" -m fast -w -t 300 stop >/dev/null
[ ! -e "$FOLDER/postmaster.pid" ]
sync
`);
export const dropNew = inBash(`${near}
[ -e "$FOLDER/${MARK}" ] || exit 0
as pg_ctl -D "$FOLDER" -m immediate -w stop >/dev/null 2>&1 || true
rm -rf "$FOLDER" "$run"
`);
export const unmark = inBash(`rm -f "$PGDATA/${MARK}"`);
