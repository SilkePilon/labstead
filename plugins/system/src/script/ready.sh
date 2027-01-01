places='/ /boot /var /usr'
[ -e /run/ostree-booted ] && places='/var /boot'
for place in $places; do
  df -kP "$place" 2>/dev/null | sed -n "2s|^|space $place |p"
done
for dir in /sys/class/power_supply/BAT*; do
  [ -r "$dir/capacity" ] && echo "battery $(cat "$dir/capacity") $(cat "$dir/status")"
done
for dir in "$folder"/*/; do
  [ -e "${dir}started" ] && [ ! -e "${dir}ended" ] && alive "${dir%/}" && echo "job $(basename "$dir")"
done
[ -z "$command" ] || may $command || echo "denied"
echo "boot $(boot_mark)"
