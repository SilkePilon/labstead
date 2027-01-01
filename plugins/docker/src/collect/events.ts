import type { Draft, event } from '@labstead/sdk';
import { isOneOff } from '../apps/labels.ts';
import { isDenied } from '../engine/errors.ts';
import type { AnyLab, Labels, Message } from '../engine/types.ts';
import { composeImage, helperLabel, shellImage } from '../product.ts';
import { machineId } from './ids.ts';
import { forget } from './inspect.ts';
import { owners } from './owners.ts';

type Event = Draft<typeof event>;

export interface Happened {
  at: number;
  id: string;
  name: string;
  action: string;
  code?: number;
  signal?: string;
  again?: boolean;
}

const MOST = 300;
const KEEP_FOR = 30 * 86_400_000;
const containerActions = [
  'start',
  'die',
  'stop',
  'kill',
  'restart',
  'oom',
  'pause',
  'unpause',
  'create',
  'destroy',
  'rename',
  'update',
  'health_status',
];
const filters = JSON.stringify({ type: ['container', 'image'], event: [...containerActions, 'pull'] });

const hidden = (labels: Labels) => helperLabel in labels || isOneOff(labels);

export function readMessage({ Type, Action, status, id, Actor, time, timeNano }: Message): Happened | undefined {
  const action = Action ?? status ?? '';
  const labels = Actor?.Attributes ?? {};
  if (hidden(labels) || /^exec_/.test(action)) return undefined;
  const at = timeNano ? Math.round(timeNano / 1e6) : time * 1000;
  const image = Actor?.ID ?? id ?? '';
  if (Type === 'image' && [composeImage, shellImage].includes(image)) return undefined;
  if (Type === 'image') return { at, id: image, name: image, action: 'pull' };
  const code = labels.exitCode === undefined ? undefined : Number(labels.exitCode);
  return {
    at,
    id: Actor?.ID ?? id ?? '',
    name: labels.name ?? '',
    action: action.replace('health_status: ', ''),
    ...(code === undefined ? {} : { code }),
    ...(labels.signal ? { signal: labels.signal } : {}),
    ...(labels.restarting === 'true' ? { again: true } : {}),
  };
}

const SECOND = 1000;
const reason = (code: number | undefined, oom: boolean) =>
  oom ? 'Out of memory' : code ? `Exit code ${code}` : 'Finished';

interface Made extends Omit<Event, 'id' | 'name'> {
  key: string;
  count: number;
}

function readContainer(list: Happened[]): Made[] {
  const made: Made[] = [];
  let killedAt = 0;
  let oomAt = 0;
  let last: Made | undefined;
  let outage: Made | undefined;
  const add = (one: Omit<Made, 'count'> & { count?: number }) => made.push((last = { ...one, count: 1 }));
  const dropSince = (at: number) => {
    while (made.length > 0 && made.at(-1)!.at >= at && /^(stop|start)$/.test(made.at(-1)!.type)) made.pop();
  };
  for (const { at, action, code, again } of list) {
    const key = `${at}`;
    if (action === 'kill') killedAt = at;
    else if (action === 'oom') oomAt = at;
    else if (action === 'die' && at - killedAt > 120 * SECOND) {
      const crashed = Boolean(code) || at - oomAt < 10 * SECOND;
      const why = reason(code, at - oomAt < 10 * SECOND);
      const before = made.findLast(({ type }) => type === 'crash');
      if (crashed && before?.reason?.startsWith(why) && at - (before.endedAt ?? before.at) < 600 * SECOND) {
        before.count++;
        before.endedAt = at;
        last = before;
      } else add({ key, at, type: crashed ? 'crash' : 'stop', reason: why, level: crashed ? 'look' : 'info' });
      if (again && last) last.endedAt = at;
    } else if (action === 'stop') add({ key, at, type: 'stop', level: 'info' });
    else if (action === 'restart') {
      dropSince(killedAt || at - 60 * SECOND);
      add({ key, at, type: 'restart', level: 'info' });
      killedAt = 0;
    } else if (action === 'start') {
      if (last?.type === 'crash' && at - Math.max(last.at, last.endedAt ?? 0) < 120 * SECOND) last.endedAt = at;
      else if (!(last?.type === 'restart' && at - last.at < SECOND)) add({ key, at, type: 'start', level: 'info' });
      killedAt = 0;
    } else if (action === 'unhealthy')
      add((outage = { key, at, type: 'outage', reason: 'Health check failed', level: 'bad', count: 1 }));
    else if (action === 'healthy' && outage) {
      made.findLast(({ key: one }) => one === outage?.key)!.endedAt ??= at;
      outage = undefined;
    }
  }
  return made;
}

export function toEvents(
  happened: Happened[],
  find: (name: string) => { app: string; name: string; part: string } | undefined,
): Event[] {
  const byName = new Map<string, Happened[]>();
  for (const one of happened) byName.set(one.name, [...(byName.get(one.name) ?? []), one]);
  const events = [...byName].flatMap(([name, list]): Event[] => {
    if (list[0]!.action === 'pull')
      return list.map(({ at }) => ({
        id: `pull-${at}`,
        name,
        at,
        type: 'other',
        reason: 'Image downloaded',
        level: 'info',
        machine: machineId,
      }));
    const owner = find(name);
    return readContainer(list).map(({ key, count, ...rest }) => ({
      id: `${name}-${key}`,
      name: owner?.name ?? name,
      ...rest,
      ...(count > 1 ? { reason: `${rest.reason}, ${count} times` } : {}),
      ...(owner ? { app: owner.app } : {}),
      machine: machineId,
    }));
  });
  return events.sort((a, b) => b.at - a.at).slice(0, 200);
}

let ring: Happened[] | undefined;

const publish = (lab: AnyLab) => lab.publish({ event: toEvents(ring ?? [], (name) => owners.get(name)) });

export async function followEvents(lab: AnyLab): Promise<void> {
  ring ??= (await lab.keep.get<Happened[]>('events')) ?? [];
  const since = Math.max(Date.now() - 86_400_000, ring.at(-1)?.at ?? 0);
  const answer = await lab.fetch('/events', { query: { filters, since: (since / 1000).toFixed(3) } });
  if (!answer.ok) {
    if ([401, 403].includes(answer.status))
      return lab.log('The connection to Docker does not allow events, changes show up later');
    throw new Error(`Docker gives no events (${answer.status})`);
  }
  let savedAt = 0;
  let waiting = false;
  const soon = async () => {
    if (waiting) return;
    waiting = true;
    await lab.sleep(150);
    waiting = false;
    lab.refresh('containers');
    await lab.sleep(50);
    publish(lab);
    if (Date.now() - savedAt < 20_000) return;
    savedAt = Date.now();
    await lab.keep.set('events', ring);
  };
  publish(lab);
  for await (const line of answer.lines()) {
    const text = line.slice(line.indexOf('{')).trim();
    if (!text) continue;
    const message = JSON.parse(text) as Message;
    if (message.Actor?.ID) forget(message.Actor.ID);
    const one = readMessage(message);
    if (!one || ring.some(({ at, id, action }) => at === one.at && id === one.id && action === one.action)) continue;
    ring = [...ring, one].filter(({ at }) => Date.now() - at < KEEP_FOR).slice(-MOST);
    soon().catch((error) => {
      if (!lab.signal.aborted && !isDenied(error)) lab.log(error);
    });
  }
  throw new Error('Docker closed the stream of events');
}
