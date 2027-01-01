import { type AnyLab, listAll, statusOf } from '../api/client.ts';
import { pathOf, resources } from '../api/resources.ts';
import { gunzipStart } from '../setup/unpack.ts';

export interface KnownRelease {
  space: string;
  name: string;
  chart: string;
  version: string;
  range?: string | undefined;
  icon?: string | undefined;
}

const HEAD = 48 * 1024;
const PACKED = 64 * 1024;
const onlyNames = 'application/json;as=PartialObjectMetadataList;g=meta.k8s.io;v=v1';
const known = new Map<string, KnownRelease>();

export async function readReleases(lab: AnyLab): Promise<KnownRelease[] | undefined> {
  const labels = 'owner=helm,status=deployed';
  const list = await listAll(lab, resources.secrets, { labels, headers: { accept: onlyNames } }).catch((error) => {
    if (statusOf(error) === 403) return undefined;
    throw error;
  });
  if (!list) return undefined;
  const wanted = new Set(list.map(({ metadata }) => metadata.uid));
  for (const id of known.keys()) if (!wanted.has(id)) known.delete(id);
  for (const { metadata } of list) {
    if (known.has(metadata.uid)) continue;
    const space = metadata.namespace ?? '';
    const secret = await lab.get(pathOf(resources.secrets, space, metadata.name)).catch(() => undefined);
    const packed: string = secret?.data?.release ?? '';
    const start = packed ? await gunzipStart(lab, atob(packed.slice(0, PACKED)), HEAD) : '';
    const chart = start.slice(Math.max(0, start.indexOf('"chart":{"metadata":')));
    const end = chart.search(/"(lock|templates)":/);
    const head = end < 0 ? chart : chart.slice(0, end);
    const field = (name: string) => new RegExp(`"${name}":"([^"]+)"`).exec(head)?.[1];
    known.set(metadata.uid, {
      space,
      name: metadata.labels?.name ?? metadata.name,
      chart: field('name') ?? '',
      version: field('version') ?? '',
      icon: field('icon')?.replace(/\\u0026/g, '&'),
      range: field('kubeVersion')
        ?.replace(/\\u003e/g, '>')
        .replace(/\\u003c/g, '<'),
    });
  }
  return [...known.values()];
}
