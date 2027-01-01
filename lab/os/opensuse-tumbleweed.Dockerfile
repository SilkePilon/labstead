FROM registry.opensuse.org/opensuse/tumbleweed:latest
RUN zypper --non-interactive install --no-recommends systemd openssh-server sudo iproute2 procps gawk && zypper clean -a
RUN zypper --non-interactive addrepo --no-gpgcheck https://download.opensuse.org/history/20261206/tumbleweed/repo/oss/ older && zypper --non-interactive install --oldpackage --no-recommends --from older vim-small git-core ; zypper --non-interactive removerepo older && zypper clean -a
RUN useradd -m -s /bin/bash alex && echo "alex ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/alex && chmod 440 /etc/sudoers.d/alex
RUN ssh-keygen -A && systemctl enable sshd && systemctl mask systemd-udevd.service systemd-udevd-kernel.socket systemd-udevd-control.socket systemd-sysctl.service systemd-modules-load.service getty.target
STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]
