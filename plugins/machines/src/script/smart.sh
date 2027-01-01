command -v smartctl >/dev/null 2>&1 || { echo "@missing"; exit 0; }
root() { if [ "$(id -u)" = 0 ]; then "$@"; else sudo -n "$@"; fi; }
if [ -d /sys/block ]; then
  disks=
  for dir in /sys/block/sd* /sys/block/hd* /sys/block/nvme*n1; do [ -e "$dir/device" ] && disks="$disks /dev/${dir##*/}"; done
else
  disks=$(sysctl -n kern.disks | tr ' ' '\n' | grep -E '^(ada|da|nda|nvd)[0-9]+$' | sed 's|^|/dev/|')
fi
for disk in $disks; do
  echo "@disk ${disk##*/}"
  root smartctl -n standby -i -H -A -j "$disk" 2>&1 </dev/null
done
