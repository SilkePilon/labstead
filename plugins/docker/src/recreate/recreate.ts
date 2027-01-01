import type { Setup } from '@labstead/sdk';
import { inspectNow } from '../act/find.ts';
import { riders, startOrder } from '../act/order.ts';
import { stopUnit } from '../act/power.ts';
import { waitUntilUp } from '../act/wait.ts';
import type { Unit } from '../apps/unit.ts';
import { explain, said } from '../engine/errors.ts';
import type { AnyLab, Inspect } from '../engine/types.ts';
import { atLeast, engineVersion, isPodman } from '../engine/version.ts';
import { removeContainer } from '../host/helper.ts';
import { looksAfter } from '../host/site.ts';
import { keepImage } from '../setup/keep.ts';
import { pullAll } from '../setup/pull.ts';
import { imageOf } from '../setup/read.ts';
import { restartNames } from '../setup/words.ts';
import { limitsOf, makeRecipe, type Recipe } from './config.ts';
import { withCommand } from './podman.ts';

const OLD = '-before-change';

export async function updateLive(lab: AnyLab, unit: Unit, wanted: Partial<Setup>): Promise<boolean> {
  const host = unit.details?.HostConfig ?? {};
  const limits = limitsOf(wanted, host);
  if (wanted.memory === null) Object.assign(limits, { Memory: -1, MemorySwap: -1 });
  if (wanted.reserved === null || wanted.cpu === null) return false;
  if (wanted.cpu !== undefined && host.CpuQuota) {
    delete limits.NanoCpus;
    Object.assign(limits, { CpuPeriod: 100_000, CpuQuota: Math.round(wanted.cpu * 100_000) });
  }
  if (limits.CpuQuota === 0) for (const key of ['CpuQuota', 'CpuPeriod'] as const) delete limits[key];
  lab.step(`Changing ${unit.name}`);
  const policy =
    wanted.restart === undefined ? {} : { RestartPolicy: { Name: restartNames[wanted.restart], MaximumRetryCount: 0 } };
  try {
    await lab.post(`/containers/${unit.seen.Id}/update`, { ...limits, ...policy });
  } catch (error) {
    lab.signal.throwIfAborted();
    lab.log(`${unit.name} cannot change while it runs: ${said(error)}`);
    return false;
  }
  const after = await inspectNow(lab, unit.seen.Id);
  return wanted.memory !== null || !after?.HostConfig.Memory || after.HostConfig.Memory < 0;
}

async function complete(lab: AnyLab, details: Inspect): Promise<{ details: Inspect; mac?: string }> {
  const version = await engineVersion(lab);
  if (isPodman(version)) {
    const own = await lab.get(`/v4.0.0/libpod/containers/${details.Id}/json`).catch(() => undefined);
    return withCommand(details, own?.Config?.CreateCommand ?? []);
  }
  const older = atLeast(version, '1.44')
    ? await lab.get<Inspect>(`/v1.43/containers/${details.Id}/json`).catch(() => undefined)
    : details;
  return { details, ...(older?.Config.MacAddress ? { mac: older.Config.MacAddress } : {}) };
}

async function create(lab: AnyLab, name: string, { body, later }: Recipe): Promise<string> {
  const { Id, Warnings } = await lab.post<{ Id: string; Warnings?: string[] | null }>('/containers/create', body, {
    query: { name },
    timeout: '2m',
  });
  lab.print(`Container ${name} Created`);
  for (const warning of Warnings ?? []) {
    if (/deprecated/i.test(warning)) continue;
    lab.note(warning);
    lab.print(warning, 'warn');
  }
  for (const [network, endpoint] of later)
    await lab.post(`/networks/${encodeURIComponent(network)}/connect`, { Container: Id, EndpointConfig: endpoint });
  return Id;
}

const rename = (lab: AnyLab, id: string, name: string) =>
  lab.post(`/containers/${id}/rename`, undefined, { query: { name } });

const followsNew = (unit: Unit, old: Inspect, name: string): Inspect['HostConfig'] =>
  unit.through && old.Id.startsWith(unit.through)
    ? { ...unit.details!.HostConfig, NetworkMode: `container:${name}` }
    : unit.details!.HostConfig;

async function replace(
  lab: AnyLab,
  unit: Unit,
  details: Inspect,
  wanted: Partial<Setup>,
  running: boolean,
): Promise<() => Promise<void>> {
  const { name } = unit;
  const version = await engineVersion(lab);
  const many = atLeast(version, '1.44') && !isPodman(version);
  const [image, { details: full, mac }] = await Promise.all([imageOf(lab, details.Image), complete(lab, details)]);
  const recipe = makeRecipe(full, unit.labels, image, wanted, many, mac);
  const original = makeRecipe(full, unit.labels, image, {}, many, mac);
  const gone = details.HostConfig.AutoRemove === true;
  const spare = `${name}${OLD}`;
  const left = await inspectNow(lab, spare);
  if (left && !left.State.Running) await removeContainer(lab, left.Id, false);
  lab.step(`Stopping ${name}`, 0.5);
  if (running) await stopUnit(lab, unit);
  if (!gone) await rename(lab, details.Id, spare);
  let fresh: string | undefined;
  try {
    lab.step(`Starting ${name}`, 0.7);
    fresh = await create(lab, name, recipe);
    if (running) {
      await lab.post(`/containers/${fresh}/start`, undefined, { timeout: '60s' });
      lab.print(`Container ${name} Started`);
      await waitUntilUp(lab, fresh, name);
    }
  } catch (error) {
    lab.signal.throwIfAborted();
    lab.step('Going back to the old version');
    if (fresh) await removeContainer(lab, fresh, false);
    const back = gone
      ? await create(lab, name, { ...original, body: { ...original.body, Image: details.Image } })
      : details.Id;
    if (!gone) await rename(lab, back, name);
    if (running) {
      await lab.post(`/containers/${back}/start`, undefined, { timeout: '60s' });
      lab.print(`Container ${name} Started`);
    }
    const why = explain(error, name).message;
    throw new Error(`${why}. The old version runs again`, { cause: error });
  }
  return () => (gone ? Promise.resolve() : removeContainer(lab, details.Id, false));
}

export async function recreateUnit(lab: AnyLab, unit: Unit, units: Unit[], wanted: Partial<Setup>): Promise<void> {
  if (looksAfter(unit))
    throw new Error('This site cannot replace its own container. Update it with Compose on the machine');
  const details = await inspectNow(lab, unit.seen.Id);
  if (!details) throw new Error(`${unit.name} does not exist anymore`);
  await keepImage(lab, unit.name, details.Image);
  if (wanted.image !== undefined) await pullAll(lab, [{ image: wanted.image }], units);
  const isOn = ({ seen }: Unit) => seen.State === 'running' || seen.State === 'restarting';
  const clean = [await replace(lab, unit, details, wanted, isOn(unit))];
  for (const rider of startOrder(riders([unit], units))) {
    lab.note(`${rider.name} is made again too, because it uses the network of ${unit.name}`);
    const own = await inspectNow(lab, rider.seen.Id);
    if (own)
      clean.unshift(
        await replace(lab, rider, { ...own, HostConfig: followsNew(rider, details, unit.name) }, {}, isOn(rider)),
      );
  }
  for (const remove of clean) await remove();
  lab.refresh('containers');
}
