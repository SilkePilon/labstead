import type { Issue } from '@labstead/protocol';
import type { Item } from '@labstead/sdk';
import type { Alerts, Core, Module } from '../core.ts';
import { Book, keyOf, migrations } from './book.ts';
import { createLinks, LINK_RULE, linkName, SEND_RULE } from './links.ts';
import { createMessages } from './messages.ts';
import { createPush } from './push.ts';
import { DAY, HOUR, MINUTE, SECOND } from './time.ts';
import { isJoined, together } from './together.ts';
import { createWatch } from './watch.ts';

const TICK = 10 * SECOND;
const OUTSIDE = 'issue';

export interface AlertsPart extends Alerts {
  module: Module;
  pushKey(): string;
}

export const createAlerts = (core: Core): AlertsPart => {
  core.db.migrate(migrations);
  const log = core.log('alerts');
  const shownIds = new Set<string>();
  let changed = false;
  let timer: NodeJS.Immediate | undefined;

  const publish = () => {
    timer = undefined;
    changed = false;
    const list = together([...book.open.values()]);
    const ids = new Set(list.map(({ id }) => id));
    const gone = [...shownIds].filter((id) => !ids.has(id));
    shownIds.clear();
    for (const id of ids) shownIds.add(id);
    core.live.put('issues', list, gone);
  };
  const book = new Book(
    core,
    () => {
      changed = true;
      timer ??= setImmediate(publish);
    },
    (mute, id) => core.live.put('mutes', mute ? [mute] : [], mute ? [] : [id]),
  );
  const push = createPush(core);
  const blame = (id: string, fault: string | null) => {
    core.plugins.complain(id, fault);
    const connection = core.plugins.connection(id);
    if (fault === null || !connection) return end(keyOf(SEND_RULE, id), !connection);
    raise(
      {
        ...{ rule: SEND_RULE, kind: 'connection', on: id, tone: 'look', why: fault },
        title: `Messages to ${linkName(core, connection)} are not sent`,
      },
      false,
    );
  };
  const messages = createMessages(core, book, push, blame);
  const raise = (draft: Parameters<Book['raise']>[0], watched: boolean) => {
    const issue = book.raise(draft, watched);
    messages.opened(issue);
    return issue;
  };
  const end = (key: string, quietly: boolean) => {
    const known = book.open.get(key);
    const wasSent = known !== undefined && book.sent.has(known.id);
    const issue = book.end(key);
    if (issue) messages.closed(issue, wasSent, quietly);
  };
  const links = createLinks(core);
  const watch = createWatch(core, { raise: (draft) => raise(draft, true), end }, links.isLost);
  const checkLinks = () =>
    links.check(
      (draft) => void raise(draft, false),
      (id, quietly) => end(keyOf(LINK_RULE, id), quietly),
      [...book.open.values()].flatMap(({ rule, on }) => (rule === LINK_RULE && on ? [on] : [])),
    );

  const outside = (item: Item) => {
    const { level, why, since, mutedUntil } = item as unknown as {
      level: 'look' | 'bad';
      why?: string;
      since: number;
      mutedUntil?: number;
    };
    const muted = mutedUntil !== undefined && mutedUntil > Date.now();
    const draft = { rule: OUTSIDE, kind: OUTSIDE, on: item.id, tone: level, title: item.name, since };
    const issue = book.raise({ ...draft, ...(why && { why }), ...(item.app && { app: item.app }) }, true);
    if (!muted) messages.opened(issue);
  };
  const mayRead = (apps: string[] | null, { app }: Issue) => apps === null || (app !== undefined && apps.includes(app));
  const tick = async () => {
    book.review();
    checkLinks();
    await watch.tick();
    if (watch.settled())
      for (const [key, issue] of book.open)
        if (
          book.watched.has(issue.id) &&
          !watch.has(key) &&
          !(issue.rule === OUTSIDE && core.items.one(OUTSIDE, issue.on!))
        )
          end(key, true);
    await messages.tick();
  };

  const stops: (() => void)[] = [];
  const every = (time: number, run: () => void) => {
    const interval = setInterval(run, time).unref();
    stops.push(() => clearInterval(interval));
  };
  return {
    raise: (issue) => void raise(issue, false),
    clear(rule, on) {
      if (on !== undefined) return end(keyOf(rule, on), false);
      for (const key of [...book.open.keys()]) if (key.startsWith(`${rule}\n`)) end(key, false);
    },
    open: () => together([...book.open.values()]),
    past: (filter) => book.past(filter),
    send: ({ rule, ...message }) => (rule && book.isMuted({ rule }) ? Promise.resolve() : messages.note(message)),
    pushKey: () => push.publicKey,
    module: {
      name: 'alerts',
      start() {
        core.live.source('issues', () => together([...book.open.values()]));
        core.live.source('mutes', () => book.items());
        core.live.filter('mutes', ({ me }, { id }) => {
          const [kind = '', ...rest] = id.split('/');
          const item = core.items.one(kind, rest.join('/'));
          return item ? core.access.sees(me, item) : me.apps === null;
        });
        core.live.shape('issues', ({ me }, issue) => {
          if (!isJoined(issue.rule) || me.apps === null) return mayRead(me.apps, issue) ? issue : null;
          const own = [...book.open.values()].filter((one) => one.rule === issue.rule && mayRead(me.apps, one));
          return together(own)[0] ?? null;
        });
        core.api.handle({
          'alerts.mute': ({ id, until }) => {
            if (id === null) {
              core.settings.save({ alerts: { muted: until } });
              return;
            }
            const issue = [...book.open.values()].find((one) => one.id === id);
            book.mute(issue ? keyOf(issue.rule, issue.on) : isJoined(id) ? keyOf(id) : id, until);
            if (until === null) messages.unmuted();
          },
          'issues.past': ({ days, kind, id, app, limit }, { me }) =>
            book
              .past({ since: Date.now() - days * DAY, kind, on: id, app, limit: me.apps ? 5000 : limit })
              .filter((issue) => mayRead(me.apps, issue) && (!issue.kind || core.access.seesKind(me, issue.kind)))
              .slice(0, limit),
          'alerts.test': ({ channel }, { me }) => messages.test(channel, me.id),
          'push.add': (input, who) => push.add(input, who),
          'push.remove': ({ endpoint }, who) => push.remove(endpoint, who),
        });
        stops.push(
          core.bus.on('items', ({ kind, set, gone }) => {
            if (kind === OUTSIDE) {
              for (const item of set) outside(item);
              for (const id of gone) end(keyOf(OUTSIDE, id), false);
              return;
            }
            for (const item of set) watch.look(item);
            if (gone.length) watch.gone(kind, gone);
          }),
          core.bus.on('plugin', () => watch.again()),
          core.bus.on('connection', ({ connection, gone }) => {
            if (gone) end(keyOf(SEND_RULE, connection.id), true);
            checkLinks();
          }),
          core.bus.on('settings', ({ settings, before }) => {
            if (JSON.stringify([settings.alerts, settings.limits]) === JSON.stringify([before.alerts, before.limits]))
              return;
            book.review();
            if (before.alerts.muted !== settings.alerts.muted) messages.unmuted();
            watch.again();
          }),
        );
        watch.restore(book.open.values());
        watch.again();
        every(TICK, () => void tick().catch((error) => log.error('Issues could not be checked', { error })));
        every(MINUTE, () => {
          watch.restore([...book.open.values()].filter(({ id }) => book.watched.has(id)));
          watch.again(({ slow }) => slow);
        });
        every(6 * HOUR, () => book.clean());
      },
      stop() {
        for (const stop of stops.splice(0)) stop();
        if (timer) clearImmediate(timer);
        if (changed) publish();
      },
    },
  };
};
