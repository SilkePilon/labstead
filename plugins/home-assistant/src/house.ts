import { HostError } from '@labstead/sdk';
import type { Session } from './session.ts';
import type { Area, Config, Device, EnergyPrefs, EntitiesEvent, Entity, Repair, State, Trace } from './shapes.ts';

export interface Thing {
  id: string;
  domain: string;
  state: State;
  name: string;
  platform?: string;
  key?: string;
  own?: string;
  quiet: boolean;
  hidden: boolean;
  room?: string;
  place?: number;
  device?: Device;
}
export interface House {
  config: Config;
  things: Map<string, Thing>;
  missing: string[];
  byDevice: Map<string, Thing[]>;
  areas: Area[];
  prefs?: EnergyPrefs;
  repairs: Repair[];
  words: Record<string, string>;
  traces: Map<string, Trace[]>;
  notes: Map<string, string>;
}

const optional = async <T>(answer: Promise<T>, other: T): Promise<T> =>
  answer.catch((error: unknown) => {
    if (error instanceof HostError && (error.code === 'missing' || error.code === 'denied')) return other;
    throw error;
  });

async function allStates(session: Session): Promise<Record<string, State>> {
  let arrived!: (event: EntitiesEvent) => void;
  const first = new Promise<EntitiesEvent>((done) => {
    arrived = done;
  });
  const stop = await session.subscribe<EntitiesEvent>('subscribe_entities', {}, arrived);
  const { a: states = {} } = await Promise.race([first, session.ended.then((): EntitiesEvent => ({}))]);
  await stop();
  return states;
}

export const groupTraces = (traces: Trace[]) =>
  Map.groupBy(
    traces.filter(({ not_triggered }) => !not_triggered),
    ({ item_id }) => item_id,
  );

const wordsFor = (session: Session, repairs: Repair[]) =>
  repairs.length === 0
    ? Promise.resolve({})
    : optional(
        session
          .call<{ resources: Record<string, string> }>('frontend/get_translations', {
            language: 'en',
            category: 'issues',
            integration: [...new Set(repairs.map(({ domain }) => domain))],
          })
          .then(({ resources }) => resources),
        {},
      );

const titled = (text: string) => text.charAt(0).toUpperCase() + text.slice(1).replaceAll('_', ' ');

export async function readHouse(session: Session, known: ReadonlySet<string>): Promise<House> {
  const config = await session.call<Config>('get_config');
  if (config.state !== 'RUNNING') throw new HostError('service', 'Home Assistant is starting');
  const [states, { entities, entity_categories: categories }, devices, areas, prefs, { issues }, traces] =
    await Promise.all([
      allStates(session),
      session.call<{ entities: Entity[]; entity_categories: Record<string, string> }>(
        'config/entity_registry/list_for_display',
      ),
      session.call<Device[]>('config/device_registry/list'),
      session.call<Area[]>('config/area_registry/list'),
      optional(session.call<EnergyPrefs | undefined>('energy/get_prefs'), undefined),
      optional(session.call<{ issues: Repair[] }>('repairs/list_issues'), { issues: [] }),
      optional(session.call<Trace[]>('trace/list', { domain: 'automation' }), []),
    ]);
  const repairs = issues.filter(({ ignored }) => !ignored);
  const words = await wordsFor(session, repairs);

  const entityOf = new Map(entities.map((entity) => [entity.ei, entity]));
  const deviceOf = new Map(devices.map((device) => [device.id, device]));
  const roomOf = new Map(areas.map(({ area_id, name }, place) => [area_id, { name, place }]));
  const things = new Map<string, Thing>();
  const missing: string[] = [];
  for (const [id, state] of Object.entries(states)) {
    if (state.a.restored) missing.push(id);
    if (state.a.restored && !known.has(id)) continue;
    const entity = entityOf.get(id);
    const device = entity?.di === undefined ? undefined : deviceOf.get(entity.di);
    const category = entity?.ec === undefined ? undefined : categories[entity.ec];
    const room = roomOf.get(entity?.ai ?? device?.area_id ?? '');
    things.set(id, {
      id,
      domain: id.slice(0, id.indexOf('.')),
      state,
      name: state.a.friendly_name || entity?.en || titled(id.slice(id.indexOf('.') + 1)),
      platform: entity?.pl,
      key: entity?.tk,
      own: entity?.en,
      quiet: category !== undefined,
      hidden: entity?.hb === true,
      room: room?.name,
      place: room?.place,
      device,
    });
  }
  const ordered = new Map(
    [...things].sort(
      ([, a], [, b]) =>
        (a.place ?? areas.length) - (b.place ?? areas.length) || a.name.localeCompare(b.name, 'en', { numeric: true }),
    ),
  );
  const byDevice = Map.groupBy(
    [...ordered.values()].filter(({ device }) => device),
    ({ device }) => device!.id,
  );
  return {
    config,
    things: ordered,
    missing,
    byDevice,
    areas,
    prefs,
    repairs,
    words,
    traces: groupTraces(traces),
    notes: new Map(),
  };
}
