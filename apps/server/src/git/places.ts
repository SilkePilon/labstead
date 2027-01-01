import type { part } from '@labstead/sdk';
import type { ChangeEdit, Core } from '../core.ts';
import { imageParts } from './summary.ts';

export interface PartPlace {
  app: string;
  repo: string;
}
export type PartPlaces = Record<string, PartPlace>;

export const placesOf = (core: Core, edits: ChangeEdit[]): PartPlaces =>
  Object.fromEntries(
    edits.flatMap(({ kind, id }) => {
      const found = kind === 'part' ? core.items.one<typeof part>('part', id) : undefined;
      return found?.app && found.image ? [[id, { app: found.app, repo: imageParts(found.image).repo }]] : [];
    }),
  );

export const partAt = (core: Core, { app, repo }: PartPlace) =>
  core.items
    .all<typeof part>('part')
    .filter((one) => one.app === app && one.image && imageParts(one.image).repo === repo)
    .sort(
      (a, b) =>
        Number(b.state === 'running') - Number(a.state === 'running') || (b.startedAt ?? 0) - (a.startedAt ?? 0),
    )[0];

export const renewEdits = (core: Core, edits: ChangeEdit[], places: PartPlaces): ChangeEdit[] =>
  edits.map((edit) => {
    const place = places[edit.id];
    if (edit.kind !== 'part' || !place || core.items.one('part', edit.id)?.app === place.app) return edit;
    const now = partAt(core, place);
    return now ? { ...edit, id: now.id } : edit;
  });
