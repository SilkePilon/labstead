import type { Draft, unused, volume } from '@labstead/sdk';
import { compose } from '../apps/labels.ts';
import { human } from '../apps/names.ts';
import { readTime } from '../apps/state.ts';
import { readRights } from '../engine/rights.ts';
import type { AnyLab, ImageSummary, Volume } from '../engine/types.ts';
import { readContent } from '../host/content.ts';
import { composeImage, shellImage } from '../product.ts';
import { previousTag } from '../setup/keep.ts';
import { type Disk, isNameless, readDisk } from './disk.ts';
import { machineId } from './ids.ts';
import { look, type View } from './look.ts';
import { volumesOf } from './volume-ids.ts';

type Stored = Draft<typeof volume>;
type Waste = Draft<typeof unused>;

const DAY = 86_400_000;

function usersOf({ groups }: View): Map<string, string[]> {
  const users = new Map<string, string[]>();
  for (const { id, units } of groups)
    for (const name of new Set(units.flatMap(volumesOf))) users.set(name, [...(users.get(name) ?? []), id]);
  return users;
}

const isShare = ({ Options }: Volume) =>
  /^(nfs|nfs4|cifs|smb3?|sshfs)$/.test(Options?.type ?? '') || /^(nfs|cifs|smb)/.test(Options?.o ?? '');
const nameOfVolume = ({ Name, Labels }: Volume, apps: Map<string, string>, users: string[]) => {
  if (!isNameless(Name, Labels)) return Name;
  const owner = apps.get(users[0] ?? '');
  return owner ? `${owner} data` : 'Unnamed volume';
};

const vague = /^(data|config|conf|configs|cache|work|db|database|storage|app|files|logs|state|lib)$/i;
function nameOfFolder(path: string): string {
  const parts = path.split('/').filter(Boolean);
  const last = parts.at(-1) ?? path;
  return vague.test(last) && parts.length > 1 ? `${parts.at(-2)} ${last}` : last;
}

export async function collectVolumes(lab: AnyLab): Promise<{ volume: Stored[] }> {
  const rights = await readRights(lab);
  const [view, answer] = await Promise.all([
    look(lab),
    rights.volumes ? lab.get<{ Volumes: Volume[] | null }>('/volumes') : { Volumes: [] },
  ]);
  const users = usersOf(view);
  const names = new Map(view.groups.map(({ id, name }) => [id, name]));
  const volumes = (answer.Volumes ?? []).map((one): Stored => {
    const apps = users.get(one.Name) ?? [];
    return {
      id: one.Name,
      name: nameOfVolume(one, names, apps),
      state: 'healthy',
      type: isShare(one) ? 'share' : 'volume',
      path: one.Options?.device && isShare(one) ? one.Options.device : one.Mountpoint,
      machine: machineId,
      inUse: apps.length > 0,
      ...(apps.length > 0 ? { apps } : {}),
      ...(apps.length === 1 ? { app: apps[0] } : {}),
      cannot: ['expand', 'rebuild', ...(apps.length > 0 || !rights.remove ? ['remove'] : [])],
    };
  });
  const known = new Set(volumes.map(({ id }) => id));
  const folders = [...users].filter(([path]) => !known.has(path) && path.startsWith('/'));
  return {
    volume: [
      ...volumes,
      ...folders.map(
        ([path, apps]): Stored => ({
          id: path,
          name: nameOfFolder(path),
          state: 'healthy',
          type: 'folder',
          path,
          machine: machineId,
          inUse: true,
          apps,
          ...(apps.length === 1 ? { app: apps[0] } : {}),
          cannot: ['expand', 'rebuild', 'remove'],
        }),
      ),
    ],
  };
}

const isUsed = (image: ImageSummary, used: Set<string>) => used.has(image.Id);
const tagsOf = ({ RepoTags }: ImageSummary) => (RepoTags ?? []).filter((tag) => tag !== '<none>:<none>');
const isBuiltHere = (image: ImageSummary) =>
  (image.RepoDigests ?? []).filter((name) => !name.startsWith('<none>')).length === 0;
const isKept = (image: ImageSummary, previous: Set<string>) =>
  tagsOf(image).some((tag) => previous.has(tag) || tag === composeImage || tag === shellImage);
const total = (images: ImageSummary[]) =>
  images.reduce((sum, { Size, SharedSize = 0 }) => sum + Size - Math.max(0, SharedSize), 0);

export interface Leftovers {
  images: ImageSummary[];
  built: ImageSummary[];
  containers: Disk['containers'];
  nameless: Volume[];
  named: Volume[];
}

const randomName = /^[a-z]+_[a-z]+\d?$/;

