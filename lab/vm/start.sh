#!/bin/bash
set -e
name=$1
cores=$2
memory=$3
ports=$4
shift 4

forwards=
for port in ${ports//,/ }; do forwards="$forwards,hostfwd=tcp::${port%:*}-10.0.2.15:${port#*:}"; done

qemu-system-x86_64 \
  -name "$name" -machine q35 -accel kvm -cpu host -smp "$cores" -m "$memory" \
  -display none -serial file:/disks/serial.log \
  -monitor tcp:127.0.0.1:4444,server=on,wait=off \
  -device virtio-rng-pci -device virtio-balloon-pci,free-page-reporting=on \
  -netdev "user,id=lan,dhcpstart=${DHCP_START:-10.0.2.15}$forwards" \
  -device virtio-net-pci,netdev=lan,mac=52:54:00:77:00:40 \
  "$@" &
machine=$!

monitor() {
  exec 3<>/dev/tcp/127.0.0.1/4444
  printf '%s\n' "$1" >&3
  timeout 1 cat <&3 || true
  exec 3>&-
}

resume_after_disk_error() {
  while sleep 2; do
    case "$(monitor 'info status' 2>/dev/null | tr -d '\0')" in
      *io-error*)
        echo 'a disk write failed, trying again'
        monitor cont >/dev/null
        ;;
    esac
  done
}
resume_after_disk_error &

trap 'monitor system_powerdown >/dev/null' TERM INT
while kill -0 "$machine" 2>/dev/null; do wait "$machine" && exit 0; code=$?; done
exit "${code:-0}"
