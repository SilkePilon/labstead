import type { AppPlan, Change } from '@labstead/sdk';
import type { AnyLab } from '../engine/types.ts';
import { askHelper } from '../host/helper.ts';
import { imageWithShell } from '../host/images.ts';

export interface NewFolder {
  path: string;
  owner: string;
}

interface Written {
  volumes?: string[];
  environment?: Record<string, string | number>;
}

const isOwner = (text: string) => /^\d+(:\d+)?$/.test(text);

export async function ownedFolders(lab: AnyLab, app: AppPlan, files: Change[]): Promise<NewFolder[]> {
  const main = files.find(({ path }) => /\.ya?ml$/.test(path));
  if (!main) return [];
  const { services } = await lab.yaml.parse<{ services: Record<string, Written> }>(main.after);
  return app.services.flatMap(({ name, owner, user, volumes = [] }) => {
    const wanted = owner ?? user ?? '';
    const { PUID, PGID = PUID } = services[name]?.environment ?? {};
    const ids = wanted || (PUID ? `${PUID}:${PGID}` : '');
    if (!isOwner(ids)) return [];
    const writes = new Set(volumes.filter(({ readOnly }) => !readOnly).map(({ path }) => path));
    return (services[name]?.volumes ?? []).flatMap((line) => {
      const [outside = '', inside = ''] = line.split(':');
      return outside.startsWith('/') && writes.has(inside) && !outside.endsWith('.sock')
        ? [{ path: outside, owner: ids }]
        : [];
    });
  });
}

const script = `while [ $# -gt 1 ]; do
  [ -e "/host$1" ] || { mkdir -p "/host$1" && chown "$2" "/host$1"; } || exit 1
  shift 2
done`;

export async function makeFolders(lab: AnyLab, folders: NewFolder[]): Promise<void> {
  if (folders.length === 0) return;
  const { code, err } = await askHelper(lab, {
    use: 'folders',
    image: await imageWithShell(lab),
    entrypoint: ['sh', '-c', script, 'sh'],
    cmd: folders.flatMap(({ path, owner }) => [path, owner]),
    minutes: 2,
    host: {
      NetworkMode: 'none',
      UsernsMode: 'host',
      SecurityOpt: ['label=disable'],
      Mounts: [{ Type: 'bind', Source: '/', Target: '/host' }],
    },
  });
  if (code !== 0) throw new Error(`The folders could not be made: ${err.trim()}`);
}