export function findLeftovers(disk: Disk, view: View): Leftovers {
  const used = new Set(view.list.map(({ ImageID }) => ImageID));
  const previous = new Set(view.units.map(({ name }) => previousTag(name)));
  const free = disk.images.filter((image) => !isUsed(image, used) && !isKept(image, previous));
  const mounted = new Set(
    view.units.flatMap(({ details, seen }) => (details?.Mounts ?? seen.Mounts ?? []).map(({ Name }) => Name)),
  );
  const lost = disk.volumes.filter(({ Name }) => !mounted.has(Name));
  const sizes = new Map(disk.containers.map((one) => [one.Id, one]));
  const containers = view.units
    .filter(({ seen, labels, name, details }) => {
      const ended = readTime(details?.State.FinishedAt);
      const leftover = labels[compose.oneoff] === 'True' || randomName.test(name);
      return (
        leftover &&
        (seen.State === 'exited' || seen.State === 'created') &&
        (ended === undefined || Date.now() - ended > DAY)
      );
    })
    .flatMap(({ seen }) => sizes.get(seen.Id) ?? []);
  return {
    images: free.filter((image) => !isBuiltHere(image)),
    built: free.filter(isBuiltHere),
    containers,
    nameless: lost.filter(({ Name, Labels }) => isNameless(Name, Labels)),
    named: lost.filter(({ Name, Labels }) => !isNameless(Name, Labels)),
  };
}

const sizeOf = ({ UsageData }: Volume) => Math.max(0, UsageData?.Size ?? 0);

async function describe(lab: AnyLab, one: Volume, canRead: boolean): Promise<string> {
  const project = one.Labels?.[compose.project];
  const volumeName = one.Labels?.[compose.volume];
  const content = canRead ? await readContent(lab, one.Name) : undefined;
  const owner = project
    ? `Belonged to ${human(project)}${volumeName ? ` (${volumeName})` : ''}`
    : 'No container uses it';
  return content ? `${owner}, holds ${content}` : owner;
}

export async function collectUnused(lab: AnyLab): Promise<{ unused: Waste[] }> {
  const rights = await readRights(lab);
  const [disk, view] = await Promise.all([readDisk(lab), look(lab)]);
  const { images, built, containers, nameless, named } = findLeftovers(disk, view);
  const cache = disk.cache.filter(({ InUse, Shared }) => !InUse && !Shared);
  const cannot = rights.remove ? {} : { cannot: ['remove'] };
  const base = { machine: machineId, ...cannot };
  const list: Waste[] = [];
  if (images.length > 0)
    list.push({
      id: 'images',
      name: 'Unused images',
      type: 'images',
      size: total(images),
      items: images.length,
      reason: 'Not used by any container',
      returns: true,
      ...base,
    });
  if (built.length > 0)
    list.push({
      id: 'built-images',
      name: 'Unused images built here',
      type: 'images',
      size: total(built),
      items: built.length,
      reason: 'Not used by any container, and in no registry',
      returns: false,
      ...base,
    });
  const cached = cache.reduce((sum, { Size }) => sum + Size, 0);
  if (cached > 0)
    list.push({
      id: 'build-cache',
      name: 'Build cache',
      type: 'cache',
      size: cached,
      items: cache.length,
      reason: 'Made again at the next build',
      returns: true,
      ...base,
    });
  if (containers.length > 0)
    list.push({
      id: 'containers',
      name: 'Stopped one-time containers',
      type: 'other',
      size: containers.reduce((sum, { SizeRw = 0 }) => sum + SizeRw, 0),
      items: containers.length,
      reason: 'Ended more than a day ago',
      returns: false,
      ...base,
    });
  if (nameless.length > 0)
    list.push({
      id: 'unnamed-volumes',
      name: 'Unnamed volumes',
      type: 'volumes',
      size: nameless.reduce((sum, one) => sum + sizeOf(one), 0),
      items: nameless.length,
      reason: 'Left behind by removed containers',
      returns: false,
      ...base,
    });
  for (const one of named)
    list.push({
      id: `volume:${one.Name}`,
      name: `Volume ${one.Name}`,
      type: 'volumes',
      size: sizeOf(one),
      reason: await describe(lab, one, rights.create && rights.files),
      returns: false,
      ...base,
    });
  return { unused: list };
}

export async function collectSizes(lab: AnyLab): Promise<{ volume: Stored[] }> {
  const { volumes } = await readDisk(lab);
  return {
    volume: volumes
      .filter(({ UsageData }) => (UsageData?.Size ?? -1) >= 0)
      .map(({ Name, UsageData }) => ({ id: Name, used: UsageData!.Size }) as Stored),
  };
}
