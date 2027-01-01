import { app, type Lab } from '@labstead/sdk';
import type { Driver, Package } from './driver.ts';
import { type Followed, nothingSeen, type Watching } from './follow.ts';
import { look, startJob, watchJob } from './job.ts';
import { Output, type Relay } from './output.ts';
import { codeOf, isGone, runScript } from './reach.ts';
import lib from './script/lib.sh';

const MINUTE = 60_000;
const LONGEST_JOB = 3 * 60 * MINUTE;
const LONGEST_REBOOT = 20 * MINUTE;

export interface Running {
  job: string;
  driver: string;
  work: 'install' | 'undo';
  startedAt: number;
  boot: string;
  phase: 'working' | 'rebooting';
  apps: string[];
  watching: Watching;
}
export type Place = Pick<Lab, 'run' | 'stream' | 'signal' | 'keep' | 'items' | 'step' | 'note' | 'sleep' | 'log'> & {
  relay: Relay;
};
export const keyOf = (machine: string) => `job:${machine}`;
export const runningOn = (lab: Pick<Lab, 'keep'>, machine: string) => lab.keep.get<Running>(keyOf(machine));

export interface Wanted {
  machine: string;
  driver: Driver;
  work: 'install' | 'undo';
  only?: Package[];
  download?: number;
  reboot: boolean;
}

const gigabytes = (bytes: number) => `${(bytes / 1e9).toFixed(1)} GB`;

async function prepare(lab: Place, { machine, driver, work: kind, download = 0 }: Wanted) {
  lab.step('Checking the machine…');
  const ready = await look(lab, machine, driver);
  if (ready.denied) throw new Error('This needs root rights on the machine');
  if (kind === 'undo') return ready;
  const need = Math.max(driver.type === 'firmware' ? 50e6 : 300e6, download * (driver.type === 'platform' ? 1.5 : 3.5));
  const places = [ready.space['/var'], ready.space['/usr'] ?? ready.space['/']].filter((space) => space !== undefined);
  const free = places.length > 0 ? Math.min(...places) : need;
  if (free < need) throw new Error(`Not enough free space. ${gigabytes(free)} is free, ${gigabytes(need)} is needed`);
  const boot = ready.space['/boot'];
  if (driver.type !== 'firmware' && boot !== undefined && boot !== ready.space['/'] && boot < 60e6)
    throw new Error('Not enough free space in /boot');
  const { battery } = ready;
  if (battery?.status === 'Discharging' && battery.charge < 50) throw new Error('The machine runs on battery');
  return ready;
}

const runningApps = async (lab: Place, machine: string) =>
  (await lab.items(app, { machine })).filter(({ state }) => state === 'running').map(({ id }) => id);

async function follow(lab: Place, machine: string, driver: Driver, running: Running): Promise<Followed> {
  const until = running.startedAt + LONGEST_JOB;
  let shown = '';
  let most = 0;
  const readLine = driver.progress?.();
  let wait = 3000;
  await lab.relay.follow(running.job);
  const output = new Output(driver.words, (batch) => lab.relay.send(batch));
  while (Date.now() < until) {
    const before = running.watching.seen;
    try {
      const ended = await watchJob(
        lab,
        machine,
        running.job,
        readLine,
        running.watching,
        ({ step = 'Installing…', done: now }) => {
          most = Math.max(most, now ?? 0);
          const done = now === undefined ? undefined : Math.round(most);
          const text = `${step} ${done ?? ''}`;
          if (text === shown) return;
          shown = text;
          lab.step(step, done === undefined ? undefined : done / 100);
        },
        output,
      );
      if (ended) return running.watching.result;
    } catch (error) {
      if (!isGone(error) || lab.signal.aborted) throw error;
      lab.log(`${machine}: ${error instanceof Error ? error.message : codeOf(error)}`);
    }
    if (running.watching.seen > before) wait = 3000;
    await lab.sleep(wait);
    wait = Math.min(30_000, wait * 2);
  }
  throw new Error('The installation did not finish within 3 hours');
}

