import type { Pending } from '../checks/index.ts';
import { isSupport } from '../engines.ts';

const layers: Record<string, number> = { firmware: 5, packages: 4, platform: 3, appliance: 3 };
export const layerOf = ({ target, type, wanted }: Pending) => {
  if (target.kind === 'site') return 9;
  if (type in layers) return layers[type]!;
  return wanted?.images[0] && isSupport(wanted.images[0].ref) ? 0 : 1;
};

export interface Ranked {
  pending: Pending;
  secure: boolean;
}
export const inOrder = (list: readonly Ranked[]) =>
  [...list].sort(
    (a, b) =>
      layerOf(a.pending) - layerOf(b.pending) ||
      Number(b.secure) - Number(a.secure) ||
      a.pending.target.name.localeCompare(b.pending.target.name),
  );

export const grouped = (
  list: readonly Pending[],
  together: boolean,
  placeOf: (pending: Pending) => string | null = () => '',
) => {
  const groups: Pending[][] = [];
  for (const pending of list) {
    const repo = pending.offer?.repo;
    const group =
      together && repo && placeOf(pending) !== null && pending.type === 'app' && pending.target.kind === 'app'
        ? groups.find(
            ([first]) =>
              first!.offer?.repo === repo &&
              first!.available === pending.available &&
              placeOf(first!) === placeOf(pending) &&
              first!.type === pending.type &&
              first!.target.kind === 'app' &&
              first!.tracked !== pending.tracked,
          )
        : undefined;
    if (group) group.push(pending);
    else groups.push([pending]);
  }
  return groups;
};
