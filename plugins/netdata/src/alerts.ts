import type { Draft, issue } from '@labstead/sdk';
import { type Any, pageAt } from '../../_media/api.ts';

interface Instance {
  ni: number;
  nm: string;
  ch: string;
  st: string;
  sum?: string;
  info?: string;
  tr_t?: number;
}
const hasGap = /\$\{/;
const words = (name: string) => {
  const text = name.replace(/[_.]+/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
};
const textOf = (text: string | undefined) => (text && !hasGap.test(text) ? text : undefined);

export async function collectAlerts(lab: Any): Promise<{ issue: Draft<typeof issue>[] }> {
  const { nodes = [], alert_instances: found = [] } = await lab.get<{
    nodes?: { ni: number; mg: string }[];
    alert_instances?: Instance[];
  }>('/api/v2/alerts', { query: { options: 'instances,values', status: 'raised' } });
  const ids = new Map(nodes.map(({ ni, mg }) => [ni, mg]));
  return {
    issue: found.flatMap(({ ni, nm, ch, st, sum, info, tr_t: since }) => {
      const machine = ids.get(ni);
      if (!machine || !/^(WARNING|CRITICAL)$/i.test(st)) return [];
      return [
        {
          id: `${machine}/${ch}/${nm}`,
          name: textOf(sum) ?? words(nm),
          why: textOf(info),
          level: /^critical$/i.test(st) ? ('bad' as const) : ('look' as const),
          since: since ? since * 1000 : Date.now(),
          machine,
          link: pageAt(lab, '/'),
        },
      ];
    }),
  };
}
