import type { Connection, Platform } from '@labstead/protocol';
import type { ConnectFields, Item, Lack } from '@labstead/sdk';
import type { Core, Log } from '../../core.ts';
import { messageOf } from '../../problem.ts';
import type { Rules } from '../apps/rules.ts';
import type { Around } from '../around.ts';
import { type Home, numbersOf, partsOf } from './facts.ts';
import { type HelpFacts, helpFor } from './help.ts';
import { bestOf, fillPath, lookAt, type SocketSight } from './sockets.ts';

const MOST_WAIT = 20_000;
const working = new Set<Connection['state']>(['connected', 'connecting']);
const open = new Set<Connection['state']>(['connecting', 'waiting']);
const weight: Record<string, number> = { cluster: 3, virtualization: 2, containers: 1, storage: 0 };
const roleFault = /forbidden|cannot (list|get|watch)|\b403\b|not allow|permission/i;

const addressField = (fields: ConnectFields = {}) =>
  Object.entries(fields).find(([, field]) => field.type === 'address')?.[0];
const providesPlatform = ({ entry }: Rules) => entry.provides.includes('platform') && entry.connect !== null;

interface Needs {
  core: Core;
  log: Log;
  around: Around;
  rules(): Rules[];
  changed(): void;
}
type Trouble = { reason: Lack; facts: HelpFacts };

export const createPlatforms = ({ core, log, around, rules, changed }: Needs) => {
  const checking = new Map<string, 'waiting' | 'checking' | 'done'>();
  const troubles = new Map<string, Trouble>();

  const candidates = () =>
    rules()
      .filter(providesPlatform)
      .sort(
        (a, b) =>
          (a.plugin.platform?.order ?? 50) - (b.plugin.platform?.order ?? 50) ||
          a.entry.name.localeCompare(b.entry.name),
      );
  const connectionsOf = (plugin: string) =>
    core.plugins.connections().filter((one) => one.plugin === plugin && one.state !== 'off');
  const note = (id: string, state: 'waiting' | 'checking' | 'done') => {
    checking.set(id, state);
    changed();
  };

  const settled = (id: string): Promise<Connection | undefined> =>
    new Promise((resolve) => {
      const look = () => core.plugins.connection(id);
      const finish = () => {
        clearTimeout(timer);
        stop();
        resolve(look());
      };
      const check = () => !open.has(look()?.state ?? 'failed') && finish();
      const timer = setTimeout(finish, MOST_WAIT);
      const stop = core.bus.on('connection', () => void check());
      check();
    });
  async function connect({ entry, plugin }: Rules, address: string | undefined): Promise<Connection | undefined> {
    await core.plugins.turn(entry.id, true);
    const own = connectionsOf(entry.id).find(({ of }) => of === undefined);
    const field = addressField(plugin.connect?.fields);
    if (own && !address) return settled(own.id);
    const fields = field && address ? { [field]: address } : {};
    const { id } = await core.plugins.connect({
      ...(own ? { id: own.id } : {}),
      plugin: entry.id,
      fields,
      from: 'found',
    });
    return settled(id);
  }
  const settle = async (one: Rules, address: string | undefined, facts: HelpFacts) => {
    const { id } = one.entry;
    let fault: string | undefined;
    try {
      const connection = await connect(one, address);
      if (connection?.state === 'connected') return void troubles.delete(id);
      fault = connection?.fault;
    } catch (error) {
      fault = messageOf(error);
    }
    log.warn('A platform was found but cannot be used', { plugin: id, fault });
    const reason: Lack = roleFault.test(fault ?? '') ? 'role' : 'closed';
    troubles.set(id, { reason, facts: { ...facts, fault: fault ?? 'No answer' } });
  };

  async function check(one: Rules): Promise<void> {
    const { id } = one.entry;
    if (connectionsOf(id).some(({ state }) => working.has(state))) return void troubles.delete(id);
    const user = { user: around.user };
    if (around.hasCluster && one.finds.some(({ inCluster }) => inCluster)) return settle(one, undefined, user);
    const places = one.finds.flatMap(({ sockets = [] }) => sockets);
    if (places.length === 0) return void troubles.set(id, { reason: 'address', facts: user });
    const known = places.flatMap((place) => fillPath(place) ?? []);
    const remote = known.find((place) => /^(tcp|https?|ssh):\/\//.test(place));
    if (remote) return settle(one, remote, { ...user, socket: remote });
    const sights: SocketSight[] = await Promise.all(known.map((path) => lookAt(path, around)));
    const best = bestOf(sights);
    const facts = {
      ...user,
      socket: best?.path ?? places[0]!,
      ...(best?.group === undefined ? {} : { group: best.group }),
    };
    if (best?.state === 'answers')
      return settle(one, best.path === known[0] ? undefined : `unix://${best.path}`, facts);
    troubles.set(id, { reason: best?.state ?? 'missing', facts });
  }

  return {
    candidates,
    async check(): Promise<void> {
      const list = candidates();
      for (const { entry } of list) checking.set(entry.id, 'waiting');
      changed();
      await Promise.all(
        list.map(async (one) => {
          note(one.entry.id, 'checking');
          await check(one).catch((error) =>
            log.error('A platform could not be checked', { plugin: one.entry.id, error }),
          );
          note(one.entry.id, 'done');
        }),
      );
    },
    read(home: Home, places: Map<string, string>): { platforms: Platform[]; main: string | null } {
      const items = core.items.all('platform') as (Item & { type?: string; version?: string })[];
      const list = candidates().map((one): { platform: Platform; item?: Item & { type?: string } } => {
        const { entry, plugin } = one;
        const own = connectionsOf(entry.id);
        const good = own.find(({ state }) => working.has(state));
        const item = items.find(({ from }) => from.some(({ plugin: id }) => id === entry.id));
        const state = checking.get(entry.id) ?? 'waiting';
        const platform: Platform = {
          id: entry.id,
          name: item?.name ?? entry.name,
          logo: item?.logo ?? entry.logo ?? entry.id,
          plugin: entry.id,
          state: good ? 'found' : state === 'done' ? 'missing' : state,
        };
        const found = places.get(entry.id);
        if (good) {
          platform.connection = good.id;
          const version = item?.version ?? good.version;
          if (version) platform.version = version;
          if (item) platform.numbers = numbersOf(item, home);
        } else if (found) Object.assign(platform, { state: 'found', found });
        else if (state === 'done') {
          const { reason, facts } = troubles.get(entry.id) ?? { reason: 'missing' as const, facts: {} };
          platform.missing = helpFor(reason, plugin.platform, facts);
        }
        return { platform, ...(item ? { item } : {}) };
      });
      const shown = list
        .filter(({ item }) => item)
        .sort((a, b) => (weight[b.item!.type ?? ''] ?? 0) - (weight[a.item!.type ?? ''] ?? 0));
      const [first, ...others] = shown;
      if (first)
        first.platform.parts = partsOf(
          first.item!,
          others.map(({ platform }) => platform),
          home,
        );
      const main = first?.platform ?? list.find(({ platform }) => platform.connection)?.platform;
      return { platforms: list.map(({ platform }) => platform), main: main?.id ?? null };
    },
  };
};
export type Platforms = ReturnType<typeof createPlatforms>;
