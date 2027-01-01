export const shared = String.raw`
export LC_ALL=C
TAB=$(printf '\t')
say() { printf '%s\t' "$TOKEN" "$1"; shift; printf '%s' "$1"; shift; [ $# -eq 0 ] || printf '\t%s' "$@"; printf '\n'; }
has() { command -v "$1" >/dev/null 2>&1; }
if stat -c %n / >/dev/null 2>&1; then
  fact() { stat -c "$1" -- "$2" 2>/dev/null; }
  DEV=%d SIZE=%s CHANGED=%Y READ=%X INODE=%i BLOCKS=%b
else
  fact() { stat -f "$1" -- "$2" 2>/dev/null; }
  DEV=%d SIZE=%z CHANGED=%m READ=%a INODE=%i BLOCKS=%b
fi
renice 19 $$ >/dev/null 2>&1
has ionice && ionice -c 3 -p $$ >/dev/null 2>&1
LIMITER=
timeout 5 true >/dev/null 2>&1 && LIMITER=timeout
within() { _seconds=$1; shift; if [ -n "$LIMITER" ]; then timeout "$_seconds" "$@"; else "$@"; fi; }
space_of() {
  within 20 df -kP "$1" 2>/dev/null | awk 'NR > 1 { for (i = 4; i <= NF; i++) if ($i ~ /^([0-9]+%|-)$/) { printf "%.0f\t%.0f\t%.0f\n", $(i-3)*1024, $(i-2)*1024, $(i-1)*1024; exit } }'
}
`;
