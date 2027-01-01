if [ "$me" = 0 ]; then folder=/var/lib/labstead-jobs; else folder=${HOME:-/tmp}/.local/state/labstead; fi
boot_mark() { cat /proc/sys/kernel/random/boot_id 2>/dev/null || sysctl -n kern.boottime 2>/dev/null | sed 's/.*sec = \([0-9]*\).*/\1/'; }
alive() {
  pid=
  { read -r pid <"$1/pid"; } 2>/dev/null
  [ -n "$pid" ] && [ "$(cat "$1/boot" 2>/dev/null)" = "$(boot_mark)" ] && ps -p "$pid" >/dev/null 2>&1 && return 0
  [ -n "$pid" ] && [ "$(cat "$1/boot" 2>/dev/null)" = "$(boot_mark)" ] && [ -d "/proc/$pid" ]
}
