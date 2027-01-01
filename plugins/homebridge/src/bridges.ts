import type { app, Draft, update } from '@labstead/sdk';
import { type BridgeLab, pageAt } from './options.ts';

type AppItem = Draft<typeof app>;
type UpdateItem = Draft<typeof update>;
type Standing = 'ok' | 'pending' | 'down' | 'unknown';
interface ChildBridge {
  status: Standing;
  username: string;
  name: string;
  plugin: string;
  manuallyStopped?: boolean;
}
interface Package {
  name: string;
  displayName?: string;
  installedVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  links?: { homepage?: string };
}

export const MAIN = 'homebridge';
const states: Record<Standing, AppItem['state']> = {
  ok: 'running',
  pending: 'starting',
  down: 'down',
  unknown: 'down',
};

export async function collectBridges(lab: BridgeLab): Promise<AppItem[]> {
  const [{ status }, children, version] = await Promise.all([
    lab.get<{ status: Standing }>('/api/status/homebridge'),
    lab.get<ChildBridge[]>('/api/status/homebridge/child-bridges'),
    lab.get<Package>('/api/status/homebridge-version'),
  ]);
  const link = pageAt(lab, '/');
  return [
    {
      id: MAIN,
      name: 'Homebridge',
      logo: 'homebridge',
      link,
      state: states[status] ?? 'down',
      version: version.installedVersion,
      cannot: ['start', 'stop'],
    },
    ...children.map(({ username, name, plugin, status: standing, manuallyStopped }): AppItem => {
      const state = manuallyStopped ? 'stopped' : (states[standing] ?? 'down');
      return {
        id: username,
        name,
        logo: 'homebridge',
        link,
        about: plugin,
        state,
        cannot: state === 'stopped' ? ['stop', 'restart'] : ['start'],
      };
    }),
  ];
}

const levels = ['major', 'minor', 'patch'] as const;
const sizeOf = (from: string, to: string): UpdateItem['size'] => {
  const [old, next] = [from, to].map((version) => version.split(/[.-]/));
  return levels[next!.findIndex((part, index) => part !== old![index])] ?? 'build';
};
const notes = new Map<string, string>();

async function notesOf(lab: BridgeLab, { name, latestVersion }: Package): Promise<string | undefined> {
  const key = `${name} ${latestVersion}`;
  if (!notes.has(key)) {
    const answer = await lab.get<{ notes?: string }>(`/api/plugins/release/${encodeURIComponent(name)}`, { ok: [404] });
    notes.set(key, answer.notes ?? '');
  }
  return notes.get(key) || undefined;
}

export async function collectUpdates(lab: BridgeLab): Promise<UpdateItem[]> {
  const [main, plugins] = await Promise.all([
    lab.get<Package>('/api/status/homebridge-version'),
    lab.get<Package[]>('/api/plugins'),
  ]);
  const open = [main, ...plugins].filter(({ updateAvailable, latestVersion }) => updateAvailable && latestVersion);
  const items: UpdateItem[] = [];
  for (const one of open)
    items.push({
      id: one.name,
      name: one.name === MAIN ? 'Homebridge' : (one.displayName ?? one.name),
      logo: 'homebridge',
      link: pageAt(lab, '/plugins'),
      state: 'ready',
      type: 'app',
      installed: one.installedVersion,
      available: one.latestVersion!,
      size: sizeOf(one.installedVersion, one.latestVersion!),
      source: one.name,
      notes: await notesOf(lab, one),
      notesLink: one.links?.homepage,
      needs: ['restart'],
      affects: [MAIN],
      undo: false,
    });
  return items;
}

export async function power(lab: BridgeLab, id: string, change: 'start' | 'stop' | 'restart'): Promise<void> {
  const target = id === MAIN ? '' : `/${encodeURIComponent(id)}`;
  await lab.put(`/api/server/${change}${target}`);
  await lab.sleep('3s');
  lab.refresh('bridges');
}

const TRIES = 120;
export async function install(lab: BridgeLab, name: string): Promise<void> {
  lab.step('Installing…');
  await lab.post(`/api/plugins/update/${encodeURIComponent(name)}`);
  for (let turn = 0; turn < TRIES; turn++) {
    await lab.sleep('5s');
    const path = name === MAIN ? '/api/status/homebridge-version' : '/api/plugins';
    const found = await lab.get<Package | Package[]>(path).catch(() => undefined);
    const one = [found ?? []].flat().find((entry) => entry.name === name);
    if (one && !one.updateAvailable) {
      lab.refresh();
      return;
    }
  }
  throw new Error('The new version was not installed in 10 minutes. The log of Homebridge tells why');
}
