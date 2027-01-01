import { readImage } from '../apps/image.ts';
import type { AnyLab } from '../engine/types.ts';
import { prefix } from '../product.ts';

const safe = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'app';

export const previousTag = (name: string) => `${prefix}/previous:${safe(name).slice(0, 120)}`;

export const keepImage = (lab: AnyLab, name: string, id: string): Promise<unknown> =>
  lab.post(`/images/${id}/tag`, undefined, {
    query: { repo: `${prefix}/previous`, tag: safe(name).slice(0, 120) },
    ok: [404],
  });

export async function restoreTag(lab: AnyLab, image: string, id: string): Promise<void> {
  const { registry, repo, tag, digest } = readImage(image);
  if (digest) return;
  await lab.post(`/images/${id}/tag`, undefined, {
    query: { repo: registry === 'docker.io' ? repo : `${registry}/${repo}`, tag: tag ?? 'latest' },
  });
}
