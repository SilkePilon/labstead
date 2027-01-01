step() { echo "@step $*"; }
failed_units() { has systemctl && [ -d /run/systemd/system ] && systemctl list-units --state=failed --plain --no-legend --no-pager 2>/dev/null | sed 's/^[^a-zA-Z0-9]*//;s/ .*//' | sort; }
busy() { locked $locks || { [ -n "$names" ] && runs $names; }; }

cd /
boot_mark >"$here/boot"
echo $$ >"$here/pid"
: >"$here/started"
if [ "$me" = 0 ] && [ ! -d /run/systemd/system ] && [ -w /sys/fs/cgroup/cgroup.procs ]; then echo $$ >/sys/fs/cgroup/cgroup.procs; fi 2>/dev/null
failed_units >"$here/failed"
waited=0
while busy; do
  [ "$waited" = 0 ] && step 'Waiting for another package manager…'
  if [ "$waited" -ge 900 ]; then
    echo '@error Another package manager did not finish within 15 minutes'
    echo 75 >"$here/ended"
    exit 75
  fi
  sleep 5
  waited=$((waited + 5))
done
install
code=$?
step 'Checking the result…'
find /etc \( -name '*.dpkg-dist' -o -name '*.dpkg-new' -o -name '*.ucf-dist' -o -name '*.rpmnew' -o -name '*.rpmsave' -o -name '*.pacnew' -o -name '*.apk-new' -o -name '*.new-[0-9]*' \) -newer "$here/started" 2>/dev/null | sed 's/^/@kept /'
failed_units | while read -r unit; do grep -qx "$unit" "$here/failed" || echo "@broke $unit"; done
if [ -e /run/reboot-required ] || [ -e /var/run/reboot-required ]; then echo "@reboot"
elif [ -d /lib/modules ] && [ ! -e /run/.containerenv ] && [ ! -e /.dockerenv ] && [ ! -d "/lib/modules/$(uname -r)" ]; then echo "@reboot"
elif has dnf5 && dnf5 needs-restarting -r >/dev/null 2>&1; [ $? = 1 ] && has dnf5; then echo "@reboot"
elif has needs-restarting && ! needs-restarting -r >/dev/null 2>&1; then echo "@reboot"
elif has zypper && { zypper --non-interactive needs-rebooting >/dev/null 2>&1; [ $? = 102 ]; }; then echo "@reboot"
elif [ -n "$reboots" ] && [ "$code" = 0 ]; then echo "@reboot"; fi
echo "$code" >"$here/ended"
