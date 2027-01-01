import { type Item, type Lab, machine, type update } from '@labstead/sdk';
import { check } from './check.ts';
import { driverOf } from './drivers/index.ts';
import type { Followed } from './follow.ts';
import { keyOf, type Place, type Running, type Wanted, work } from './install.ts';
import { type Busy, type Known, pick, type Scope, setsOf } from './items.ts';
import { Relay } from './output.ts';
import { archNews, findRelease } from './releases.ts';

export interface Settings {
  scope: string;
  refresh: string;
  reboot: boolean;
}
type Reach = Lab<Record<string, never>, never, Settings>;
interface Task {
  busy: Busy;
  tellers: Set<Pick<Lab, 'step' | 'note'>>;
  relay: Relay;
  said: [string, number | undefined][];
  ended: Promise<Followed>;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const AT_ONCE = 2;

export const known = new Map<string, Known>();
const tried = new Map<string, number>();
const tasks = new Map<string, Task>();
let home: Reach | undefined;

export const busyOn = (id: string) => tasks.get(id)?.busy;
const keptKey = (id: string) => `known:${id}`;

export async function load(lab: Pick<Reach, 'keep'>, ids: string[]): Promise<void> {
  for (const id of ids) {
    if (known.has(id)) continue;
    const kept = await lab.keep.get<Known>(keptKey(id));
    if (kept) known.set(id, kept);
  }
}

export async function checkOne(lab: Reach, id: string, refresh: boolean, again = false): Promise<void> {
  const now = Date.now();
  tried.set(id, now);
  const before = known.get(id);
  const checked = await check(lab, id, refresh, again ? undefined : before?.checked.stamp);
  if (!checked) return;
  if (checked === 'same') {
    if (before) known.set(id, { ...before, checkedAt: now });
    return;
  }
  const next: Known = {
    checked,
    checkedAt: now,
    refreshedAt:
      refresh && !Object.values(checked.pending).some(({ unreachable }) => unreachable)
        ? now
        : (before?.refreshedAt ?? now),
    sets: setsOf(checked, before?.sets ?? {}, now),
    release: before?.release,
    news: before?.news,
  };
  if (refresh) {
    const [release, news] = await Promise.allSettled([
      findRelease(lab, checked.system),
      checked.pending.pacman ? archNews(lab) : Promise.resolve(undefined),
    ]);
    if (release.status === 'fulfilled') next.release = release.value;
    if (news.status === 'fulfilled' && news.value) next.news = news.value.slice(0, 20);
  }
  known.set(id, next);
  await lab.keep.set(keptKey(id), next);
  lab.refresh('updates');
}

const refreshEvery = (lab: Reach) => (Number.parseInt(lab.settings.refresh, 10) || 6) * HOUR;

function dueOf(lab: Reach, id: string): 'refresh' | 'look' | undefined {
  const now = Date.now();
  if (tasks.has(id) || now - (tried.get(id) ?? 0) < 20 * MINUTE) return undefined;
  const one = known.get(id);
  if (!one || now - one.refreshedAt > refreshEvery(lab)) return 'refresh';
  return now - one.checkedAt > HOUR ? 'look' : undefined;
}

export const readable = (item: Item<typeof machine>) => item.state !== 'offline' && item.state !== 'stopped';

export async function keepChecking(lab: Reach): Promise<void> {
  home = lab;
  while (!lab.signal.aborted) {
    const machines = (await lab.items(machine, { can: 'run' })).filter(readable).map(({ id }) => id);
    await load(lab, machines);
    for (const id of machines) await resume(lab, id);
    const due = machines.flatMap((id) => {
      const what = dueOf(lab, id);
      return what ? [{ id, refresh: what === 'refresh' }] : [];
    });
    const next = async (): Promise<void> => {
      for (let one = due.shift(); one; one = due.shift()) {
        const { id, refresh } = one;
        await checkOne(lab, id, refresh).catch((error: unknown) => {
          lab.log(`${id}: ${error instanceof Error ? error.message : error}`);
        });
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, next));
    await lab.sleep('15s');
  }
}

async function resume(lab: Reach, id: string): Promise<void> {
  if (tasks.has(id)) return;
  const left = await lab.keep.get<Running>(keyOf(id));
  const driver = left && driverOf(left.driver);
  if (!left || !driver) return;
  begin(lab, { machine: id, driver, work: left.work, reboot: lab.settings.reboot }).ended.catch((error: unknown) => {
    lab.log(`${id}: ${error instanceof Error ? error.message : error}`);
  });
}

function begin(lab: Reach, wanted: Wanted): Task {
  const { machine: id, driver } = wanted;
  const tellers: Task['tellers'] = new Set();
  const said: Task['said'] = [];
  const relay = new Relay(lab, id);
  const busy: Busy = { driver: driver.id, work: wanted.work, startedAt: Date.now() };
  const place: Place = {
    run: lab.run,
    stream: lab.stream,
    signal: lab.signal,
    keep: lab.keep,
    items: lab.items,
    sleep: lab.sleep,
    log: lab.log,
    relay,
    step: (text, done) => {
      if (said.at(-1)?.[0] !== text) said.push([text, done]);
      if (done !== undefined) busy.progress = Math.round(done * 100);
      for (const teller of tellers) teller.step(text, done);
    },
    note: (text) => {
      for (const teller of tellers) teller.note(text);
    },
  };
  const before = known.get(id)?.checked.pending[driver.id]?.packages ?? [];
  const ended = work(place, wanted).then(async (result) => {
    place.step('Checking the versions…');
    await checkOne(lab, id, false, true);
    const left = new Map(
      (known.get(id)?.checked.pending[driver.id]?.packages ?? []).map((one) => [one.name, one.available]),
    );
    const wantedNames = wanted.only ? new Set(wanted.only.map(({ name }) => name)) : undefined;
    const meant = before.filter(({ name }) => !wantedNames || wantedNames.has(name));
    const still = meant.filter(({ name, available }) => left.get(name) === available);
    if (wanted.work === 'install' && meant.length > 0 && still.length === meant.length)
      throw new Error('No package changed');
    if (still.length > 0)
      place.note(
        `Not updated: ${still
          .slice(0, 8)
          .map(({ name }) => name)
          .join(', ')}`,
      );
    return result;
  });
  const task: Task = { busy, tellers, relay, said, ended };
  tasks.set(id, task);
  lab.refresh('updates');
  const clear = () => {
    tasks.delete(id);
    lab.refresh('updates');
  };
  ended.then(clear, clear);
  return task;
}

export async function install(lab: Reach, item: Item<typeof update>, job: 'install' | 'undo'): Promise<void> {
  const source = item.from.find(({ plugin }) => plugin === 'system')?.id ?? item.id;
  const id = item.machine ?? source.slice(0, source.lastIndexOf(':'));
  const driver = driverOf(source.slice(source.lastIndexOf(':') + 1));
  if (!driver) throw new Error('This update is only information. Install it on the machine');
  const worker = home && !home.signal.aborted ? home : lab;
  await load(worker, [id]);
  const pending = known.get(id)?.checked.pending[driver.id];
  const only =
    lab.settings.scope === 'security' && driver.onlySecurity
      ? pick(pending?.packages ?? [], 'security' as Scope, driver)
      : undefined;
  const running = tasks.get(id);
  if (running && running.busy.driver !== driver.id) throw new Error('Another update runs on this machine');
  const task =
    running ??
    begin(worker, { machine: id, driver, work: job, only, download: pending?.download, reboot: lab.settings.reboot });
  for (const [text, done] of task.said) lab.step(text, done);
  task.tellers.add(lab);
  await task.relay.join(lab);
  try {
    await task.ended;
  } finally {
    task.tellers.delete(lab);
    task.relay.leave(lab);
  }
}
