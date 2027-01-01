FROM public.ecr.aws/docker/library/alpine:3.24.0
RUN apk add --no-cache openrc openssh sudo bash shadow
RUN useradd -m -s /bin/bash alex && usermod -p '*' alex && echo "alex ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/alex && chmod 440 /etc/sudoers.d/alex
RUN rc-update add sshd default && sed -i '/^tty/d' /etc/inittab && sed -i 's/^#\?rc_sys=.*/rc_sys="docker"/' /etc/rc.conf && ssh-keygen -A
CMD ["/sbin/init"]
