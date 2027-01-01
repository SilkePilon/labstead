import type { Draft, Item } from '@labstead/sdk';
import type { device, light, powerMeter, sensor, update } from '@labstead/sdk/kinds';
import { pathForNew, readNew } from './new.ts';
import { pathForOld, readOld, versionOf } from './old.ts';
import { placesOf, type ShellyLab } from './options.ts';
import { ask, callOf } from './request.ts';
import type { Identity, Reading, Values, Wanted } from './shapes.ts';

interface Known {
  place: string;
  id: string;
  name: string;
  isNew: boolean;
  model?: string;
  version?: string;
  setup: Values;
  readAt: number;
}
export interface Lists {
  device: Draft<typeof device>[];
  light: Draft<typeof light>[];
  sensor: Draft<typeof sensor>[];
  powerMeter: Draft<typeof powerMeter>[];
  update: Draft<typeof update>[];
}

const SETUP_AGE = 10 * 60_000;
const known = new Map<string, Known>();

export async function identify(lab: ShellyLab, place: string): Promise<Known> {
  const before = known.get(place);
  if (before && Date.now() - before.readAt < SETUP_AGE) return before;
  const identity = await ask<Identity>(lab, place, '/shelly');
  const isNew = (identity.gen ?? 1) > 1;
  const setup = await ask<Values>(lab, place, isNew ? callOf('Shelly.GetConfig') : '/settings');
  const id = identity.mac.toLowerCase();
  const found: Known = {
    place,
    id,
    name: identity.name || setup.sys?.device?.name || setup.name || `Shelly ${id.slice(-6).toUpperCase()}`,
    isNew,
    model: isNew ? (identity.app ?? identity.model) : identity.type,
    version: isNew ? identity.ver : versionOf(identity.fw),
    setup,
    readAt: Date.now(),
  };
  known.set(place, found);
  return found;
}

async function read(lab: ShellyLab, one: Known): Promise<Reading> {
  const status = await ask<Values>(lab, one.place, one.isNew ? callOf('Shelly.GetStatus') : '/status');
  return one.isNew ? readNew(one.name, status, one.setup) : readOld(one.name, status, one.setup);
}

const macOf = (id: string) => id.match(/../g)!.join(':');
const signalOf = (rssi: number | undefined) =>
  rssi === undefined || rssi === 0 ? undefined : Math.max(0, Math.min(100, 2 * (rssi + 100)));
const hostOf = (place: string) => new URL(place).hostname;
const isAddress = (host: string) => /^[\d.]+$/.test(host);

const deviceItem = (place: string, one: Known | undefined, reading: Reading | undefined): Draft<typeof device> => {
  const host = hostOf(place);
  return {
    id: one?.id ?? host,
    name: one?.name ?? host,
    link: place,
    state: reading ? 'online' : 'offline',
    type: 'smart',
    network: reading ? (reading.isCable ? 'cable' : 'wifi') : undefined,
    signal: signalOf(reading?.rssi),
    os: one?.model && `Shelly ${one.model}`,
    version: one?.version,
    macs: one && [macOf(one.id)],
    ips: isAddress(host) ? [host] : undefined,
  };
};

const last = new Map<string, Reading>();

function put(lists: Lists, one: Known, now: Reading | undefined, main: string | undefined): void {
  const reading = now ?? last.get(one.id);
  if (!reading) return;
  const base = { link: one.place };
  const state = now ? ('online' as const) : ('offline' as const);
  for (const { key, ...output } of reading.outputs)
    lists.light.push({ ...base, ...output, id: `${one.id}/${key}`, state, on: now ? output.on : false });
  for (const [place, { key, ...measure }] of reading.measures.entries())
    lists.sensor.push({
      ...base,
      ...measure,
      id: `${one.id}/${key}`,
      name: one.name,
      state,
      battery: place === 0 ? reading.battery : undefined,
    });
  if (!now) return;
  for (const { key, name, power, energy, isMain } of now.meters) {
    const id = `${one.id}/${key}`;
    lists.powerMeter.push({
      ...base,
      id,
      name,
      power: Math.max(0, power),
      energy,
      measures: id === main ? 'total' : 'other',
      within: main && !isMain ? main : undefined,
    });
  }
  const available = now.available && (one.isNew ? now.available : versionOf(now.available));
  if (available && one.version && available !== one.version)
    lists.update.push({
      ...base,
      id: one.id,
      name: one.name,
      state: 'ready',
      type: 'firmware',
      installed: one.version,
      available,
      source: one.model && `Shelly ${one.model}`,
      notesLink: one.isNew
        ? 'https://shelly-api-docs.shelly.cloud/gen2/changelog/'
        : 'https://shelly-api-docs.shelly.cloud/gen1/#changelog',
      needs: ['restart'],
      undo: false,
    });
}

export async function collectDevices(lab: ShellyLab): Promise<Lists> {
  const places = placesOf(lab);
  const faults: unknown[] = [];
  const found = await Promise.all(
    places.map(async (place) => {
      try {
        const one = await identify(lab, place);
        const reading = await read(lab, one);
        last.set(one.id, reading);
        return { place, one, reading };
      } catch (error) {
        faults.push(error);
        return { place, one: known.get(place), reading: undefined };
      }
    }),
  );
  if (faults.length === places.length) throw faults[0];
  const mains = found.flatMap(({ one, reading }) =>
    (reading?.meters ?? []).filter(({ isMain }) => isMain).map(({ key }) => `${one!.id}/${key}`),
  );
  const main = mains.length === 1 ? mains[0] : undefined;
  const lists: Lists = { device: [], light: [], sensor: [], powerMeter: [], update: [] };
  for (const { place, one, reading } of found) {
    lists.device.push(deviceItem(place, one, reading));
    if (one) put(lists, one, reading, main);
  }
  return lists;
}

async function deviceOf(lab: ShellyLab, id: string): Promise<Known> {
  for (const place of placesOf(lab)) {
    const one = known.get(place) ?? (await identify(lab, place).catch(() => undefined));
    if (one?.id === id) return one;
  }
  throw new Error('This device does not answer');
}

export async function setLight(lab: ShellyLab, item: string, wanted: Wanted): Promise<void> {
  const cut = item.indexOf('/');
  const one = await deviceOf(lab, item.slice(0, cut));
  const key = item.slice(cut + 1);
  await ask(lab, one.place, one.isNew ? pathForNew(key, wanted) : pathForOld(key, wanted));
  lab.refresh('devices');
}

const TRIES = 60;
export async function install(lab: ShellyLab, { id }: Item): Promise<void> {
  const one = await deviceOf(lab, id);
  lab.step('Installing…');
  await ask(lab, one.place, one.isNew ? callOf('Shelly.Update', { stage: 'stable' }) : '/ota?update=true');
  for (let turn = 0; turn < TRIES; turn++) {
    await lab.sleep('5s');
    known.delete(one.place);
    const now = await identify(lab, one.place).catch(() => undefined);
    if (now && now.version !== one.version) {
      lab.refresh('devices');
      return;
    }
  }
  throw new Error('The device still runs the old version');
}
