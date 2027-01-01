import { linesBetween } from './logs.ts';
import { machineDisk } from './machines.ts';
import { savedText } from './settings.ts';
import { clockText, HOUR } from './time.ts';
import { fileOf } from './versions.ts';
import { GB, type World } from './world.ts';

const osRelease = (name: string, version: string) =>
  [
    `PRETTY_NAME="${name} ${version}"`,
    `NAME="${name}"`,
    `VERSION_ID="${version.split('.')[0]}"`,
    `ID=${name.toLowerCase().split(' ')[0]}`,
    '',
  ].join('\n');

const written = (world: World, machine: string) =>
  Object.fromEntries(world.store.list<string>(`written:${machine}:`).map(([path, { value }]) => [path, value]));

export function filesOn(world: World, machine: string): Record<string, () => string> {
  const spec = world.machine(machine);
  const place = world.isCluster ? '/home/alex/cluster/' : '';
  const here =
    world.isCluster || world.home.platform.machines[0] === machine
      ? world.apps
      : world.apps.filter((app) => app.machines.includes(machine));
  const files: Record<string, () => string> = {
    '/etc/hostname': () => `${spec.id}\n`,
    '/etc/os-release': () => osRelease(spec.os, spec.osVersion),
    '/etc/fstab': () =>
      [
        'UUID=demo-root / ext4 defaults 0 1',
        ...(world.isCluster ? [] : ['nas:/volume1/media /mnt/nas/media nfs defaults,_netdev 0 0']),
        '',
      ].join('\n'),
    '/home/alex/notes.txt': () => 'Check the disk of the NAS in spring.\nLabel the cables in the rack.\n',
    '/var/log/syslog': () =>
      linesBetween(world, here.slice(0, 6), world.time - 2 * HOUR, world.time, { lines: 80 })
        .map(({ time, from, text }) => `${clockText(time!)} ${spec.id} ${from}: ${text}`)
        .join('\n'),
    ...Object.fromEntries(here.map((app) => [`${place}${fileOf(world, app)}`, () => savedText(world, app)])),
  };
  return {
    ...files,
    ...Object.fromEntries(Object.entries(written(world, machine)).map(([path, text]) => [path, () => text])),
  };
}

export function listFolder(files: Record<string, unknown>, folder: string): string[] | undefined {
  const start = folder === '/' ? '/' : `${folder}/`;
  const names = new Set(
    Object.keys(files)
      .filter((path) => path.startsWith(start))
      .map((path) => path.slice(start.length).split('/')[0]!),
  );
  return names.size > 0 ? [...names].sort() : undefined;
}

export const machineFolder = (world: World, app: string) =>
  (world.isCluster ? '/home/alex/cluster/' : '') + fileOf(world, world.app(app));
export const diskLine = (world: World, machine: string) => {
  const spec = world.machine(machine);
  const used = machineDisk(spec, world.time) / GB;
  return {
    name: spec.disks[0]!.path,
    size: spec.disk,
    used: Math.round(used),
    free: Math.round(spec.disk - used),
    part: Math.round((used / spec.disk) * 100),
  };
};
