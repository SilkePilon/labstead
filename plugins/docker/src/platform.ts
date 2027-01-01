import type { PlatformInfo } from '@labstead/sdk';

const again = { text: 'Start the container again', copy: 'docker compose up -d' };
const service = 'Add this to the service in the compose file';

export const platformInfo: PlatformInfo = {
  order: 1,
  help: {
    missing: {
      text: 'The Docker socket is not mounted',
      steps: [
        { text: 'Add this line to *volumes* in the compose file', copy: '- /var/run/docker.sock:/var/run/docker.sock' },
        again,
      ],
    },
    denied: {
      text: 'User {user} may not use {socket}, which belongs to group {group}',
      steps: [{ text: service, copy: 'group_add: ["{group}"]' }, again],
    },
    selinux: {
      text: 'SELinux keeps the container away from {socket}',
      steps: [{ text: service, copy: 'security_opt: ["label=disable"]' }, again],
    },
    userns: {
      text: 'User namespaces keep the container away from {socket}',
      steps: [{ text: service, copy: 'userns_mode: host' }, again],
    },
    closed: {
      text: '{socket} does not answer',
      steps: [
        { text: 'Check if Docker runs', copy: 'systemctl status docker' },
        { text: 'For Podman, start its socket', copy: 'systemctl enable --now podman.socket' },
      ],
    },
  },
};
