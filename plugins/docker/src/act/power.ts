import { readState } from '../apps/state.ts';
import { keyOf, type Unit } from '../apps/unit.ts';
import { explain } from '../engine/errors.ts';
import type { AnyLab } from '../engine/types.ts';
import { looksAfter } from '../host/site.ts';
import { findTarget, type Held } from './find.ts';
import { riders, startOrder } from './order.ts';
import { whoUsesPort } from './ports.ts';
import { waitUntilUp } from './wait.ts';

const isOn = ({ seen }: Unit) => seen.State === 'running' || seen.State === 'restarting';

const stopTime = ({ details }: Unit) => (details?.Config.StopTimeout ?? 10) + 30;

export async function stopUnit(lab: AnyLab, unit: Unit): Promise<void> {
  try {
    if (unit.seen.State === 'paused') await lab.post(`/containers/${unit.seen.Id}/unpause`, undefined, { ok: [409] });
    await lab.post(`/containers/${unit.seen.Id}/stop`, undefined, { ok: [304], timeout: `${stopTime(unit)}s` });
    lab.print(`Container ${unit.name} Stopped`);
  } catch (error) {
    throw explain(error, `Stop ${unit.name}`, 'CONTAINERS=1 and ALLOW_STOP=1');
  }
}

export async function startUnit(lab: AnyLab, unit: Unit, others: Unit[]): Promise<void> {
  try {
    const action = unit.seen.State === 'paused' ? 'unpause' : 'start';
    await lab.post(`/containers/${unit.seen.Id}/${action}`, undefined, { ok: [304], timeout: '60s' });
    lab.print(`Container ${unit.name} Started`);
  } catch (error) {
    const owner = await whoUsesPort(lab, error, unit, others);
    throw owner
      ? new Error(owner, { cause: error })
      : explain(error, `Start ${unit.name}`, 'CONTAINERS=1 and ALLOW_START=1');
  }
}

const refuseSelf = (units: Unit[], doing: string) => {
  const own = units.find(looksAfter);
  if (own) throw new Error(`This site runs in ${own.name}. ${doing} it in a terminal on the machine`);
};

async function startAll(lab: AnyLab, units: Unit[], all: Unit[], from = 0): Promise<void> {
  const ordered = startOrder(units);
  for (const [index, unit] of ordered.entries()) {
    lab.step(`Starting ${unit.name}`, from + ((1 - from) * index) / ordered.length);
    await startUnit(lab, unit, all);
    const key = keyOf(unit);
    const wanted = ordered
      .slice(index + 1)
      .flatMap(({ place }) => place.needs.filter(({ service }) => service === key));
    if (wanted.length > 0)
      await waitUntilUp(lab, unit.seen.Id, unit.name, { healthy: wanted.some(({ healthy }) => healthy) });
  }
  const last = ordered.at(-1);
  if (last) await waitUntilUp(lab, last.seen.Id, last.name, { healthy: false });
}

async function stopAll(lab: AnyLab, units: Unit[], share = 1): Promise<void> {
  const ordered = startOrder(units)
    .reverse()
    .filter((unit) => isOn(unit) || unit.seen.State === 'paused');
  for (const [index, unit] of ordered.entries()) {
    lab.step(`Stopping ${unit.name}`, (share * index) / ordered.length);
    await stopUnit(lab, unit);
  }
}

export async function start(lab: AnyLab, { item }: { item: Held }): Promise<void> {
  const { units, view } = await findTarget(lab, item);
  const resting = units.filter((unit) => !isOn(unit) && !isDone(unit));
  await startAll(lab, resting.length > 0 ? resting : units, view.units);
}

const isDone = (unit: Unit) =>
  unit.seen.State === 'exited' &&
  unit.details?.State.ExitCode === 0 &&
  !/always|unless/.test(unit.details?.HostConfig.RestartPolicy?.Name ?? '') &&
  unit.helper?.role === 'job';

export async function stop(lab: AnyLab, { item }: { item: Held }): Promise<void> {
  const { units, view } = await findTarget(lab, item);
  refuseSelf(units, 'Stop');
  const lost = riders(units, view.units).filter((unit) => readState(unit).state !== 'stopped');
  await stopAll(lab, units);
  for (const unit of lost)
    lab.note(`${unit.name} uses the network of this container and is offline until it starts again`);
}

export async function restart(lab: AnyLab, { item }: { item: Held }): Promise<void> {
  const { units, main, name, view } = await findTarget(lab, item);
  if (units.some(looksAfter)) {
    lab.step(`Restarting ${name}`);
    await lab.post(`/containers/${main.seen.Id}/restart`, undefined, { timeout: '60s' });
    return;
  }
  const along = riders(units, view.units).filter(isOn);
  const all = [...units.filter((unit) => isOn(unit) || unit === main), ...along];
  for (const unit of along) lab.note(`${unit.name} restarts too, because it uses the network of ${name}`);
  await stopAll(lab, all, 0.4);
  await startAll(lab, all, view.units, 0.4);
}
