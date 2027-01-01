import type { Item } from '@labstead/sdk';
import type { Unit } from '../apps/unit.ts';
import { look, type Named, type View } from '../collect/look.ts';
import { isMissing } from '../engine/errors.ts';
import type { AnyLab, Inspect } from '../engine/types.ts';

export type Held = Pick<Item, 'id' | 'name' | 'kind' | 'from'>;

export const ownId = (lab: AnyLab, item: Held) =>
  item.from?.find(({ connection }) => connection === lab.connection.id)?.id ?? item.id;

export interface Target {
  name: string;
  main: Unit;
  units: Unit[];
  group: Named;
  view: View;
}

export async function findTarget(lab: AnyLab, item: Held): Promise<Target> {
  const view = await look(lab);
  const id = ownId(lab, item);
  for (const group of view.groups) {
    if (item.kind === 'part') {
      const unit = group.units.find((one) => one.id === id);
      if (unit) return { name: unit.name, main: unit, units: [unit], group, view };
    } else if (group.id === id) return { name: group.name, main: group.main, units: group.units, group, view };
  }
  throw new Error(`${item.name} does not exist anymore`);
}

export const inspectNow = async (lab: AnyLab, id: string): Promise<Inspect | undefined> => {
  try {
    return await lab.get<Inspect>(`/containers/${id}/json`);
  } catch (error) {
    if (isMissing(error)) return undefined;
    throw error;
  }
};
