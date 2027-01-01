export const walk = String.raw`
AWK='
function up(p) { sub("/[^/]*$", "", p); return p == "" ? "/" : p }
function deep(p,  t) { if (p == "/") return 0; t = p; return gsub(/\//, "/", t) }
function cut(p) { while (deep(p) > most) p = up(p); return p }
function junk(path, name, bytes, size, changed,  type) {
  if (path ~ home || path ~ cache) {
    if (name ~ /lock$/) return
    match(path, path ~ home ? home : cache); type = substr(path, 1, RSTART + RLENGTH - 2)
    packed[type] += bytes; if (changed > packedAt[type]) packedAt[type] = changed
    return
  }
  if (now - changed < 2592000) return
  if (path ~ /\/logs?\// && (name ~ /\.(log|err|out)(\.|-)[0-9]+(\.(gz|xz|zst|bz2))?$/ || name ~ /\.[0-9]+(\.(gz|xz|zst|bz2))$/ || name ~ /-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9](\.(gz|xz|zst|bz2))?$/ || name ~ /@[0-9a-f-]+\.journal~?$/)) type = "logs"
  else if (path ~ /\/var\/lib\/systemd\/coredump\/core\./ || path ~ "/var/crash/[^/]*[.]crash$") type = "crashes"
  else if (name ~ /^core(\.[0-9]+)?$/ && bytes >= 1048576) type = "maybe"
  else return
  if (++junked[type] <= 5000) print token "\tjunk\t" type "\t" sprintf("%.0f", bytes) "\t" size "\t" changed "\t" path
}
BEGIN {
  FS = "|"; token = ENVIRON["TOKEN"]; unit = ENVIRON["UNIT"]; self = ENVIRON["SELF"]; least = ENVIRON["LEAST"] + 0; now = ENVIRON["NOW"] + 0
  most = ENVIRON["MOST"] + 0; big = 52428800; last = ""
  home = "^(/root|/home/[^/]+|/Users/[^/]+)/([.]cache/(pip|yarn|go-build)|[.]npm/_cacache)/"
  cache = "/var/cache/(apt/archives|pacman/pkg|dnf|yum|libdnf5|zypp/packages|apk)/"; own[unit] = 0
}
$1 != token { next }
$2 == "end" { code = $3; ended = 1; next }
{
  path = substr($0, length($1) + length($2) + length($3) + length($4) + length($5) + length($6) + length($7) + length($8) + length($9) + 10)
  kind = tolower(substr($2, 1, 1)); bytes = $3 * $4; changed = int($5)
  if (++seen % 50000 == 0) { print token "\tbusy\t" seen; fflush() }
  if (kind == "d") {
    if (path != unit) { dir = up(path); if (self || deep(path) <= most) entries[dir]++ }
    if (self && path != unit) next
    if (path != last) { last = path; key = cut(path) }
    own[key] += bytes
    next
  }
  match(path, "/[^/]*$")
  dir = RSTART > 1 ? substr(path, 1, RSTART - 1) : "/"; name = substr(path, RSTART + 1)
  if (dir != last) { last = dir; key = cut(dir) }
  files[key]++; if (dir == key) entries[key]++
  if (changed > fresh[key]) fresh[key] = changed
  if ($8 > 1) {
    if (bytes >= 1048576 && ++linked <= 20000) { print token "\tlink\t" $7 "\t" $8 "\t" sprintf("%.0f", bytes) "\t" changed "\t" path; next }
    bytes = bytes / $8
  }
  own[key] += bytes
  if ((bytes >= least && dir == key) || $9 >= big) if (++listed <= 100000) print token "\tfile\t" sprintf("%.0f", bytes) "\t" $9 "\t" changed "\t" int($6) "\t" path
  junk(path, name, bytes, $9, changed)
}
END {
  if (!ended || code == 124 || code > 128) { print token "\tcut\t" code "\t" unit; exit }
  for (key in own) {
    at = key
    while (1) {
      total[at] += own[key]; count[at] += files[key]; if (fresh[key] > newest[at]) newest[at] = fresh[key]
      if (at == unit || at == "/") break
      at = up(at)
    }
  }
  for (at in total) if (total[at] >= least || at == unit) print token "\tnode\t" sprintf("%.0f", total[at]) "\t" count[at] + 0 "\t" entries[at] + 0 "\t" newest[at] + 0 "\t" at
  for (at in packed) print token "\tjunk\tpackages\t" sprintf("%.0f", packed[at]) "\t0\t" packedAt[at] "\t" at
  print token "\t" (self ? "own" : "unit") "\t" code "\t" unit
}'
list() {
  if find / -maxdepth 0 -printf '' >/dev/null 2>&1; then
    within "$PIECE" find "$@" -printf "$TOKEN|%y|%b|512|%T@|%A@|%i|%n|%s|%p\n" 2>/dev/null
  elif stat -c %n / >/dev/null 2>&1; then
    within "$PIECE" find "$@" -exec sh -c 'f=$1; shift; stat -c "$f" -- "$@" 2>/dev/null; [ $? -lt 129 ] || kill $PPID' sh "$TOKEN|%F|%b|%B|%Y|%X|%i|%h|%s|%n" {} + 2>/dev/null
  else
    within "$PIECE" find "$@" -exec sh -c 'f=$1; shift; stat -f "$f" -- "$@" 2>/dev/null; [ $? -lt 129 ] || kill $PPID' sh "$TOKEN|%HT|%b|512|%m|%a|%i|%l|%z|%N" {} + 2>/dev/null
  fi
  echo "$TOKEN|end|$?"
}
quoted() { printf '%s' "$1" | sed 's/[][*?\\]/\\&/g'; }
measure() {
  UNIT=$1 SELF=$2
  export UNIT SELF
  set -- "$UNIT" -xdev
  [ -z "$SELF" ] || set -- "$@" -maxdepth 1
  while IFS= read -r _m; do
    case $_m in "$UNIT"/*) set -- "$@" -path "$(quoted "$_m")" -prune -o ;; esac
    [ "$UNIT" = / ] && [ -n "$_m" ] && set -- "$@" -path "$(quoted "$_m")" -prune -o
  done <<EOF_MOUNTS
$MOUNTS
EOF_MOUNTS
  _from=$(date +%s)
  list "$@" '(' -type f -o -type d ')' | awk "$AWK"
  say took "$(( $(date +%s) - _from ))" "$UNIT"
}
listed() { case "
$1
" in *"
$2
"*) return 0 ;; esac; return 1; }
kids() {
  find "$1" -xdev -maxdepth 1 -type d 2>/dev/null | while IFS= read -r _k; do
    [ "$_k" = "$1" ] && continue
    listed "$MOUNTS" "$_k" && continue
    [ -d "$_k" ] && [ "$(fact "$DEV" "$_k")" = "$HOME_DEV" ] && printf '%s\n' "$_k"
  done
}
visit() {
  [ "$(date +%s)" -lt "$UNTIL" ] || return 1
  _depth=$2
  _split=
  listed "$SPLIT" "$1" && _split=1
  if [ -z "$_split" ] && [ "$_depth" -lt 2 ]; then
    _n=$(find "$1" -xdev -maxdepth 1 -type d 2>/dev/null | head -n 66 | wc -l)
    [ "$_n" -le 65 ] && [ "$_n" -gt 1 ] && _split=1
  fi
  if [ -z "$_split" ]; then
    listed "$DONE" "$1" || measure "$1" ''
    return 0
  fi
  listed "$DONE" "$1/." || measure "$1" 1
  _list=$(kids "$1")
  [ -n "$_list" ] || return 0
  _next=$((_depth + 1))
  while IFS= read -r _u; do
    if [ "$1" = / ]; then
      case $_u in /proc | /sys | /dev | /run | /tmp | /boot | /bin | /sbin | /lib | /lib32 | /lib64 | /libx32 | /usr | /etc | /snap | /lost+found | /rescue | /libexec | /System | /private | /cores) continue ;; esac
    fi
    case $_u in */lost+found | */.snapshots | */.snapshot | */.zfs | */#snapshot) continue ;; esac
    ( visit "$_u" "$_next" ) || return 1
  done <<EOF_KIDS
$_list
EOF_KIDS
}
walk() {
  export TOKEN LEAST MOST
  NOW=$(date +%s); export NOW
  UNTIL=$((NOW + LIMIT))
  PIECE=$((LIMIT < 1800 ? LIMIT : 1800))
  HOME_DEV=$(fact "$DEV" "$ROOT")
  [ -n "$HOME_DEV" ] || { say end missing; return; }
  say space "$(space_of "$ROOT")"
  if visit "$ROOT" 0; then say end 0; else say end time; fi
}
`;
