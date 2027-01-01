export const survey = String.raw`
below() {
  for _s in "$1"/slaves/*; do
    [ -e "$_s" ] || break
    below "$(readlink -f "$_s")"
    _found=1
  done
  if [ -e "$1/slaves" ] && [ -n "$(ls "$1/slaves" 2>/dev/null)" ]; then return; fi
  if [ -e "$1/partition" ]; then echo "$1" | sed 's|/[^/]*$||; s|.*/||'; else echo "$1" | sed 's|.*/||'; fi
}
disks_of() {
  case $2 in
    zfs)
      has zpool && within 20 zpool status -LP "$(echo "$3" | sed 's|/.*||')" 2>/dev/null |
        awk '$1 ~ /^\/dev\// { sub(/^\/dev\//, "", $1); print $1 }' |
        while IFS= read -r _d; do [ -e "/sys/class/block/$_d" ] && below "$(readlink -f "/sys/class/block/$_d")"; done ;;
    *)
      case $1 in
        0:*) case $3 in /dev/*) ;; *) return ;; esac
          _n=$(readlink -f "$3"); _n=$(echo "$_n" | sed 's|.*/||')
          _all=$_n
          for _b in /sys/fs/btrfs/*/devices; do [ -e "$_b/$_n" ] && _all=$(ls "$_b"); done
          for _d in $_all; do [ -e "/sys/class/block/$_d" ] && below "$(readlink -f "/sys/class/block/$_d")"; done ;;
        *) [ -e "/sys/dev/block/$1" ] && below "$(readlink -f "/sys/dev/block/$1")" ;;
      esac ;;
  esac
}
sleeps() {
  [ "$(cat "/sys/block/$1/queue/rotational" 2>/dev/null)" = 1 ] || { echo no; return; }
  [ "$(cat "/sys/block/$1/device/power/runtime_status" 2>/dev/null)" = suspended ] && { echo yes; return; }
  if has hdparm; then
    case $(within 10 hdparm -C "/dev/$1" 2>/dev/null) in *standby* | *sleeping*) echo yes; return ;; *active* | *idle*) echo no; return ;; esac
  fi
  if has smartctl; then
    case $(within 10 smartctl -n standby -i "/dev/$1" 2>/dev/null) in *STANDBY* | *SLEEP*) echo yes; return ;; *ACTIVE* | *IDLE*) echo no; return ;; esac
  fi
  echo unknown
}
state_of() {
  _state=no
  for _d in $1; do
    _now=$(sleeps "$_d")
    [ "$_now" = yes ] && { _state=yes; break; }
    [ "$_now" = unknown ] && _state=unknown
  done
  echo "$_state"
}
entry() {
  case $3 in
    ext2 | ext3 | ext4 | xfs | btrfs | zfs | f2fs | jfs | reiserfs | bcachefs | ntfs | ntfs3 | fuseblk | exfat | vfat | msdosfs | hfs | hfsplus | apfs | ufs | ffs | hammer2) _what=mount ;;
    overlay) [ "$2" = / ] || return; _what=mount ;;
    fuse.mergerfs | mergerfs | fuse.shfs | shfs | fuse.unionfs) _what=union ;;
    nfs | nfs4 | cifs | smb3 | smbfs | afpfs | 9p | ceph | fuse.sshfs | fuse.rclone | fuse.glusterfs | fuse.s3fs | fuse.ceph*) say remote "$3" "$4" "$5" "$2"; return ;;
    *) return ;;
  esac
  _real=$(printf '%b' "$(printf '%s' "$2" | sed 's/\\\([0-7][0-7][0-7]\)/\\0\1/g')")
  [ -d "$_real" ] || return
  case $_real in /proc/* | /sys/* | /dev/* | /run/* | /boot | /boot/* | /snap/* | /var/snap/* | /etc/* | /System/* | /private/var/vm) return ;; esac
  case $_real in /var/lib/kubelet/* | /var/lib/docker/* | /var/lib/containers/* | /var/lib/containerd/* | /var/lib/rancher/*) return ;; esac
  _space=$(space_of "$_real")
  [ -n "$_space" ] || return
  _disks= _state=unknown
  if [ "$_what" = mount ] && [ -d /sys/block ]; then
    _disks=$(disks_of "$1" "$3" "$4" | sort -u | tr '\n' ' ')
    [ -n "$_disks" ] && _state=$(state_of "$_disks")
  fi
  say "$_what" "$3" "$4" "$5" "$2" "$6" "$_space" "$_disks" "$_state"
}
survey() {
  say system "$(uname -s)" "$(date +%s)"
  if [ -r /proc/self/mountinfo ]; then
    while read -r _i _p _dev _root _target _opts _rest; do
      case " $_rest" in *" - "*) ;; *) continue ;; esac
      _tail=" $_rest"; _tail=${'$'}{_tail#*" - "}
      _type=${'$'}{_tail%% *}; _tail=${'$'}{_tail#* }; _source=${'$'}{_tail%% *}
      entry "$_dev" "$_target" "$_type" "$_source" "$_root" "$_opts,${'$'}{_tail#* }"
    done < /proc/self/mountinfo
  else
    mount | sed -n 's/^\(.*\) on \(\/.*\) type \([a-z0-9]*\) (\(.*\))$/\3\	\1\	\2\	\4/p; t
s/^\(.*\) on \(\/.*\) (\([a-z0-9]*\)\(.*\))$/\3\	\1\	\2\	\4/p' | while IFS="$TAB" read -r _type _source _target _opts; do
      entry - "$_target" "$_type" "$_source" / "$(echo "$_opts" | tr -d ' ')"
    done
  fi
  say end 0
}
`;
