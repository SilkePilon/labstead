say() { printf '%s\n' "$*"; }
has() { command -v "$1" >/dev/null 2>&1; }

pick() {
  names="kern.cp_times kern.boottime vm.loadavg hw.physmem hw.pagesize vm.stats.vm.v_free_count vm.stats.vm.v_inactive_count vm.stats.vm.v_laundry_count vm.stats.vm.v_cache_count vfs.bufspace kstat.zfs.misc.arcstats.size kstat.zfs.misc.arcstats.c_min"
  names="$names $(sysctl -Nq dev.cpu hw.acpi.thermal 2>/dev/null | grep -E 'temperature$' | tr '\n' ' ')"
}

fast() {
  say "@fast"
  sysctl -iq $names
  netstat -ibnW | grep '<Link#'
}

mounts() {
  say "@mounts"
  mount -p | sed 's/^/mount /'
  df -kP -t ufs,ext2fs,msdosfs,fusefs
  swapinfo -k
  if has zpool && kldstat -qm zfs; then
    say "@zpool"
    zpool list -Hp -o name,size,alloc,health
    say "@zfs"
    zfs list -Hp -d 0 -o name,used,avail
    say "@zstatus"
    zpool status
  fi
}

about() {
  say "@about"
  say "host $(hostname)"
  say "kernel $(uname -r)"
  say "arch $(uname -m)"
  say "offset $(date +%z)"
  say "user $(id -u)"
  grep -E '^(ID|NAME|VERSION_ID|VERSION|PRETTY_NAME)=' /etc/os-release
  [ -r /usr/local/opnsense/version/core ] && say "opnsense $(sed -n 's/.*"CORE_VERSION": *"\([^"]*\)".*/\1/p' /usr/local/opnsense/version/core)"
  [ -r /etc/platform ] && grep -q pfSense /etc/platform && say "pfsense $(cat /etc/version)"
  [ -r /etc/hostid ] && say "machineid $(tr -d '-' </etc/hostid)"
  say "uuid $(kenv -q smbios.system.uuid)"
  say "sys_vendor $(kenv -q smbios.system.maker)"
  say "product_name $(kenv -q smbios.system.product)"
  say "chassis_name $(kenv -q smbios.chassis.type)"
  say "chip $(sysctl -n hw.model)"
  say "threads $(sysctl -n hw.ncpu)"
  guest=$(sysctl -n kern.vm_guest)
  [ "$guest" = none ] || say "virtual $guest"
  [ "$(sysctl -n security.jail.jailed)" = 1 ] && say "container jail"
  ifconfig | sed 's/^/ifconfig /'
  say "installed $(freebsd-version -k)"
}

disks() {
  say "@disks"
  geom disk list
}

crons() {
  say "@cron"
  for path in /etc/crontab /etc/cron.d/* /var/cron/tabs/*; do
    [ -r "$path" ] && [ -f "$path" ] || continue
    case $path in /var/cron/tabs/*) say "user ${path##*/}" ;; *) say "file $path" ;; esac
    grep -E '^[[:space:]]*[0-9*@]' "$path"
  done
}

main() {
  round=${from:-0}
  pick
  while :; do
    if [ $((round % 240)) = 0 ]; then
      [ "$round" = 0 ] || pick
      about
      disks
      crons
    fi
    [ $((round % 4)) = 0 ] && mounts
    fast
    say "time $(date +%s)"
    say "@end"
    round=$((round + 1))
    [ -n "$until" ] && [ "$round" -ge "$until" ] && return 0
    sleep "$every"
  done
}
main </dev/null 2>/dev/null
