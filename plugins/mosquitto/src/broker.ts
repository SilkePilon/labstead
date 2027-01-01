import { type app, type Draft, HostError, type Lab, type stat } from '@labstead/sdk';

const topics = {
  version: '$SYS/broker/version',
  uptime: '$SYS/broker/uptime',
  clients: '$SYS/broker/clients/connected',
  messages: '$SYS/broker/load/publish/received/1min',
} as const;
type Name = keyof typeof topics;
export type Facts = Partial<Record<Name, string>>;

const names = new Map(Object.entries(topics).map(([name, topic]) => [topic as string, name as Name]));
const PATIENCE = '4s';
const SILENT = 'The broker shares nothing about itself. Let this user read $SYS/#';
const gone = new Set(['refused', 'timeout', 'connect', 'name']);

export async function readFacts(lab: Lab): Promise<Facts> {
  const facts: Facts = {};
  const messages = lab.mqtt.subscribe(Object.values(topics))[Symbol.asyncIterator]();
  const late = lab.sleep(PATIENCE).then(() => undefined);
  try {
    while (Object.keys(facts).length < names.size) {
      const next = await Promise.race([messages.next(), late]);
      if (!next || next.done) break;
      const name = names.get(next.value.topic);
      if (name) facts[name] = next.value.text;
    }
  } finally {
    void messages.return?.();
  }
  if (Object.keys(facts).length === 0) throw new HostError('denied', SILENT);
  return facts;
}

export const versionOf = ({ version }: Facts) => /\d+(\.\d+)+/.exec(version ?? '')?.[0];
const numberIn = (text: string | undefined) => {
  const value = Number.parseFloat(text ?? '');
  return Number.isFinite(value) ? value : undefined;
};

const statOf = (id: string, name: string, order: number, unit: string, value: number | undefined) =>
  value === undefined ? [] : [{ id, name, order, unit, value }];

export const statsOf = (facts: Facts): Draft<typeof stat>[] => [
  ...statOf('clients', 'Connected clients', 1, 'clients', numberIn(facts.clients)),
  ...statOf('messages', 'Messages per minute', 2, 'messages', numberIn(facts.messages)),
];

export function appOf(facts: Facts, address: string): Draft<typeof app> {
  const uptime = numberIn(facts.uptime);
  return {
    id: 'broker',
    name: 'Mosquitto',
    state: 'running',
    version: versionOf(facts),
    since: uptime === undefined ? undefined : Math.round((Date.now() - uptime * 1000) / 60_000) * 60_000,
    addresses: addressesOf(address),
  };
}

const addressesOf = (address: string) => {
  const place = address
    .trim()
    .replace(/^\w+:\/\//, '')
    .replace(/^[^@]*@/, '')
    .replace(/\/.*$/, '');
  return [/:\d+$/.test(place) ? place : `${place}:1883`];
};

export async function collect(lab: Lab): Promise<{ app: Draft<typeof app>; stat?: Draft<typeof stat>[] }> {
  const address = String(lab.config.address);
  try {
    const facts = await readFacts(lab);
    return { app: appOf(facts, address), stat: statsOf(facts) };
  } catch (error) {
    if (!(error instanceof HostError && gone.has(error.code))) throw error;
    return {
      app: { id: 'broker', name: 'Mosquitto', state: 'down', problem: error.message, addresses: addressesOf(address) },
    };
  }
}
