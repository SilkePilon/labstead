import type { Finds } from '@labstead/sdk';
import { portsOf, writeAddress } from '../apps/places.ts';
import { type Rules, viaOf } from '../apps/rules.ts';
import { hearServices } from './listen.ts';
import { hostsOf } from './subnets.ts';
import { sweep } from './sweep.ts';

export interface Spotted {
  rules: Rules;
  find: Finds;
  host: string;
  address: string;
}
export interface Search {
  rules: Rules[];
  nets: string[];
  own: Set<string>;
  signal: AbortSignal;
  progress?(done: number): void;
  found(one: Spotted): void;
}

const nameOf = (service: string) => service.replace(/\.local\.?$/, '').toLowerCase();

async function listen({ rules, found }: Search): Promise<void> {
  const services = [...new Set(rules.flatMap(({ finds }) => finds.flatMap(({ mdns = [] }) => mdns)))];
  if (!services.length) return;
  for (const { service, host, port } of await hearServices(services))
    for (const one of rules)
      for (const find of one.finds) {
        if (!find.mdns?.some((name) => nameOf(name) === service.toLowerCase())) continue;
        const number = port ?? portsOf(find)[0];
        if (!number) continue;
        const spot = { way: 'port', host, port: number, secure: null } as const;
        found({ rules: one, find, host, address: writeAddress(spot, viaOf(one), find.path, find.https) });
      }
}

export async function searchNets(search: Search): Promise<void> {
  const { rules, nets, own, signal, progress = () => {}, found } = search;
  const sweepAll = async () => {
    for (const [index, net] of nets.entries())
      await sweep({
        ...{ hosts: hostsOf(net, own), rules, signal },
        progress: (done) => progress((index + done) / nets.length),
        found: ({ reached: { address }, ...seen }) => found({ ...seen, address }),
      });
  };
  await Promise.all([listen(search), sweepAll()]);
}
