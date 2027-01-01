import { setTimeout as rest } from 'node:timers/promises';
import type { Finds } from '@labstead/sdk';
import { portsOf, type Spot } from '../apps/places.ts';
import { knock } from '../apps/probe.ts';
import { type Reached, reach } from '../apps/reach.ts';
import type { Rules } from '../apps/rules.ts';
import { inTurn } from '../work.ts';

const AWAKE = [80, 443, 22, 445];
const FEW_PORTS = 4;
const MOST_PORTS = 40;
const KNOCK_MS = 700;
const HOSTS_AT_ONCE = 24;
const MANY_HOSTS = 48;
const PAUSE_MS = 15;

export interface Seen {
  rules: Rules;
  find: Finds;
  host: string;
  reached: Reached;
}
interface Options {
  hosts: string[];
  rules: Rules[];
  signal: AbortSignal;
  progress(done: number): void;
  found(seen: Seen): void;
  knock?: typeof knock;
  reach?: typeof reach;
}

export async function sweep({
  hosts,
  rules,
  signal,
  progress,
  found,
  knock: touch = knock,
  reach: look = reach,
}: Options): Promise<void> {
  const wanted = rules
    .filter(({ plugin }) => (plugin.connect?.via ?? 'http') === 'http')
    .flatMap((one) =>
      one.finds
        .filter(({ probe }) => probe)
        .flatMap((find) => portsOf(find).map((port) => ({ rules: one, find, port }))),
    )
    .sort((a, b) => Number(Boolean(b.rules.plugin.platform)) - Number(Boolean(a.rules.plugin.platform)));
  const ports = [...new Set(wanted.map(({ port }) => port))].slice(0, MOST_PORTS);
  const isOpen = async (host: string, port: number) => (await touch(host, port, KNOCK_MS, signal)) === 'open';
  const check = async (host: string, port: number) => {
    if (signal.aborted || !(await isOpen(host, port))) return;
    for (const { rules: one, find } of wanted.filter((rule) => rule.port === port)) {
      const spot: Spot = { way: 'port', host, port, secure: find.https ?? null };
      const reached = await look([spot], find, 'http');
      if (reached) return found({ rules: one, find, host, reached });
    }
  };
  let done = 0;
  if (ports.length <= FEW_PORTS)
    return void (await inTurn(hosts, MANY_HOSTS, async (host) => {
      await Promise.all(ports.map((port) => check(host, port)));
      progress(++done / hosts.length);
    }));

  const awake: string[] = [];
  await inTurn(hosts, HOSTS_AT_ONCE, async (host) => {
    if (signal.aborted) return;
    const answers = await Promise.all(AWAKE.map((port) => touch(host, port, KNOCK_MS, signal)));
    if (answers.some((answer) => answer !== 'silent')) awake.push(host);
    progress((++done / hosts.length) * 0.5);
  });
  done = 0;
  await inTurn(awake, 4, async (host) => {
    for (const port of ports) {
      await check(host, port);
      await rest(PAUSE_MS);
    }
    progress(0.5 + (++done / awake.length) * 0.5);
  });
}
