h=/host
show() { [ -r "$2" ] && printf '%s %s\n' "$1" "$(tr -d '\000' < "$2" | head -n 1)"; }
show machine-id $h/etc/machine-id
show uuid /sys/class/dmi/id/product_uuid
show product /sys/class/dmi/id/product_name
show vendor /sys/class/dmi/id/sys_vendor
show chassis /sys/class/dmi/id/chassis_type
show container $h/run/systemd/container
[ -e $h/.dockerenv ] && echo 'container docker'
[ -d $h/usr/syno ] && echo 'nas synology'
[ -d $h/boot/config/plugins ] && echo 'nas unraid'
grep -m 1 -E '^Model[[:space:]]*:' /proc/cpuinfo | sed 's/^[^:]*:[[:space:]]*/board /'
grep -m 1 -E '^(model name|Hardware)[[:space:]]*:' /proc/cpuinfo | sed 's/^[^:]*:[[:space:]]*/chip /'
echo "route $(ip -4 route get 1.1.1.1 2>/dev/null | head -n 1)"
ip -o addr show scope global 2>/dev/null | awk '{print "ip", $2, $4}'
for card in /sys/class/net/*; do
  real=no; [ -e "$card/device" ] && real=yes
  echo "card ${card##*/} $real $(cat "$card/address" 2>/dev/null)"
done
for usb in /sys/bus/usb/devices/*; do
  [ -r "$usb/idVendor" ] && [ "$(cat "$usb/bDeviceClass")" != 09 ] && echo "usb $(cat "$usb/idVendor"):$(cat "$usb/idProduct") $(cat "$usb/manufacturer" 2>/dev/null) $(cat "$usb/product" 2>/dev/null)"
done
for serial in $h/dev/serial/by-id/*; do [ -L "$serial" ] && echo "serial ${serial#$h}"; done
exit 0
