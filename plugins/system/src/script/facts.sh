echo "@facts"
echo "user $me"
echo "host $(uname -n)"
echo "kernel $(uname -r)"
[ -r /etc/os-release ] && sed -nE 's/^(ID|VERSION_ID|NAME|PRETTY_NAME|VARIANT_ID|VERSION_CODENAME)=/\1 /p' /etc/os-release
[ -r /etc/debian_version ] && echo "debian $(cat /etc/debian_version)"
has pveversion && echo "proxmox yes"
{ [ -e /run/.containerenv ] || [ -e /.dockerenv ]; } && echo "container yes"
[ -e /run/reboot-required ] || [ -e /var/run/reboot-required ] && echo "reboot yes"
