import { toText } from '../engine/bytes.ts';
import type { AnyLab, HostConfig } from '../engine/types.ts';
import { withFolders } from './files.ts';

type Mount = NonNullable<HostConfig['Mounts']>[number];

interface DockerConfig {
  auths?: Record<string, unknown>;
  credsStore?: string;
  credHelpers?: Record<string, string>;
}

const isFor = (name: string, registry: string) => {
  const host = name.replace(/^https?:\/\//, '').split('/')[0]!;
  return host === registry || (registry === 'docker.io' && host === 'index.docker.io');
};

export async function findLogin(lab: AnyLab, homes: string[], registry: string): Promise<Mount | undefined> {
  for (const folder of new Set([...homes, '/root'])) {
    const path = `${folder}/.docker/config.json`;
    const text = await withFolders(lab, [{ from: `${folder}/.docker` }], (archive) => archive.read(path)).catch(
      () => undefined,
    );
    if (!text) continue;
    try {
      const { auths = {}, credsStore, credHelpers } = JSON.parse(toText(text)) as DockerConfig;
      if (!credsStore && !credHelpers && Object.keys(auths).some((name) => isFor(name, registry)))
        return { Type: 'bind', Source: path, Target: '/root/.docker/config.json', ReadOnly: true };
    } catch {}
  }
  return undefined;
}
