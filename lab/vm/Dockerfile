FROM public.ecr.aws/docker/library/debian:trixie-20261218-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && curl -fsSL -o /usr/share/keyrings/proxmox.gpg https://enterprise.proxmox.com/debian/proxmox-archive-keyring-trixie.gpg
RUN echo "deb [signed-by=/usr/share/keyrings/proxmox.gpg] http://download.proxmox.com/debian/pve trixie pve-no-subscription" > /etc/apt/sources.list.d/proxmox.list
RUN apt-get update && apt-get install -y --no-install-recommends proxmox-auto-install-assistant qemu-system-x86 qemu-utils xorriso && apt-get clean
