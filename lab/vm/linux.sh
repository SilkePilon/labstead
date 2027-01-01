#!/bin/bash
set -e
chattr +C /disks 2>/dev/null || true
mode=$1
name=$2
memory=$3
ports=$4
base=/base/linux.qcow2
work=/disks/work.qcow2

if [ "$mode" = install ]; then
  xorriso -as mkisofs -quiet -o /disks/seed.iso -V cidata -J -r /seed
  qemu-img convert -q -O qcow2 /source.qcow2 /disks/linux.qcow2
  qemu-img resize -q /disks/linux.qcow2 60G
  exec /lab/start.sh "$name" 4 "$memory" "$ports" -drive file=/disks/linux.qcow2,if=virtio,format=qcow2,cache=unsafe,discard=unmap -cdrom /disks/seed.iso
fi
[ -e "$work" ] || qemu-img create -q -f qcow2 -b "$base" -F qcow2 "$work"
exec /lab/start.sh "$name" 6 "$memory" "$ports" -drive "file=$work,if=virtio,format=qcow2,cache=unsafe,discard=unmap"
