import { type Draft, HostError, type Item, type update } from '@labstead/sdk';
import { follow } from './follow.ts';
import type { NasLab } from './options.ts';
import { NasError, type Session, use } from './session.ts';
import type { App, Pool, SystemInfo, UpdateStatus } from './shapes.ts';
import { poolState } from './storage.ts';

type UpdateItem = Draft<typeof update>;
interface Summary {
  latest_version: string;
  latest_human_version: string;
  changelog: string | null;
}

const BACK_TRIES = 180;
const SYSTEM = 'system';
const summaries = new Map<string, Summary>();

const bare = (version: string) => version.replace(/^TrueNAS-(SCALE-)?/, '');
const sizes = ['major', 'minor', 'patch'] as const;
export const sizeOf = (from: string, to: string): UpdateItem['size'] => {
  const [old, next] = [from, to].map((text) => text.split(/[.-]/));
  return sizes[next!.findIndex((part, index) => part !== old![index])] ?? 'build';
};

async function systemUpdate(session: Session, pools: Pool[]): Promise<UpdateItem[]> {
  const answer = await session.call<UpdateStatus>('update.status').catch((error: unknown) => {
    if (error instanceof NasError && error.code === 'missing') return undefined;
    throw error;
  });
  const next = answer?.status?.new_version;
  if (!next) return [];
  const installed = bare((await session.call<SystemInfo>('system.info')).version);
  const available = bare(next.version);
  return [
    {
      id: SYSTEM,
      name: 'TrueNAS',
      state: 'ready',
      type: 'appliance',
      installed,
      available,
      size: sizeOf(installed, available),
      machines: [SYSTEM],
      notesLink: next.release_notes_url ?? undefined,
      download: next.manifest.filesize,
      needs: ['reboot', 'outage'],
      undo: false,
      checks: pools.map((pool) => ({
        name: `Pool ${pool.name}`,
        value: poolState(pool) === 'healthy' ? 'Healthy' : 'Not healthy',
        result: poolState(pool) === 'healthy' ? ('ok' as const) : ('stop' as const),
      })),
    },
  ];
}

async function summaryOf(session: Session, app: App): Promise<Summary> {
  const key = `${app.id} ${app.latest_version}`;
  const found = summaries.get(key) ?? (await session.call<Summary>('app.upgrade_summary', app.id));
  summaries.set(key, found);
  return found;
}

const appVersion = (human: string) => human.replace(/_[^_]*$/, '');

async function appUpdate(session: Session, app: App): Promise<UpdateItem> {
  const { latest_human_version: latest, latest_version: chart, changelog } = await summaryOf(session, app);
  const [installed, available] = [appVersion(app.human_version), appVersion(latest)];
  const same = installed === available;
  return {
    id: `app/${app.id}`,
    name: app.metadata.title ?? app.name,
    app: app.id,
    state: 'ready',
    type: 'app',
    installed: same ? app.version : installed,
    available: same ? chart : available,
    size: same ? sizeOf(app.version, chart) : sizeOf(installed, available),
    affects: [app.id],
    notes: changelog ?? undefined,
    needs: ['restart'],
    undo: false,
  };
}

export const collectUpdates = (lab: NasLab) =>
  use(lab, async (session) => {
    const [apps, pools] = await Promise.all([session.call<App[]>('app.query'), session.call<Pool[]>('pool.query')]);
    const old = apps.filter((app) => app.upgrade_available && !app.custom_app);
    return {
      update: [
        ...(await systemUpdate(session, pools)),
        ...(await Promise.all(old.map((app) => appUpdate(session, app)))),
      ],
    };
  });

async function waitForReturn(lab: NasLab, before: string): Promise<void> {
  lab.step('Rebooting…');
  for (let tries = 0; tries < BACK_TRIES; tries++) {
    await lab.sleep('5s');
    const version = await use(lab, async (session) =>
      bare((await session.call<SystemInfo>('system.info')).version),
    ).catch(() => undefined);
    if (version && version !== before) {
      lab.note(`TrueNAS ${version} runs`);
      return;
    }
  }
  throw new HostError('timeout', `TrueNAS did not come back with a new version. It was ${before} before`);
}

async function installSystem(lab: NasLab, version: string): Promise<void> {
  const before = await use(lab, async (session) => {
    const [{ version: now }, pools] = await Promise.all([
      session.call<SystemInfo>('system.info'),
      session.call<Pool[]>('pool.query'),
    ]);
    const ill = pools.find((pool) => poolState(pool) !== 'healthy');
    if (ill)
      throw new HostError('denied', `Repair pool ${ill.name} first. The update starts when all pools are healthy`);
    lab.step('Downloading…', 0);
    const id = await session.call<number>('update.run', { version, reboot: false });
    await follow(lab, session, id, 'Installing…');
    await session.call('system.reboot', 'Update');
    return bare(now);
  });
  await waitForReturn(lab, before);
}

export async function install(lab: NasLab, item: Item): Promise<void> {
  if (item.id === SYSTEM) await installSystem(lab, String(item.available));
  else
    await use(lab, async (session) => {
      const id = await session.call<number>('app.upgrade', item.id.replace(/^app\//, ''));
      await follow(lab, session, id, 'Installing…');
    });
  lab.refresh();
}