async function waitForBoot(lab: Place, machine: string, running: Running): Promise<void> {
  const until = Date.now() + LONGEST_REBOOT;
  while (Date.now() < until) {
    await lab.sleep('5s');
    try {
      const { boot } = await look(lab, machine);
      if (boot && boot !== running.boot) return;
    } catch (error) {
      if (!isGone(error) && codeOf(error) !== 'login') throw error;
      if (lab.signal.aborted) throw error;
    }
  }
  throw new Error('The machine did not come back within 20 minutes after the reboot');
}

async function reboot(lab: Place, machine: string, running: Running): Promise<void> {
  if (running.phase !== 'rebooting') {
    running.phase = 'rebooting';
    await lab.keep.set(keyOf(machine), running);
    lab.step('Rebooting…');
    await lab.relay.send({ text: `Rebooting ${machine}` });
    await runScript(lab, machine, `${lib}\n(sleep 2; root reboot) >/dev/null 2>&1 &`, { timeout: '20s' }).catch(
      (error: unknown) => {
        if (!isGone(error)) throw error;
      },
    );
  }
  lab.step('Waiting for the machine…');
  const since = Date.now();
  await waitForBoot(lab, machine, running);
  await lab.relay.send({ text: `${machine} is back after ${Math.round((Date.now() - since) / 1000)} s` });
  if (running.apps.length === 0) return;
  lab.step('Waiting for the apps…');
  const until = Date.now() + 10 * MINUTE;
  let missing = running.apps;
  while (missing.length > 0 && Date.now() < until) {
    await lab.sleep('10s');
    const now = new Set(await runningApps(lab, machine));
    missing = running.apps.filter((id) => !now.has(id));
  }
  if (missing.length > 0) lab.note(`Not running after the reboot: ${missing.join(', ')}`);
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function judge(lab: Place, { code, errors, kept, broke }: Followed): void {
  if (kept.length > 0) {
    const names = kept.slice(0, 5).join(', ');
    lab.note(
      `${plural(kept.length, 'configuration file was', 'configuration files were')} kept. New versions: ${names}`,
    );
  }
  if (broke.length > 0) lab.note(`Failed services: ${broke.join(', ')}`);
  if (code === 0) return;
  const reason = errors.find((error) => /No space left|disk full/i.test(error)) ? 'The disk is full' : errors.at(-1);
  if (code === 'lost')
    throw new Error(reason ?? 'The installation was interrupted. The next installation repairs it first');
  throw new Error(reason ?? `The package manager ended with code ${code}`);
}

export async function work(lab: Place, wanted: Wanted, onStart?: (running: Running) => void): Promise<Followed> {
  const { machine, driver } = wanted;
  const key = keyOf(machine);
  let running = await lab.keep.get<Running>(key);
  if (running && running.driver !== driver.id) throw new Error('Another update runs on this machine');
  if (!running) {
    const body = wanted.work === 'undo' ? driver.undo : driver.install;
    if (!body) throw new Error('This cannot be installed from here');
    const ready = await prepare(lab, wanted);
    const id = `${driver.id}-${Date.now().toString(36)}`;
    const job = await startJob(lab, machine, id, { body, driver, ...(wanted.only ? { only: wanted.only } : {}) });
    running = {
      job,
      driver: driver.id,
      work: wanted.work,
      startedAt: Date.now(),
      boot: ready.boot,
      phase: 'working',
      apps: wanted.reboot ? await runningApps(lab, machine) : [],
      watching: nothingSeen(),
    };
    await lab.keep.set(key, running);
  }
  onStart?.(running);
  const { signal } = lab;
  try {
    let result = running.watching.result;
    if (running.phase === 'working') {
      result = await follow(lab, machine, driver, running);
      running.watching.result = result;
      judge(lab, result);
    }
    if (result.reboot && wanted.reboot) await reboot(lab, machine, running);
    else if (result.reboot) lab.note('A reboot is required to finish this update');
    await lab.keep.delete(key);
    await lab.relay.end();
    return result;
  } catch (error) {
    if (!signal.aborted) {
      await lab.keep.delete(key);
      await lab.relay.end();
    }
    throw error;
  }
}
