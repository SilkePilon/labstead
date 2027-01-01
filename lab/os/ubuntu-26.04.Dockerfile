FROM public.ecr.aws/docker/library/ubuntu:resolute-20260627
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends systemd systemd-sysv dbus openssh-server sudo ca-certificates curl iproute2 procps && apt-get clean && rm -f /etc/apt/apt.conf.d/docker-* /usr/sbin/policy-rc.d
RUN useradd -m -s /bin/bash alex && echo "alex ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/alex && chmod 440 /etc/sudoers.d/alex
RUN systemctl enable ssh && systemctl mask systemd-udevd.service systemd-udevd-kernel.socket systemd-udevd-control.socket systemd-sysctl.service systemd-modules-load.service getty.target systemd-resolved.service systemd-networkd.service systemd-networkd-wait-online.service
STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]
