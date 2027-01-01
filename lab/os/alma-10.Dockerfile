FROM public.ecr.aws/docker/library/almalinux:10.1
RUN dnf install -y --setopt=install_weak_deps=False systemd openssh-server sudo iproute procps-ng dnf-utils && dnf clean all
RUN useradd -m -s /bin/bash alex && echo "alex ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/alex && chmod 440 /etc/sudoers.d/alex
RUN ssh-keygen -A && systemctl enable sshd && systemctl mask systemd-udevd.service systemd-udevd-kernel.socket systemd-udevd-control.socket systemd-sysctl.service systemd-modules-load.service getty.target systemd-resolved.service
STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]
