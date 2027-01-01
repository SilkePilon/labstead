export LC_ALL=C PATH="$PATH:/usr/sbin:/sbin:/usr/local/sbin:/usr/local/bin:/home/linuxbrew/.linuxbrew/bin:/opt/homebrew/bin"
me=$(id -u)
has() { command -v "$1" >/dev/null 2>&1; }
root() {
  if [ "$me" = 0 ]; then "$@"
  elif has sudo; then sudo -n "$@"
  else doas -n "$@"; fi
}
may() {
  if [ "$me" = 0 ]; then return 0
  elif has sudo; then sudo -n -l "$@" >/dev/null 2>&1
  else return 1; fi
}
locked() {
  for path in "$@"; do
    [ -e "$path" ] || continue
    node=$(ls -di "$path" | sed 's/^ *//;s/ .*//')
    grep -qs ":$node " /proc/locks && return 0
  done
  return 1
}
runs() {
  for name in "$@"; do
    if has pgrep; then pgrep -x "$name" >/dev/null 2>&1 && return 0
    else grep -qsx "$name" /proc/[0-9]*/comm && return 0; fi
  done
  return 1
}
os_id() { sed -n 's/^ID="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p' /etc/os-release 2>/dev/null; }
touched() { stat -c %Y "$1" 2>/dev/null || stat -f %m "$1" 2>/dev/null; }
sum_of() { if has cksum; then cksum; else md5sum; fi; }
