say() { printf '%s\n' "$*"; }

fast() {
  say "@fast"
  sysctl kern.boottime vm.loadavg hw.memsize hw.pagesize vm.swapusage
  vm_stat
  iostat -n 0 -c 2 -w 1 | tail -n 1 | sed 's/^/cpu /'
  netstat -ibn | grep '<Link#'
}

mounts() {
  say "@mounts"
  mount | sed 's/^/mount /'
  df -kP -l
}

about() {
  say "@about"
  say "host $(hostname)"
  say "kernel $(uname -r)"
  say "arch $(uname -m)"
  say "offset $(date +%z)"
  say "user $(id -u)"
  say "NAME=$(sw_vers -productName)"
  say "VERSION_ID=$(sw_vers -productVersion)"
  say "uuid $(ioreg -rd1 -c IOPlatformExpertDevice | sed -n 's/.*"IOPlatformUUID" = "\(.*\)"/\1/p')"
  say "sys_vendor Apple"
  say "product_name $(sysctl -n hw.model)"
  say "chip $(sysctl -n machdep.cpu.brand_string)"
  say "threads $(sysctl -n hw.logicalcpu)"
  [ "$(sysctl -n kern.hv_vmm_present)" = 1 ] && say "virtual vm"
  ifconfig | sed 's/^/ifconfig /'
}

main() {
  round=${from:-0}
  while :; do
    [ $((round % 240)) = 0 ] && about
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
