#!/bin/bash
set -e
chattr +C /disks 2>/dev/null || true
base=/disks/base.qcow2
work=/disks/work.qcow2
start() { exec /lab/start.sh pve 4 4096 8006:8006,22:22 "$@"; }

case "$1" in
  install)
    proxmox-auto-install-assistant validate-answer /answer.toml
    proxmox-auto-install-assistant prepare-iso /source.iso --fetch-from iso --answer-file /answer.toml --output /disks/install.iso
    rm -f "$base" "$work"
    qemu-img create -q -f qcow2 "$base" 40G
    start -drive "file=$base,if=virtio,format=qcow2,cache=unsafe,discard=unmap" -cdrom /disks/install.iso -boot d -no-reboot
    ;;
  prepare)
    export DHCP_START=10.0.2.50
    rm -f /disks/install.iso
    start -drive "file=$base,if=virtio,format=qcow2,cache=unsafe,discard=unmap"
    ;;
  run)
    export DHCP_START=10.0.2.50
    [ -e "$work" ] || qemu-img create -q -f qcow2 -b "$base" -F qcow2 "$work"
    start -drive "file=$work,if=virtio,format=qcow2,cache=unsafe,discard=unmap"
    ;;
esac
