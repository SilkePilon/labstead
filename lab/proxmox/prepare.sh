set -e
export DEBIAN_FRONTEND=noninteractive LC_ALL=C
rm -f /etc/apt/sources.list.d/pve-enterprise.sources /etc/apt/sources.list.d/ceph.sources
cat > /etc/apt/sources.list.d/proxmox.sources <<'SOURCES'
Types: deb
URIs: http://download.proxmox.com/debian/pve
Suites: trixie
Components: pve-no-subscription
Signed-By: /usr/share/keyrings/proxmox-archive-keyring.gpg
SOURCES
apt-get update -qq
systemctl disable -q --now pve-ha-lrm pve-ha-crm corosync 2>/dev/null || true

pveam update >/dev/null
alpine=$(pveam available --section system | awk '/alpine-3.*amd64/{print $2}' | sort -V | tail -1)
debian=$(pveam available --section system | awk '/debian-13.*amd64/{print $2}' | sort -V | tail -1)
pveam download local "$alpine" >/dev/null
pveam download local "$debian" >/dev/null

pct create 200 "local:vztmpl/$alpine" --hostname dns --memory 128 --swap 0 --cores 1 --rootfs local-lvm:1 --net0 name=eth0,bridge=vmbr0,ip=dhcp --unprivileged 1 --onboot 1 --tags network
pct create 201 "local:vztmpl/$debian" --hostname docs --memory 256 --swap 0 --cores 1 --rootfs local-lvm:2 --net0 name=eth0,bridge=vmbr0,ip=dhcp --unprivileged 1 --onboot 0 --tags documents

mkdir -p /var/lib/vz/snippets
pvesm set local --content iso,vztmpl,snippets,import,backup
cat > /var/lib/vz/snippets/agent.yaml <<'USER'
#cloud-config
hostname: media
packages:
  - qemu-guest-agent
runcmd:
  - rc-update add qemu-guest-agent default
  - rc-service qemu-guest-agent start
USER
folder=https://dl-cdn.alpinelinux.org/alpine/latest-stable/releases/cloud
image=$(curl -fsSL "$folder/" | grep -o 'alpine-[0-9.]*-x86_64-cloudinit-r[0-9]*.qcow2' | sort -Vu | tail -1)
[ -n "$image" ]
curl -fsSL -o /root/media.qcow2 "$folder/$image"
qm create 100 --name media --memory 384 --cores 1 --cpu host --net0 virtio,bridge=vmbr0 --scsihw virtio-scsi-pci --agent enabled=1 --ostype l26 --onboot 1 --serial0 socket --tags media
qm set 100 --scsi0 local-lvm:0,import-from=/root/media.qcow2 --ide2 local-lvm:cloudinit --boot order=scsi0 --ipconfig0 ip=dhcp --cicustom user=local:snippets/agent.yaml >/dev/null
rm -f /root/media.qcow2
qm create 101 --name desktop --memory 2048 --cores 2 --net0 virtio,bridge=vmbr0 --scsihw virtio-scsi-pci --scsi0 local-lvm:4 --ostype l26 --onboot 0 --tags desktop
pct start 200
qm start 100
