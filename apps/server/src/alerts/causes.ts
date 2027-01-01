import type { Item } from '@labstead/sdk';
import type { Core } from '../core.ts';

const carriers = ['machine', 'platform', 'app'];

export interface Out {
  kind: string;
  item: string;
}

export const createCauses = (core: Core) => {
  const idsOf = (item: Item, kind: string): string[][] => {
    const record = item as unknown as Record<string, unknown>;
    const groups: string[][] = [];
    if (kind === 'machine' && item.machine) groups.push([item.machine]);
    if (kind === 'app' && item.app) groups.push([item.app]);
    for (const [name, field] of Object.entries(core.items.kind(item.kind)?.fields ?? {})) {
      const value = record[name];
      if (field.kind !== kind || !value) continue;
      if (field.type === 'ref') groups.push([value as string]);
      else if (field.type === 'refs' && (value as string[]).length) groups.push(value as string[]);
    }
    return groups;
  };
  return {
    explains<T extends Out>(item: Item, outs: T[]): T | undefined {
      for (const kind of carriers) {
        if (kind === item.kind && kind !== 'machine') continue;
        const broken = new Map(
          outs
            .filter((out) => out.kind === kind && !(kind === item.kind && out.item === item.id))
            .map((out) => [out.item, out]),
        );
        if (!broken.size) continue;
        for (const ids of idsOf(item, kind)) if (ids.every((id) => broken.has(id))) return broken.get(ids[0]!);
      }
      const app = item.kind === 'app' ? item.id : item.app;
      if (!app) return undefined;
      return outs.find((out) => {
        if ([...carriers, 'check'].includes(out.kind) || (out.kind === item.kind && out.item === item.id)) return false;
        const carrier = core.items.one(out.kind, out.item);
        return carrier !== undefined && carrier.app !== app && idsOf(carrier, 'app').some((ids) => ids.includes(app));
      });
    },
  };
};
export type Causes = ReturnType<typeof createCauses>;
