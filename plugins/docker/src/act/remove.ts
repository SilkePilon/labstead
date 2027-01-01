import { systemdUnit } from '../apps/labels.ts';
import { forgetDisk, readDisk } from '../collect/disk.ts';
import { look } from '../collect/look.ts';
import { findLeftovers } from '../collect/volumes.ts';
import { explain } from '../engine/errors.ts';
import { each } from '../engine/pool.ts';
import type { AnyLab } from '../engine/types.ts';
import { removeContainer } from '../host/helper.ts';
import { looksAfter } from '../host/site.ts';
import { findTarget, type Held, ownId } from './find.ts';
import { riders } from './order.ts';
import { stopUnit } from './power.ts';

async function removePart(lab: AnyLab, { item }: { item: Held }): Promise<void> {
  const { main, view } = await findTarget(lab, item);
  if (looksAfter(main)) throw new Error(`This site runs in ${main.name}, so it cannot be removed here`);
  const [rider] = riders([main], view.units);
  if (rider) throw new Error(`${rider.name} uses the network of ${main.name}. Remove ${rider.name} first`);
  const unit = systemdUnit(main.labels);
  if (unit) lab.note(`systemd may make the container again, because it belongs to ${unit}`);
  lab.step(`Stopping ${main.name}`, 0);
  if (main.seen.State !== 'exited') await stopUnit(lab, main);
  lab.step(`Removing ${main.name}`, 0.8);
  await removeContainer(lab, main.seen.Id, false).catch((error) => {
    throw explain(error, `Remove ${main.name}`);
  });
}

async function removeVolume(lab: AnyLab, { item }: { item: Held }): Promise<void> {
  const id = ownId(lab, item);
  if (id.startsWith('/')) throw new Error(`${id} is a folder of the machine, not a volume of Docker`);
  const users = await usersOfVolume(lab, id);
  if (users.length > 0) throw new Error(`${users.join(', ')} ${users.length > 1 ? 'use' : 'uses'} this volume`);
  await deleteVolume(lab, id);
  forgetDisk();
}

async function usersOfVolume(lab: AnyLab, name: string) {
  const view = await look(lab);
  const users = view.units.filter(({ details, seen }) =>
    (details?.Mounts ?? seen.Mounts ?? []).some(({ Name }) => Name === name),
  );
  return users.map((unit) => unit.name);
}

const deleteVolume = (lab: AnyLab, name: string) =>
  lab.delete(`/volumes/${encodeURIComponent(name)}`, { ok: [404], timeout: '2m' }).catch((error) => {
    throw explain(error, `Delete ${name}`);
  });

async function removeUnused(lab: AnyLab, { item }: { item: Held }): Promise<void> {
  const id = ownId(lab, item);
  forgetDisk();
  const [disk, view] = await Promise.all([readDisk(lab), look(lab)]);
  const { images, built, containers, nameless, named } = findLeftovers(disk, view);
  const failed: string[] = [];
  const all = async (names: string[], run: (name: string) => Promise<unknown>) => {
    let done = 0;
    await each(
      names,
      async (name) => {
        await run(name).catch((error) => failed.push(error instanceof Error ? error.message : String(error)));
        lab.step(`Deleted ${++done} of ${names.length}`, done / names.length);
      },
      4,
    );
  };
  const removeImage = (name: string) =>
    lab.delete(`/images/${name}`, { query: { force: true }, ok: [404], timeout: '5m' }).catch((error) => {
      throw explain(error, name);
    });
  if (id === 'images')
    await all(
      images.map(({ Id }) => Id),
      removeImage,
    );
  else if (id === 'built-images')
    await all(
      built.map(({ Id }) => Id),
      removeImage,
    );
  else if (id === 'containers')
    await all(
      containers.map(({ Id }) => Id),
      (name) => removeContainer(lab, name),
    );
  else if (id === 'unnamed-volumes')
    await all(
      nameless.map(({ Name }) => Name),
      (name) => deleteVolume(lab, name),
    );
  else if (id === 'build-cache') await lab.post('/build/prune', undefined, { query: { all: true }, timeout: '20m' });
  else if (id.startsWith('volume:')) {
    const volume = named.find(({ Name }) => `volume:${Name}` === id);
    if (!volume) throw new Error('A container uses this volume again, or it is already gone');
    await deleteVolume(lab, volume.Name);
  } else throw new Error(`${item.name} does not exist anymore`);
  forgetDisk();
  lab.refresh('unused');
  lab.refresh('volumes');
  if (failed.length > 0) throw new Error(`${failed.length} could not be deleted. ${failed[0]}`);
}

export function remove(lab: AnyLab, { item }: { item: Held }): Promise<void> {
  if (item.kind === 'part') return removePart(lab, { item });
  return item.kind === 'volume' ? removeVolume(lab, { item }) : removeUnused(lab, { item });
}
