import type { Item } from '@labstead/sdk';
import { findTarget } from '../act/find.ts';
import type { AnyLab } from '../engine/types.ts';
import { Archive, lastOf, parentOf, resolvePath, withFolders } from '../host/files.ts';

interface Place {
  item: Item;
  path: string;
}

async function within<T>(
  lab: AnyLab,
  { item, path }: Place,
  write: boolean,
  run: (archive: Archive, path: string) => Promise<T>,
): Promise<T> {
  const full = resolvePath('/', path);
  if (item.kind === 'machine')
    return withFolders(lab, [{ from: parentOf(full), write }], (archive) => run(archive, full));
  const { main } = await findTarget(lab, item);
  return run(new Archive(lab, main.seen.Id), resolvePath(main.details?.Config.WorkingDir || '/', path));
}

export const readFile = (lab: AnyLab, place: Place): Promise<Uint8Array> =>
  within(lab, place, false, async (archive, path) => {
    const data = await archive.read(path);
    if (!data) throw new Error(`There is no file ${lastOf(path)} in ${parentOf(path)}`);
    return data;
  });

export const writeFile = (lab: AnyLab, { data, ...place }: Place & { data: Uint8Array }): Promise<void> =>
  within(lab, place, true, (archive, path) => archive.write(path, data));
