import type { SpaceType } from '@labstead/protocol';
import type { Format } from '../../format';
import type { Folder, Thing } from './use-space';

const played: ReadonlySet<SpaceType> = new Set(['series', 'movies', 'music', 'books']);
const opened: ReadonlySet<SpaceType> = new Set(['photos', 'videos', 'files']);
export function lastUse(format: Format, thing: Thing, type: SpaceType) {
  if (thing.many) return `${format.bytes(thing.bytes / thing.many)} on average`;
  if (thing.live) return played.has(type) ? 'Playing now' : 'In use';
  if (thing.unused && thing.note) return thing.note;
  if (thing.used !== null)
    return `Last ${played.has(type) ? 'played' : opened.has(type) ? 'opened' : 'used'} ${format.past(thing.used)}`;
  return thing.changed ? `Changed ${format.past(thing.changed)}` : undefined;
}
export function whatOf(format: Format, { type, count, at, kids }: Folder) {
  if (count) {
    const number = format.count(count);
    if (type === 'series') return `${number} series`;
    if (type === 'movies') return `${number} ${count === 1 ? 'movie' : 'movies'}`;
    if (type === 'apps' && kids.length) return format.plural(kids.length, 'app');
    return `${number} ${count === 1 ? 'file' : 'files'}`;
  }
  return at.length > 1 ? format.plural(at.length, 'disk') : undefined;
}
export const nameOfThing = (format: Format, thing: Thing) =>
  thing.many && thing.many > 1 && thing.name === 'Smaller items'
    ? `${format.count(thing.many)} smaller items`
    : thing.name;
