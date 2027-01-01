say() { printf '%s\n' "$*"; }
first() {
  line=
  { read -r line <"$2"; } 2>/dev/null
  [ -n "$line" ] && say "$1 $line"
}
has() { command -v "$1" >/dev/null 2>&1; }

pick() {
  quick= calm= cards= spin=
  temps=
  for dir in /sys/class/hwmon/hwmon*; do
    name=
    { read -r name <"$dir/name"; } 2>/dev/null
    case $name in
      coretemp)
        label=
        { read -r label <"$dir/temp1_label"; } 2>/dev/null
        case $label in Package*) temps="$temps $dir/temp1_input" ;; *) temps="$temps $(echo "$dir"/temp*_input)" ;; esac ;;
      k10temp | zenpower | cpu_thermal | soc_thermal | cputemp | via_cputemp | *cpu*thermal*) temps="$temps $(echo "$dir"/temp*_input)" ;;
      nvme) quick="$quick $dir/temp1_input" ;;
      amdgpu) quick="$quick $dir/temp1_input $dir/power1_average $dir/power1_input" ;;
      drivetemp) spin="$spin $dir" ;;
      power_meter) quick="$quick $dir/power1_average" ;;
    esac
    for path in "$dir"/fan*_input; do [ -e "$path" ] && calm="$calm $path"; done
  done
  if [ -z "$temps" ]; then
    spare=
    for dir in /sys/class/thermal/thermal_zone*; do
      name=
      { read -r name <"$dir/type"; } 2>/dev/null
      case $name in
        x86_pkg_temp | *cpu* | *CPU* | *soc* | *SOC* | *package* | bcm2835_thermal) temps="$temps $dir/temp" ;;
        acpitz) spare="$spare $dir/temp" ;;
      esac
    done
    temps=${temps:-$spare}
  fi
  for dir in /sys/class/net/*; do
    [ -e "$dir/device" ] && [ ! -e "$dir/device/physfn" ] && cards="$cards ${dir##*/}"
  done
  if [ -z "$cards" ] && [ -n "$inside" ]; then
    for dir in /sys/class/net/*; do [ "${dir##*/}" = lo ] || [ ! -e "$dir/statistics" ] || cards="$cards ${dir##*/}"; done
  fi
  for card in $cards; do quick="$quick /sys/class/net/$card/statistics/rx_bytes /sys/class/net/$card/statistics/tx_bytes"; done
  for path in /sys/class/powercap/intel-rapl:*/energy_uj; do
    [ -r "$path" ] && quick="$quick $path"
  done
  for path in /sys/class/drm/card*/device/gpu_busy_percent /sys/class/drm/card*/gt/gt*/rc6_residency_ms \
    /sys/class/drm/card*/device/tile*/gt*/gtidle/idle_residency_ms; do
    [ -r "$path" ] && quick="$quick $path"
  done
  quick="$quick $temps"
}

pattern='^(cpu|btime|MemTotal|MemFree|MemAvailable|Buffers|Cached|SReclaimable|Shmem:|SwapTotal|SwapFree|some|full|md|size |c_min |inactive_file|max|-?[0-9]| +[0-9[])'
fast() {
  say "@fast"
  grep -sE "$pattern" /proc/stat /proc/meminfo /proc/loadavg /proc/uptime \
    /proc/pressure/cpu /proc/pressure/memory /proc/pressure/io /proc/spl/kstat/zfs/arcstats $limits $quick
  [ -c /dev/vcio ] && has vcgencmd && vcgencmd pmic_read_adc 2>/dev/null
}

nvidia() {
  [ -e /dev/nvidiactl ] && has nvidia-smi || return 0
  for dir in /proc/driver/nvidia/gpus/*; do
    resting=
    { read -r resting <"/sys/bus/pci/devices/${dir##*/}/power/runtime_status"; } 2>/dev/null
    [ "$resting" = suspended ] && return 0
  done
  say "@nvidia"
  nvidia-smi --query-gpu=utilization.gpu,temperature.gpu,power.draw,memory.used,memory.total,name --format=csv,noheader,nounits 2>/dev/null
}

