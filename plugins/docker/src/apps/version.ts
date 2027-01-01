import { readImage } from './image.ts';
import type { Unit } from './unit.ts';

const systems = new Set([
  'ubuntu',
  'debian',
  'alpine',
  'fedora',
  'rockylinux',
  'almalinux',
  'redhat',
  'ubi9',
  'ubi9-minimal',
  'wolfi',
  'photon',
]);
const looksLike = /^v?\d+(\.\d+)*([-_.+]?[a-z0-9]+)*$/i;

const fromLabel = (labels: Record<string, string>) => {
  const packed = /version:-\s*(\S+)/i.exec(labels.build_version ?? '')?.[1];
  if (packed) return packed.replace(/-ls\d+$/, '');
  const base = labels['org.opencontainers.image.ref.name']?.toLowerCase();
  const text = labels['org.opencontainers.image.version'] ?? labels['org.label-schema.version'];
  return text && looksLike.test(text) && !(base && systems.has(base)) ? text : undefined;
};

const fromEnv = (env: Record<string, string>, image: string) => {
  const names = [readImage(image).base, readImage(image).base.split(/[-_]/)[0]!].map((name) =>
    name.toUpperCase().replace(/[^A-Z0-9]/g, '_'),
  );
  const found = names.flatMap((name) => [env[`${name}_VERSION`], env[`${name}_SERVER_VERSION`]]).find(Boolean);
  return found && looksLike.test(found) ? found : undefined;
};

const pinned = /^v?\d+\.\d+/;

export function readVersion({ image, labels, env }: Pick<Unit, 'image' | 'labels' | 'env'>): string | undefined {
  const { tag = 'latest' } = readImage(image);
  if (pinned.test(tag)) return tag;
  const found = fromLabel(labels) ?? fromEnv(env, image);
  if (found && (!/^v?\d+$/.test(tag) || found.replace(/^v/, '').startsWith(tag.replace(/^v/, '')))) return found;
  return tag;
}
