import { type Draft, HostError, type Item, type update } from '@labstead/sdk';
import type { House, Thing } from './house.ts';
import type { HomeLab } from './options.ts';
import { type Session, use } from './session.ts';
import { isGone, numberOf } from './states.ts';

type UpdateItem = Draft<typeof update>;

const INSTALL = 1;
const NOTES = 16;
const LONGEST_NOTES = 20_000;
const PATIENCE = 30 * 60_000;

const can = ({ state }: Thing, feature: number) => ((numberOf(state.a.supported_features) ?? 0) & feature) !== 0;
const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

const levels = ['major', 'minor', 'patch'] as const;
const sizeOf = (from: string, to: string): UpdateItem['size'] => {
  const [old, next] = [from, to].map((version) => version.replace(/^v/i, '').split(/[.-]/));
  return levels[next!.findIndex((part, index) => part !== old![index])];
};

const core: Record<string, Partial<UpdateItem>> = {
  'Home Assistant Core': { type: 'platform', needs: ['restart'] },
  'Home Assistant Supervisor': { type: 'platform' },
  'Home Assistant Operating System': { type: 'appliance', needs: ['reboot', 'outage'] },
};

export const planUpdates = ({ things }: House) =>
  [...things.values()]
    .filter(({ domain, hidden, state }) => domain === 'update' && !hidden && !isGone(state))
    .sort((a, b) => Number(b.platform === 'hassio') - Number(a.platform === 'hassio'));

const isOpen = ({ state }: Thing) => state.s === 'on' || Boolean(state.a.in_progress);
const noteKey = ({ id, state }: Thing) => `${id} ${state.a.latest_version}`;

export async function readNotes(session: Session, things: Thing[], notes: Map<string, string>): Promise<void> {
  for (const thing of things) {
    const key = noteKey(thing);
    if (!isOpen(thing) || !can(thing, NOTES) || notes.has(key)) continue;
    const answer = await session
      .call<string | { release_notes: string | null } | null>('update/release_notes', { entity_id: thing.id })
      .catch((error: unknown) => {
        if (error instanceof HostError && error.code !== 'connect') return null;
        throw error;
      });
    const found = text(typeof answer === 'string' ? answer : answer?.release_notes);
    notes.set(key, found ? found.slice(0, LONGEST_NOTES) : '');
  }
}

function kindOf({ platform, state, device }: Thing): Partial<UpdateItem> {
  const title = text(state.a.title);
  if (platform === 'hassio') return core[title ?? ''] ?? { type: 'app' };
  const isFirmware = state.a.device_class === 'firmware' || (device && device.entry_type !== 'service');
  return { type: platform === 'hacs' || !isFirmware ? 'app' : 'firmware' };
}

export const updateItems = (things: Thing[], notes: Map<string, string>, link: string): UpdateItem[] =>
  things.flatMap((thing): UpdateItem[] => {
    const { a } = thing.state;
    const [installed, available] = [text(a.installed_version), text(a.latest_version)];
    if (!isOpen(thing) || !installed || !available) return [];
    const kind = kindOf(thing);
    const isCore = thing.platform === 'hassio';
    const isInstalling = Boolean(a.in_progress);
    return [
      {
        id: thing.id,
        name: (isCore ? text(a.title) : (thing.device?.name_by_user ?? thing.device?.name)) ?? thing.name,
        logo: isCore ? 'home-assistant' : undefined,
        link,
        state: isInstalling ? 'installing' : 'ready',
        installed,
        available,
        size: sizeOf(installed, available),
        source: isCore ? undefined : text(a.title),
        notes: notes.get(noteKey(thing)) || text(a.release_summary),
        notesLink: text(a.release_url),
        progress: isInstalling ? numberOf(a.update_percentage ?? a.in_progress) : undefined,
        automatic: a.auto_update === true ? true : undefined,
        undo: false,
        ...kind,
        ...(can(thing, INSTALL) ? {} : { cannot: ['updates'] }),
      } as UpdateItem,
    ];
  });

interface RestState {
  state: string;
  attributes: Record<string, unknown>;
}

export async function install(lab: HomeLab, { id }: Item): Promise<void> {
  lab.step('Starting…');
  const before = await lab.get<RestState>(`/api/states/${encodeURIComponent(id)}`);
  const wanted = before.attributes.latest_version;
  let refused: unknown;
  let isAnswered = false;
  const started = use(lab, (session) => session.service('update', 'install', id)).then(
    () => {
      isAnswered = true;
    },
    (error: unknown) => {
      if (!(error instanceof HostError && error.code === 'connect')) refused = error;
    },
  );
  const end = Date.now() + PATIENCE;
  let wasBusy = false;
  while (Date.now() < end) {
    await Promise.race([started, lab.sleep('2s')]);
    if (refused) throw refused;
    const now = await lab.get<RestState>(`/api/states/${encodeURIComponent(id)}`).catch((error: unknown) => {
      if (error instanceof HostError && error.code !== 'login') return undefined;
      throw error;
    });
    if (!now || now.state === 'unavailable') {
      lab.step('Restarting…');
      await lab.sleep('3s');
      continue;
    }
    const { installed_version, in_progress, update_percentage } = now.attributes;
    if (installed_version === wanted || (now.state === 'off' && !in_progress)) {
      lab.refresh('home');
      return;
    }
    if (in_progress) {
      wasBusy = true;
      lab.step('Installing…', numberOf(update_percentage));
    } else if (isAnswered && wasBusy) throw new Error('The new version was not installed');
    if (isAnswered) await lab.sleep('2s');
  }
  throw new HostError('timeout', 'The update did not finish in 30 minutes');
}