mounts() {
  say "@mounts"
  places= pools=
  while read -r from at type how rest; do
    case $type in
      ext[234] | xfs | btrfs | f2fs | jfs | reiserfs | bcachefs | nilfs2 | fuseblk | ntfs | ntfs3 | exfat | vfat | ufs | fuse.shfs | fuse.mergerfs) ;;
      overlay) [ "$at" = / ] && { [ -n "$inside" ] || [ -d /overlay ]; } || continue ;;
      rootfs | ubifs | jffs2) [ "$at" = / ] || [ "$at" = /overlay ] || continue ;;
      zfs) [ -n "$inside" ] && [ "$at" = / ] || { pools=1; continue; } ;;
      *) continue ;;
    esac
    case $at in /boot | /boot/* | /efi | /efi/* | /etc | /etc/* | /var/lib/docker/* | /var/lib/containers/* | /var/lib/kubelet/* | /run/* | /snap/* | /ostree* | /sysroot*) continue ;; esac
    case $how in ro | ro,*) [ "$at" = / ] || case $how in *emergency_ro*) ;; *) continue ;; esac ;; esac
    say "mount $from $type $how $at"
    places="$places $at"
  done </proc/self/mounts
  places=$(printf '%b' "$places")
  [ -n "$places" ] && df -kP $places 2>/dev/null
  [ -n "$inside" ] || grep -s . /proc/mdstat
  if [ -n "$pools" ] || [ -e /dev/zfs ]; then
    if has zpool; then
      say "@zpool"
      zpool list -Hp -o name,size,alloc,health 2>/dev/null
      say "@zfs"
      zfs list -Hp -d 0 -o name,used,avail 2>/dev/null
      say "@zstatus"
      zpool status 2>/dev/null
    fi
  fi
  [ -n "$inside" ] && return 0
  for dir in /sys/fs/btrfs/*-*; do
    [ -d "$dir/devices" ] || continue
    say "@btrfs ${dir##*/}"
    first label "$dir/label"
    say devices $(ls "$dir/devices")
    for path in "$dir"/allocation/data/*/; do path=${path%/}; case ${path##*/} in raid* | single | dup) say "layout ${path##*/}" ;; esac; done
    grep -s . /dev/null "$dir"/devinfo/*/error_stats "$dir"/devinfo/*/missing
  done
}

calmly() {
  say "@calm"
  [ -n "$calm" ] && grep -s . $calm /dev/null
  for dir in $spin; do
    disk=$(ls "$dir/device/block" 2>/dev/null)
    now=
    { read -r now <"/sys/block/$disk/stat"; } 2>/dev/null
    key=$(echo "$disk" | tr -c 'a-zA-Z0-9\n' _)
    eval "before=\$seen_$key"
    if [ "$now" != "$before" ]; then
      first "drive $disk" "$dir/temp1_input"
      { read -r now <"/sys/block/$disk/stat"; } 2>/dev/null
      eval "seen_$key=\$now"
    fi
  done
  nvidia
}

virtual() {
  kind=
  if has systemd-detect-virt; then
    kind=$(systemd-detect-virt 2>/dev/null)
    [ "$kind" = none ] && kind=
    systemd-detect-virt -cq 2>/dev/null && inside=1
  fi
  [ -z "$inside" ] && { [ -e /run/systemd/container ] || [ -e /.dockerenv ] || [ -e /run/.containerenv ] || [ -d /proc/vz ]; } && inside=1
  [ -z "$inside" ] && tr '\0' '\n' </proc/1/environ 2>/dev/null | grep -q '^container=' && inside=1
  if [ -n "$inside" ]; then
    limits="/sys/fs/cgroup/memory.max /sys/fs/cgroup/memory.current /sys/fs/cgroup/memory.stat"
  elif [ -z "$kind" ] && grep -qsw hypervisor /proc/cpuinfo; then
    kind=vm
  fi
}

about() {
  say "@about"
  say "host $(uname -n)"
  say "kernel $(uname -r)"
  say "arch $(uname -m)"
  say "offset $(date +%z)"
  say "user $me"
  [ -n "$inside" ] && say "container ${kind:-yes}"
  [ -z "$inside" ] && [ -n "$kind" ] && say "virtual $kind"
  first machineid /etc/machine-id
  for path in /etc/os-release /usr/lib/os-release; do
    [ -r "$path" ] && { grep -E '^(ID|NAME|VERSION_ID|VERSION|BUILD_ID|VARIANT_ID|ID_LIKE|PRETTY_NAME|IMAGE_VERSION|OSTREE_VERSION)=' "$path"; break; }
  done
  first debian /etc/debian_version
  first truenas /etc/version
  first unraid /etc/unraid-version
  [ -r /etc.defaults/VERSION ] && sed -n 's/^\(productversion\|buildnumber\|smallfixnumber\)=/synology_&/p' /etc.defaults/VERSION
  first synology_model /proc/sys/kernel/syno_hw_version
  has pveversion && say "proxmox $(pveversion 2>/dev/null)"
  [ -r /proc/device-tree/model ] && say "board $(tr -d '\0' </proc/device-tree/model)"
  first rpi /etc/rpi-issue
  for name in sys_vendor product_name product_version board_vendor board_name chassis_type; do first "$name" "/sys/class/dmi/id/$name"; done
  if [ -z "$inside" ]; then
    uuid=$(cat /sys/class/dmi/id/product_uuid 2>/dev/null || tr -d '\0' </proc/device-tree/serial-number 2>/dev/null)
    [ -n "$uuid" ] && say "uuid $uuid"
  fi
  say "chip $(sed -n 's/^\(model name\|Model Name\|cpu model\|Hardware\|system type\)[[:space:]]*: *//p' /proc/cpuinfo | head -n 1)"
  say "threads $(grep -c '^processor' /proc/cpuinfo)"
  for card in $cards; do
    first "mac $card" "/sys/class/net/$card/bonding_slave/perm_hwaddr" || first "mac $card" "/sys/class/net/$card/address"
  done
  if has ip; then ip -o addr show 2>/dev/null | sed 's/^/addr /'; else ifconfig 2>/dev/null | sed 's/^/ifconfig /'; fi
  [ -e /run/reboot-required ] || [ -e /var/run/reboot-required ] && say "reboot $(cat /run/reboot-required.pkgs 2>/dev/null | sort -u | tr '\n' ' ')"
  [ -e /run/ostree/staged-deployment ] && say "reboot system"
  [ -z "$inside" ] && [ -d /lib/modules ] && [ ! -d "/lib/modules/$(uname -r)" ] && ls /lib/modules 2>/dev/null | grep -q . && say "oldkernel 1"
  grep -s . /dev/null /sys/class/hwmon/hwmon*/name | sed 's/^/sensor /'
  for dir in /sys/class/hwmon/hwmon*; do
    [ -e "$dir/device" ] && say "belongs ${dir##*/} $(readlink -f "$dir/device")"
  done
  grep -s . /dev/null /sys/class/powercap/intel-rapl:*/name /sys/class/powercap/intel-rapl:*/max_energy_range_uj
}

