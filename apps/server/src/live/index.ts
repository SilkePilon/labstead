import { randomUUID } from 'node:crypto';
import type { Collections } from '@labstead/protocol';
import type { Item } from '@labstead/sdk';
import type { Core, Live, Module, Who } from '../core.ts';
import { Problem } from '../problem.ts';
import { type Client, createClient, type Packed } from './client.ts';
import { addSight } from './sight.ts';

type Entry = { id: string };
type View = (who: Who, entry: Entry) => Entry | null;
const BEAT = 20_000;
const MOST_CLIENTS = 200;
const MOST_TOPICS = 120;

export interface OwnLive extends Live {
  open(who: Who, request: Request, topics: string[]): Client;
  change(client: string, who: Who, add: string[], drop: string[]): void;
  drop(account: string, except?: string): void;
  close(): void;
  module: Module;
}

export const createLive = (core: Core): OwnLive => {
  const log = core.log('live');
  const clients = new Map<string, Client>();
  const readers = new Map<string, (who: Who) => Entry[]>();
  const pages = new Map<string, (who: Who) => unknown>();
  const docs = new Map<string, string>();
  const views = new Map<string, View[]>();
  let beat: NodeJS.Timeout | null = null;

  const shaped = (topic: string, who: Who, entry: Entry): Entry | null => {
    if (topic.startsWith('items:') && !core.access.sees(who.me, entry as Item)) return null;
    let now: Entry | null = entry;
    for (const view of views.get(topic) ?? []) now = now && view(who, now);
    return now;
  };
  const packer = () => {
    const texts = new Map<Entry, string>();
    return (entry: Entry) => {
      const known = texts.get(entry);
      if (known !== undefined) return known;
      const text = JSON.stringify(entry);
      texts.set(entry, text);
      return text;
    };
  };
  const whole = (client: Client, topic: string) => {
    const page = pages.get(topic);
    if (page) {
      client.topics.set(topic, client.topics.get(topic) ?? new Set());
      return client.doc(topic, JSON.stringify(page(client.who)) ?? 'null');
    }
    const known = new Set<string>();
    client.topics.set(topic, known);
    const doc = docs.get(topic);
    if (doc !== undefined) return client.doc(topic, doc);
    const read = readers.get(topic);
    if (!read) return;
    const entries: Packed[] = [];
    for (const entry of read(client.who)) {
      const seen = shaped(topic, client.who, entry);
      if (!seen) continue;
      known.add(seen.id);
      entries.push({ id: seen.id, text: JSON.stringify(seen) });
    }
    client.list(topic, entries, true);
  };
  const attempt = (client: Client, topic: string, work: () => void) => {
    try {
      work();
    } catch (error) {
      log.error('A topic could not be read', { topic, error });
      client.topics.delete(topic);
    }
  };
  const each = (topic: string, work: (client: Client) => void, account?: string) => {
    for (const client of [...clients.values()]) {
      if (client.topics.has(topic) && (!account || client.who.me.id === account))
        attempt(client, topic, () => work(client));
    }
  };
  const check = async () => {
    for (const client of [...clients.values()]) {
      const who = await core.api.who(client.request).catch(() => null);
      if (who?.me.id !== client.who.me.id) client.close();
      else client.beat();
    }
  };

  const live: OwnLive = {
    put<T extends keyof Collections & string>(topic: T, entries: Collections[T][], gone: string[] = []) {
      const pack = packer();
      each(topic, (client) => {
        const known = client.topics.get(topic)!;
        const out: Packed[] = [];
        for (const id of gone) if (known.delete(id)) out.push({ id, text: null });
        for (const entry of entries) {
          const seen = shaped(topic, client.who, entry);
          if (seen) {
            known.add(seen.id);
            out.push({ id: seen.id, text: seen === entry ? pack(entry) : JSON.stringify(seen) });
          } else if (known.delete(entry.id)) out.push({ id: entry.id, text: null });
        }
        client.list(topic, out, false);
      });
    },
    doc(topic, doc) {
      if (pages.has(topic)) return live.again(topic);
      const text = JSON.stringify(doc);
      docs.set(topic, text);
      each(topic, (client) => client.doc(topic, text));
    },
    source(topic, read) {
      readers.set(topic, read);
    },
    page(topic, read) {
      pages.set(topic, read);
    },
    filter(topic, sees) {
      views.set(topic, [...(views.get(topic) ?? []), (who, entry) => (sees(who, entry) ? entry : null)]);
    },
    shape(topic, view) {
      views.set(topic, [...(views.get(topic) ?? []), view as unknown as View]);
    },
    again(topic, account) {
      each(topic, (client) => whole(client, topic), account);
    },
    open(who, request, topics) {
      if (clients.size >= MOST_CLIENTS)
        throw new Problem(503, 'busy', 'Too many open pages. Close some tabs and try again');
      const id = randomUUID();
      const client = createClient(id, core.config.build, who, request, () => clients.delete(id));
      clients.set(id, client);
      live.change(id, who, topics, []);
      return client;
    },
    change(id, who, add, drop) {
      const client = clients.get(id);
      if (!client || client.who.me.id !== who.me.id || client.who.session !== who.session)
        throw new Problem(404, 'client', 'This connection is closed. Connect again');
      for (const topic of drop) {
        client.topics.delete(topic);
        client.forget(topic);
      }
      for (const topic of add) {
        if (client.topics.size >= MOST_TOPICS) throw new Problem(422, 'topics', 'Too many live topics');
        attempt(client, topic, () => whole(client, topic));
      }
    },
    drop(account, except) {
      for (const client of [...clients.values()]) {
        if (client.who.me.id === account && (!except || client.who.session !== except)) client.close();
      }
    },
    close() {
      for (const client of [...clients.values()]) client.close();
    },
    size: () => clients.size,
    read(topic, who) {
      const page = pages.get(topic);
      if (page) return page(who);
      const doc = docs.get(topic);
      if (doc !== undefined) return JSON.parse(doc);
      const read = readers.get(topic);
      if (!read) throw new Problem(404, 'topic', `There is no list called ${topic}`);
      return read(who).flatMap((entry) => shaped(topic, who, entry) ?? []);
    },
    module: {
      name: 'live',
      start() {
        core.bus.on('access', ({ account, gone }) => {
          if (gone) return live.drop(account);
          const me = core.access.me(account);
          if (!me) return live.drop(account);
          for (const client of clients.values()) {
            if (client.who.me.id !== account) continue;
            client.who = { ...client.who, me };
            for (const topic of [...client.topics.keys()]) attempt(client, topic, () => whole(client, topic));
          }
        });
        beat = setInterval(() => void check(), BEAT);
      },
      stop() {
        if (beat) clearInterval(beat);
        live.close();
      },
    },
  };
  addSight(core, live);
  live.page('me', (who) => who.me);
  live.page('settings', () => core.settings.get());
  core.bus.on('settings', ({ settings }) => {
    live.doc('settings', settings);
    for (const account of new Set([...clients.values()].map((client) => client.who.me.id))) live.again('me', account);
  });
  return live;
};
