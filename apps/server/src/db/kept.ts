import { existsSync, readFileSync } from 'node:fs';

const lost = /^(overlay|aufs|fuse-overlayfs|tmpfs|ramfs)$/;
const inContainer = () =>
  existsSync('/.dockerenv') || existsSync('/run/.containerenv') || Boolean(process.env.KUBERNETES_SERVICE_HOST);

export const keptBy = (mounts: string, folder: string): boolean => {
  const found = mounts
    .split('\n')
    .map((line) => {
      const [before = '', after = ''] = line.split(' - ');
      const [, , , root = '', point = ''] = before.split(' ');
      return { root, point: point.replaceAll('\\040', ' '), type: after.split(' ')[0] ?? '' };
    })
    .filter(({ point }) => point && (folder === point || folder.startsWith(point === '/' ? '/' : `${point}/`)))
    .sort((a, b) => b.point.length - a.point.length)[0];
  if (!found) return true;
  return !lost.test(found.type) && !/\/volumes\/[0-9a-f]{64}\/_data|kubernetes\.io~empty-dir/.test(found.root);
};
export const isKept = (folder: string): boolean => {
  if (!inContainer()) return true;
  try {
    return keptBy(readFileSync('/proc/self/mountinfo', 'utf8'), folder);
  } catch {
    return true;
  }
};
export const logCommand = (): string | null => {
  if (process.env.KUBERNETES_SERVICE_HOST) return 'kubectl logs -n labstead deploy/labstead';
  return inContainer() ? 'docker logs labstead' : null;
};
