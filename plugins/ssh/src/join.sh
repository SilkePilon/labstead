$(command -v sudo || command -v doas) sh <<'LABSTEAD'
set -e
name=labstead home=/var/lib/labstead
has() { command -v "$1" >/dev/null 2>&1; }

if ! id "$name" >/dev/null 2>&1; then
  if has useradd; then useradd -r -m -d "$home" -s /bin/sh "$name"
  elif has pw; then pw useradd "$name" -m -d "$home" -s /bin/sh
  else adduser -S -D -h "$home" -s /bin/sh "$name"; fi
fi
if has usermod; then usermod -p '*' "$name"; elif has chpasswd; then echo "$name:*" | chpasswd -e >/dev/null 2>&1; fi
for group in systemd-journal adm; do
  if has usermod && grep -q "^$group:" /etc/group; then usermod -aG "$group" "$name"; fi
done

key=$(mktemp -d)
ssh-keygen -q -t ed25519 -N '' -C "$name" -f "$key/key"
mkdir -p "$home/.ssh"
echo "restrict,pty $(cat "$key/key.pub")" >"$home/.ssh/authorized_keys"
chmod 700 "$home" "$home/.ssh"
chmod 600 "$home/.ssh/authorized_keys"
chown -R "$name" "$home"
if has restorecon; then restorecon -R "$home"; fi

rules=$(mktemp)
echo "Defaults:$name env_reset, secure_path=\"/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin\"" >"$rules"
allow() {
  path=$(command -v "$1") || return 0
  shift
  echo "$name ALL=(root) NOPASSWD: $path $(echo "$*" | sed 's/[,:=\\]/\\&/g')" >>"$rules"
}
apt='DEBIAN_FRONTEND=noninteractive APT_LISTCHANGES_FRONTEND=none UCF_FORCE_CONFFOLD=1'
options='-y -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold -o DPkg::Lock::Timeout=600 -o Dpkg::Use-Pty=0 -o APT::Status-Fd=1'
if has apt-get; then
  allow apt-get update -q
  allow env $apt apt-get $options upgrade --with-new-pkgs
  allow env $apt apt-get $options -f install
  allow env $apt dpkg --force-confdef --force-confold --configure -a
fi
allow dnf -y upgrade --refresh
allow zypper --non-interactive --quiet refresh
allow zypper --non-interactive refresh
allow zypper --non-interactive update --auto-agree-with-licenses
allow zypper --non-interactive dup --auto-agree-with-licenses
allow pacman -Syu --noconfirm --noprogressbar
allow apk update
allow apk update -q
allow apk upgrade
allow snap refresh
allow pkg update -q
allow reboot '""'
allow poweroff '""'
for disk in /dev/sd? /dev/nvme?n1; do
  if [ -e "$disk" ]; then allow smartctl -n standby -i -H -A -j "$disk"; fi
done
if has sudo && [ -d /etc/sudoers.d ] && visudo -cqf "$rules"; then
  install -m 440 "$rules" "/etc/sudoers.d/$name"
else
  echo 'There is no sudo here. Updates, reboots and disk health stay off.'
fi
rm -f "$rules"

echo
echo "User: $name"
echo 'Key (copy everything, with the first and the last line):'
cat "$key/key"
rm -rf "$key"
LABSTEAD
