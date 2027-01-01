import type { Issue } from '@labstead/protocol';
import type { Json, Message, MessagePart } from '@labstead/sdk';
import type { Core } from '../core.ts';
import { messageOf, Problem } from '../problem.ts';
import type { Book } from './book.ts';
import { LINK_RULE, SEND_RULE } from './links.ts';
import type { Push } from './push.ts';
import { durationText, many } from './text.ts';
import { DAY, HOUR, isQuiet, MINUTE, SECOND } from './time.ts';
import { together } from './together.ts';

const COLLECT = 10 * SECOND;
const PACE = MINUTE;
const AGAIN = DAY;
const MOST_LINES = 8;
const MOST_PARTS = 30;
const RETRIES = [30 * SECOND, 3 * MINUTE, 15 * MINUTE, HOUR];
const MOST_RETRIES = 50;

type Ended = Issue & { ended: number };
interface Retry {
  channel: string;
  connection: string;
  message: Message;
  round: number;
  at: number;
}
const tones = ['bad', 'look', 'ok'] as const;

type Blame = (connection: string, fault: string | null) => void;

export const createMessages = (core: Core, book: Book, push: Push, blame: Blame) => {
  const log = core.log('alerts');
  const fresh = new Set<string>();
  const again = new Set<string>();
  let ended: Ended[] = [];
  let notes: Message[] = [];
  let retries: Retry[] = [];
  let waiting = 0;
  let last = 0;
  let busy = false;

  const linkTo = (issue?: Issue) => {
    const place = issue?.opens ?? (issue?.kind && issue.on ? `${issue.kind}/${issue.on}` : 'needs');
    return `${core.config.url ?? ''}/#home/${place}`;
  };
  const openText = (issue: Issue) => issue.why ?? `Started ${durationText(Date.now() - issue.since)} ago`;
  const messagesOf = (issues: Issue[], kind: 'fresh' | 'again'): Message[] =>
    together(issues).map((issue) => ({
      id: issue.id,
      title: issue.title,
      text: kind === 'again' ? `Open for ${durationText(Date.now() - issue.since)}` : openText(issue),
      tone: issue.tone,
      link: linkTo(issue),
    }));
  const backText = ({ rule, kind: kindId, on, title }: Issue) => {
    if (rule === LINK_RULE) return title.replace('is not connected', 'is connected again');
    const kind = kindId ? core.items.kind(kindId) : undefined;
    const item = kind && on ? core.items.one(kind.id, on) : undefined;
    const isState =
      kind?.state &&
      Object.entries(kind.watch ?? {}).some(([id, { field }]) => rule === `${kind.id}.${id}` && field === kind.state);
    if (!item || !isState) return undefined;
    const state = kind.fields[kind.state!]?.states?.[String((item as unknown as Record<string, unknown>)[kind.state!])];
    return state?.tone === 'ok' ? `${item.name} is ${state.label.toLowerCase()} again` : undefined;
  };
  const endedMessage = (issue: Ended): Message => ({
    id: issue.id,
    title: backText(issue) ?? `Resolved: ${issue.title}`,
    text: `Lasted ${durationText(issue.ended - issue.since)}`,
    tone: 'ok',
    link: linkTo(issue),
  });
  const digest = (list: Message[], opened: number, closed: number, still: number): Message => {
    const ordered = [...list].sort((a, b) => tones.indexOf(a.tone) - tones.indexOf(b.tone));
    const lines = ordered
      .slice(0, MOST_LINES)
      .map(({ title, text, tone }) => (tone === 'ok' ? title : `${title}. ${text}`));
    if (ordered.length > MOST_LINES) lines.push(`${ordered.length - MOST_LINES} more`);
    const title = opened
      ? many(opened, 'new issue')
      : closed
        ? `${many(closed, 'issue')} resolved`
        : still === list.length
          ? `${still} issues are still open`
          : many(list.length, 'message');
    const parts = ordered.slice(0, MOST_PARTS).map(
      ({ id, title, text, tone, link }): MessagePart => ({
        ...{ title, text, tone },
        ...(id && { id }),
        ...(link && { link }),
      }),
    );
    return { title, text: lines.join('\n'), tone: ordered[0]!.tone, link: linkTo(), parts };
  };
  const compose = (
    mayRead: (issue: Issue) => boolean,
    batch: { opened: Issue[]; reminded: Issue[]; closed: Ended[]; notes: Message[] },
  ) => {
    const opened = messagesOf(batch.opened.filter(mayRead), 'fresh');
    const closed = batch.closed.filter(mayRead).map(endedMessage);
    const still = messagesOf(batch.reminded.filter(mayRead), 'again');
    const list = [...opened, ...still, ...closed, ...batch.notes];
    return list.length < 2 ? (list[0] ?? null) : digest(list, opened.length, closed.length, still.length);
  };

  const connectionsOf = (channel: string) => {
    const broken = core.plugins
      .connections()
      .filter(({ plugin, state }) => core.plugins.loaded(plugin)?.entry.notifies && !['off', 'waiting'].includes(state))
      .map(({ id, plugin }) => ({ plugin, connection: id }));
    const all = new Map(
      [...core.plugins.providers('notifier'), ...broken].map((provider) => [provider.connection, provider]),
    );
    return [...all.values()].filter(({ plugin, connection }) => channel === plugin || channel === connection);
  };
  const withoutInner = <T extends { link?: string }>({ link, ...rest }: T) =>
    link?.startsWith('/') ? rest : { ...rest, ...(link && { link }) };
  const outside = (message: Message) => ({
    ...withoutInner(message),
    ...(message.parts && { parts: message.parts.map(withoutInner) }),
  });
  const tell = async (connection: string, message: Message) => {
    await core.plugins.call(
      connection,
      ['notifier', 'send'],
      outside(message) as unknown as Json,
      { me: core.access.system('alerts') },
      { timeoutMs: 20_000 },
    );
    blame(connection, null);
  };
  const later = (retry: Omit<Retry, 'at' | 'round'>, round: number, error: unknown) => {
    const wait = RETRIES[round];
    if (wait === undefined) {
      log.warn('A message could not be sent', { channel: retry.channel, error });
      return blame(retry.connection, messageOf(error));
    }
    retries = [...retries, { ...retry, round, at: Date.now() + wait }].slice(-MOST_RETRIES);
  };
  const deliver = async (make: (mayRead: (issue: Issue) => boolean) => Message | null) => {
    await Promise.all(
      core.settings.get().alerts.channels.map(async (channel) => {
        if (channel === 'push') {
          const { faults } = await push.send(make);
          if (faults.length) log.warn('A push message could not be sent', { faults: faults.join('. ') });
          return;
        }
        await Promise.all(
          connectionsOf(channel).map(async ({ connection }) => {
            const message = make(({ rule, on }) => rule !== SEND_RULE || on !== connection);
            if (!message) return;
            if (message.id)
              retries = retries.filter((retry) => retry.connection !== connection || retry.message.id !== message.id);
            await tell(connection, message).catch((error) => later({ channel, connection, message }, 0, error));
          }),
        );
      }),
    );
  };
  const retryDue = async (now: number) => {
    const due = retries.filter(({ at }) => at <= now);
    retries = retries.filter(({ at }) => at > now);
    for (const { round, at: _, ...retry } of due)
      await tell(retry.connection, retry.message).catch((error) => later(retry, round + 1, error));
  };
  const openOf = (ids: Set<string>) => [...book.open.values()].filter(({ id, muted }) => ids.has(id) && !muted);

  const queue = () => {
    waiting ||= Date.now();
  };
  return {
    opened(issue: Issue) {
      if (book.sent.has(issue.id)) return;
      fresh.add(issue.id);
      queue();
    },
    closed(issue: Issue, wasSent: boolean, quietly: boolean) {
      fresh.delete(issue.id);
      again.delete(issue.id);
      if (!wasSent || quietly || issue.muted || issue.ended === null) return;
      ended.push(issue as Ended);
      queue();
    },
    async note(message: Message) {
      if (message.urgent) return deliver(() => message);
      notes.push(message);
      queue();
    },
    async test(channel: string, account: string) {
      const message: Message = {
        title: 'Test message',
        text: `${core.settings.get().name} can send messages to this channel.`,
        tone: 'ok',
        link: linkTo(),
      };
      if (channel === 'push') {
        const { sent, faults } = await push.send(() => message, account);
        if (faults.length) return { ok: false, fault: faults.join('. ') };
        return sent ? { ok: true } : { ok: false, fault: 'Notifications are not enabled on any device' };
      }
      const connections = connectionsOf(channel);
      if (!connections.length) throw new Problem(404, 'channel', 'This channel is not connected');
      try {
        for (const { connection } of connections) await tell(connection, message);
        return { ok: true };
      } catch (error) {
        return { ok: false, fault: messageOf(error) };
      }
    },
    async tick() {
      const now = Date.now();
      const { alerts, units } = core.settings.get();
      if (busy || isQuiet(alerts.quiet, now, units.timeZone)) return;
      for (const issue of book.open.values())
        if (issue.tone === 'bad' && !issue.muted && now - (book.sent.get(issue.id) ?? now) >= AGAIN) {
          again.add(issue.id);
          queue();
        }
      busy = true;
      try {
        await retryDue(now);
        if (!waiting || now - waiting < COLLECT || now - last < PACE) return;
        const batch = { opened: openOf(fresh), reminded: openOf(again), closed: ended, notes };
        ended = [];
        notes = [];
        waiting = 0;
        for (const issue of [...batch.opened, ...batch.reminded]) {
          fresh.delete(issue.id);
          again.delete(issue.id);
          book.markSent(issue, now);
        }
        if (
          !alerts.channels.length ||
          !(batch.opened.length + batch.reminded.length + batch.closed.length + batch.notes.length)
        )
          return;
        last = now;
        await deliver((mayRead) => compose(mayRead, batch));
      } finally {
        busy = false;
      }
    },
    unmuted: () => {
      if (fresh.size) queue();
    },
  };
};
export type Messages = ReturnType<typeof createMessages>;
