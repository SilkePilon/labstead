say() { printf '%s\n' "$*"; }
file() { line=; { read -r line <"$2"; } 2>/dev/null; [ -z "$line" ] || say "$1 $line"; }
has() { command -v "$1" >/dev/null 2>&1; }
say "system $(uname -s)"
say "host $(uname -n)"
say "kernel $(uname -r)"
say "arch $(uname -m)"
say "user $(id -un)"
say "threads $(getconf _NPROCESSORS_ONLN 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null)"
[ -r /etc/os-release ] && sed -nE 's/^(NAME|VERSION_ID)=/\1 /p' /etc/os-release
has sw_vers && say "NAME $(sw_vers -productName)" && say "VERSION_ID $(sw_vers -productVersion)"
if [ "$(id -u)" = 0 ]; then say "root yes"
elif has sudo && sudo -n true 2>/dev/null; then say "root yes"
elif has doas && doas -n true 2>/dev/null; then say "root yes"
elif has sudo && sudo -n -l 2>/dev/null | grep -q NOPASSWD; then
  say "root some"
  sudo -n -l reboot >/dev/null 2>&1 || say "power no"
elif has sudo && id -Gn | grep -qwE 'sudo|wheel|admin'; then say "root password"; fi
file machineid /etc/machine-id
inside=
{ [ -e /.dockerenv ] || [ -e /run/.containerenv ] || [ -e /run/systemd/container ]; } && inside=1
[ -n "$inside" ] && say "container yes"
grep -qsw hypervisor /proc/cpuinfo && say "virtual yes"
for dir in /sys/class/net/*; do
  [ -e "$dir/address" ] && { [ -e "$dir/device" ] || { [ -n "$inside" ] && [ "${dir##*/}" != lo ]; }; } && [ ! -e "$dir/device/physfn" ] && say "mac $(cat "$dir/address")"
done
[ -d /sys/class/net ] || ifconfig 2>/dev/null | sed -n 's/^[[:space:]]*ether \([0-9a-f:]*\).*/mac \1/p'
if has ip; then ip -o addr show scope global 2>/dev/null | sed -n 's/^[0-9]*: \([^ ]*\) *inet6\{0,1\} \([^/ ]*\).*/ip \1 \2/p'
else ifconfig 2>/dev/null | sed -n 's/^[[:space:]]*inet \(addr:\)\{0,1\}\([0-9.]*\).*/ip card \2/p'; fi
if [ -r /proc/uptime ]; then file uptime /proc/uptime; else say "boottime $(sysctl -n kern.boottime 2>/dev/null)"; fi
exit 0