plugged() {
  say "@usb"
  [ -n "$inside" ] && return 0
  for dir in /sys/bus/usb/devices/[0-9]*; do
    [ -e "$dir/idVendor" ] || continue
    class=
    { read -r class <"$dir/bDeviceClass"; } 2>/dev/null
    [ "$class" = 09 ] && continue
    say "usb ${dir##*/}"
    for name in idVendor idProduct manufacturer product serial; do first "$name" "$dir/$name"; done
  done
  for path in /dev/serial/by-id/*; do
    [ -e "$path" ] || continue
    to=$(readlink -f "$path")
    say "serial $path $(readlink -f "/sys/class/tty/${to##*/}/device")"
  done
}

disks() {
  say "@disks"
  [ -n "$inside" ] && return 0
  for dir in /sys/block/*; do
    disk=${dir##*/}
    case $disk in loop* | ram* | zram* | dm-* | md* | sr* | fd* | nbd* | zd* | mtd* | *boot[0-9] | *rpmb) continue ;; esac
    [ -e "$dir/device" ] || continue
    say "disk $disk $(readlink -f "$dir")"
    first size "$dir/size"
    first rotational "$dir/queue/rotational"
    first removable "$dir/removable"
    for name in model serial name life_time pre_eol_info; do first "$name" "$dir/device/$name"; done
  done
  has lsblk && lsblk -dnbP -o NAME,SERIAL,MODEL,TRAN 2>/dev/null
}

units() {
  has systemctl && [ -d /run/systemd/system ] || return 0
  say "@failed"
  failed=$(systemctl list-units --state=failed --plain --no-legend --no-pager 2>/dev/null | sed 's/^[^a-zA-Z0-9]*//;s/ .*//')
  [ -n "$failed" ] && TZ=UTC systemctl show -p Id,Description,Result,ExecMainStatus,StateChangeTimestamp,FragmentPath $failed 2>/dev/null
  timers=$(systemctl list-units --type=timer --all --plain --no-legend --no-pager 2>/dev/null | sed 's/^[^a-zA-Z0-9]*//;s/ .*//')
  [ -n "$timers" ] || return 0
  say "@timers"
  TZ=UTC systemctl show -p Id,Description,Unit,ActiveState,UnitFileState,FragmentPath,NextElapseUSecRealtime,NextElapseUSecMonotonic,LastTriggerUSec,TimersCalendar,TimersMonotonic $timers 2>/dev/null
  say "@services"
  services=
  for timer in $timers; do services="$services $(systemctl show -p Unit "$timer" 2>/dev/null)"; done
  services=$(echo "$services" | sed 's/Unit=//g')
  [ -n "$services" ] && TZ=UTC systemctl show -p Id,ActiveState,Result,ExecMainStatus,ExecMainStartTimestamp,ExecMainExitTimestamp $services 2>/dev/null
}

crons() {
  say "@cron"
  for path in /etc/crontab /etc/cron.d/*; do
    [ -r "$path" ] && [ -f "$path" ] || continue
    say "file $path"
    grep -E '^[[:space:]]*[0-9*@]' "$path"
  done
  for path in /var/spool/cron/crontabs/* /var/spool/cron/*; do
    [ -r "$path" ] && [ -f "$path" ] || continue
    say "user ${path##*/}"
    grep -E '^[[:space:]]*[0-9*@]' "$path"
  done
  [ "$me" = 0 ] || { say "user $(id -un)"; crontab -l 2>/dev/null | grep -E '^[[:space:]]*[0-9*@]'; }
}

main() {
  me=$(id -u)
  inside= limits= quick= round=${from:-0}
  virtual
  pick
  while :; do
    if [ $((round % 240)) = 0 ]; then
      [ "$round" = 0 ] || pick
      about
      plugged
      disks
    fi
    [ $((round % 4)) = 0 ] && { mounts; calmly; }
    [ $((round % 20)) = 0 ] && { units; crons; }
    fast
    say "@end"
    round=$((round + 1))
    [ -n "$until" ] && [ "$round" -ge "$until" ] && return 0
    sleep "$every"
  done
}
main </dev/null 2>/dev/null
