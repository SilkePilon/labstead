import { type Draft, stream } from '@labstead/sdk';
import type { Any } from './api.ts';

type Stream = Draft<typeof stream>;
const plain = (text: string | undefined) => text?.trim().toLowerCase() ?? '';
const isSame = (one: string | undefined, other: string | undefined) => one !== undefined && plain(one) === plain(other);

export const createTwins = (mine: string) => {
  let known = new Map<string, string>();
  return async (lab: Any, streams: Stream[]): Promise<Stream[]> => {
    const others = (await lab.items(stream)).filter(
      ({ from, session }) => session && from.some(({ plugin }) => plugin !== mine),
    );
    const found = new Map(streams.flatMap(({ id }) => (known.has(id) ? [[id, known.get(id)!]] : [])));
    const taken = new Set(found.values());
    for (const item of streams) {
      if (found.has(item.id)) continue;
      const same = others.filter(
        ({ session, name, note }) =>
          !taken.has(session!) && isSame(name, item.name) && plain(note) === plain(item.note),
      );
      const twin =
        same.find(({ user, device }) => isSame(user, item.user) && isSame(device, item.device)) ??
        same.find(({ user, device }) => isSame(user, item.user) || isSame(device, item.device));
      if (!twin) continue;
      found.set(item.id, twin.session!);
      taken.add(twin.session!);
    }
    known = found;
    return streams.map((item) => ({ ...item, session: found.get(item.id) }));
  };
};
