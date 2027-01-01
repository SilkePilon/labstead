import type { ActionEntry, PluginEntry } from '@labstead/protocol';
import type { FieldInfo } from '@labstead/sdk';
import { defaultRule } from '@labstead/sdk/manifest';
import type { Core, OwnAction } from '../core.ts';
import { product } from '../product.ts';

export const ownPlugin: Pick<PluginEntry, 'id' | 'name'> = { id: product.id, name: product.name };

export const createOwnActions = (core: Core) => {
  const offered: OwnAction[] = [];
  return {
    offer(actions: OwnAction[]) {
      offered.push(...actions);
    },
    find: (on: string, id: string) => offered.find((one) => one.on === on && one.id === id),
    list: (): ActionEntry[] =>
      offered.flatMap(({ on, id, rule, when }) => {
        const info = core.items.kind(on)?.actions?.[id];
        if (!info) return [];
        const input = info.input as Record<string, FieldInfo> | undefined;
        return [{ ...info, id, on, input, when, rule: rule ?? defaultRule(info.permission) }];
      }),
  };
};
export type OwnActions = ReturnType<typeof createOwnActions>;
