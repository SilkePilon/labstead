import { type Item, machine, part } from '@labstead/sdk';
import type { Any } from '../_arr/api.ts';

type Place = Pick<Item, 'id' | 'name'> & { app?: string; image?: string; state?: string };

export async function placesOf(lab: Any, image: RegExp): Promise<Place[]> {
  const wanted = String(lab.config.place ?? '').trim();
  const [parts, machines] = (await Promise.all([
    lab.items(part, { can: 'run' }),
    lab.items(machine, { can: 'run' }),
  ])) as [Place[], Place[]];
  const isUp = ({ state }: Place) => state === 'running' || state === 'online';
  if (wanted) {
    const same = ({ id, name }: Place) => [id, name].some((one) => one.toLowerCase() === wanted.toLowerCase());
    const named = [...parts, ...machines].filter((one) => same(one) && isUp(one));
    if (!named.length) throw new Error(`There is no running container or machine called ${wanted}`);
    return named;
  }
  const containers = parts.filter((one) => isUp(one) && image.test(one.image ?? ''));
  const isOwn = ({ app }: Place) => app !== undefined && app === lab.connection.app;
  return [...containers.filter(isOwn), ...containers.filter((one) => !isOwn(one)), ...machines.filter(isUp)];
}
