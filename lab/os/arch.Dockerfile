FROM public.ecr.aws/docker/library/archlinux:base-20261108.0.623074
RUN cp /etc/pacman.d/mirrorlist /etc/pacman.d/mirrorlist.current && echo 'Server = https://archive.archlinux.org/repos/2026/11/08/$repo/os/$arch' > /etc/pacman.d/mirrorlist
RUN pacman -Sy --noconfirm --needed openssh sudo iproute2 procps-ng && rm -rf /var/cache/pacman/pkg/* && mv /etc/pacman.d/mirrorlist.current /etc/pacman.d/mirrorlist
RUN useradd -m -s /bin/bash alex && echo "alex ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/alex && chmod 440 /etc/sudoers.d/alex
RUN ssh-keygen -A && systemctl enable sshd && systemctl mask systemd-firstboot.service systemd-udevd.service systemd-udevd-kernel.socket systemd-udevd-control.socket systemd-sysctl.service systemd-modules-load.service getty.target systemd-resolved.service systemd-networkd.service
STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]
