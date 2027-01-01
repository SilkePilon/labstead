FROM registry.opensuse.org/opensuse/leap:16.0
RUN zypper --non-interactive install --no-recommends systemd openssh-server sudo iproute2 procps gawk && zypper clean -a
RUN useradd -m -s /bin/bash alex && echo "alex ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/alex && chmod 440 /etc/sudoers.d/alex
RUN ssh-keygen -A && systemctl enable sshd && systemctl mask systemd-udevd.service systemd-udevd-kernel.socket systemd-udevd-control.socket systemd-sysctl.service systemd-modules-load.service getty.target
STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]
