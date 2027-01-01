import { isDenied } from '../engine/errors.ts';
import type { AnyLab, ImageSummary, Labels, Summary, Volume } from '../engine/types.ts';
import { atLeast, engineVersion } from '../engine/version.ts';

export interface CacheEntry {
  ID: string;
  Size: number;
  InUse: boolean;
  Shared?: boolean;
  LastUsedAt?: string;
}
interface Items<T> {
  Items?: T[] | null;
}
interface Answer {
  Images?: ImageSummary[] | null;
  Containers?: (Summary & { SizeRw?: number; SizeRootFs?: number })[] | null;
  Volumes?: Volume[] | null;
  BuildCache?: CacheEntry[] | null;
  ImageUsage?: Items<ImageSummary>;
  ContainerUsage?: Items<Summary & { SizeRw?: number }>;
  VolumeUsage?: Items<Volume>;
  BuildCacheUsage?: Items<CacheEntry>;
}
export interface Disk {
  images: ImageSummary[];
  containers: (Summary & { SizeRw?: number; SizeRootFs?: number })[];
  volumes: Volume[];
  cache: CacheEntry[];
}

const asList = <T>(...lists: (T[] | Items<T> | null | undefined)[]): T[] =>
  lists.map((list) => (Array.isArray(list) ? list : list?.Items)).find((list) => list && list.length > 0) ?? [];

let running: Promise<Disk> | undefined;
let kept: { at: number; disk: Disk } | undefined;

async function read(lab: AnyLab): Promise<Disk> {
  const verbose = atLeast(await engineVersion(lab), '1.52') ? { verbose: true } : {};
  const answer = await lab.get<Answer>('/system/df', { query: verbose, timeout: '10m' }).catch((error): Answer => {
    if (isDenied(error)) return {};
    throw error;
  });
  return {
    images: asList(answer.ImageUsage, answer.Images),
    containers: asList(answer.ContainerUsage, answer.Containers),
    volumes: asList(answer.VolumeUsage, answer.Volumes),
    cache: asList(answer.BuildCacheUsage, answer.BuildCache),
  };
}

export async function readDisk(lab: AnyLab, maxAge = 60_000): Promise<Disk> {
  if (kept && Date.now() - kept.at < maxAge) return kept.disk;
  running ??= read(lab).finally(() => {
    running = undefined;
  });
  const disk = await running;
  kept = { at: Date.now(), disk };
  return disk;
}
export const forgetDisk = () => {
  kept = undefined;
};

export const isNameless = (name: string, labels: Labels | null) =>
  /^[0-9a-f]{64}$/.test(name) || 'com.docker.volume.anonymous' in (labels ?? {});
