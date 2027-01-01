import { type Home, type Kind, type Lists, readHome } from './home.ts';
import { groupTraces } from './house.ts';
import type { HomeLab } from './options.ts';
import { hold, type Session, use } from './session.ts';
import type { Config, EntitiesEvent, State, Trace } from './shapes.ts';
import { changed } from './states.ts';

const SOON = 60;
const LATER = 10_000;
const SETTLED = 3000;
const registries = [
  'entity_registry_updated',
  'device_registry_updated',
  'area_registry_updated',
  'repairs_issue_registry_updated',
];

type Take = (home: Home) => Promise<void>;
let take: Take | undefined;

export const collectHome = (lab: HomeLab): Promise<Lists> =>
  use(lab, async (session) => {
    const home = await readHome(lab, session);
    await take?.(home);
    return home.all();
  });

class Publisher {
  readonly #lab: HomeLab;
  readonly #due = new Set<Kind>();
  #timer: ReturnType<typeof setTimeout> | undefined;
  #at = Number.POSITIVE_INFINITY;
  home: Home | undefined;

  constructor(lab: HomeLab) {
    this.#lab = lab;
  }

  add(kinds: Iterable<Kind>, wait: number): void {
    for (const kind of kinds) this.#due.add(kind);
    const at = Date.now() + wait;
    if (this.#due.size === 0 || at >= this.#at) return;
    clearTimeout(this.#timer);
    this.#at = at;
    this.#timer = setTimeout(() => this.#send(), wait);
  }

  #send(): void {
    this.#at = Number.POSITIVE_INFINITY;
    const { home } = this;
    if (!home) return;
    const lists = Object.fromEntries([...this.#due].map((kind) => [kind, home.list(kind)]));
    this.#due.clear();
    this.#lab.publish(lists as Partial<Lists>);
  }

  stop(): void {
    clearTimeout(this.#timer);
  }
}

const isSlow = (id: string) => id.startsWith('sensor.') || id.startsWith('climate.');

async function readRuns(session: Session, home: Home, ids: string[]): Promise<void> {
  for (const id of ids) {
    const key = home.automation(id)?.state.a.id;
    if (typeof key !== 'string') continue;
    const traces = await session.call<Trace[]>('trace/list', { domain: 'automation', item_id: key }).catch(() => []);
    if (traces.length > 0) home.house.traces.set(key, groupTraces(traces).get(key) ?? []);
  }
}

async function running(lab: HomeLab, session: Session): Promise<void> {
  while ((await session.call<Config>('get_config')).state !== 'RUNNING') await lab.sleep('2s');
}

export const watch = (lab: HomeLab): Promise<void> =>
  hold(lab, async (session) => {
    const publisher = new Publisher(lab);
    let stop: (() => Promise<void>) | undefined;
    let settling: ReturnType<typeof setTimeout> | undefined;

    const reload = () => {
      clearTimeout(settling);
      settling = setTimeout(() => lab.refresh('home'), SETTLED);
    };
    const isBack = (missing: Set<string>, id: string, state: Partial<State> | undefined, gone: string[] = []) =>
      missing.has(id) && (gone.includes('restored') || (state?.a !== undefined && !state.a.restored));

    const onEvent = (home: Home, { a = {}, c = {}, r = [] }: EntitiesEvent) => {
      const missing = new Set(home.house.missing);
      if (
        Object.entries(a).some(([id, state]) => isBack(missing, id, state)) ||
        Object.entries(c).some(([id, change]) => isBack(missing, id, undefined, change['-']?.a))
      )
        reload();
      const { things } = home.house;
      const ran: string[] = [];
      const touch = (id: string) => {
        if (id.startsWith('automation.')) ran.push(id);
        publisher.add(home.feeds.get(id) ?? [], isSlow(id) ? LATER : SOON);
      };
      for (const [id, state] of Object.entries(a)) {
        const thing = things.get(id);
        if (!thing) continue;
        const isSame = thing.state.s === state.s && thing.state.lu === state.lu;
        thing.state = state;
        if (!isSame) touch(id);
      }
      for (const [id, change] of Object.entries(c)) {
        const thing = things.get(id);
        if (!thing) continue;
        thing.state = changed(thing.state, change);
        touch(id);
      }
      for (const id of r) {
        const thing = things.get(id);
        if (!thing) continue;
        thing.state = { ...thing.state, s: 'unavailable' };
        touch(id);
      }
      if (ran.length > 0)
        void readRuns(session, home, ran).then(
          () => publisher.add(['workflow'], SOON),
          () => undefined,
        );
    };

    take = async (home) => {
      const before = stop;
      stop = undefined;
      publisher.home = home;
      await before?.();
      const ids = [...new Set([...home.feeds.keys(), ...home.house.missing])];
      if (ids.length > 0)
        stop = await session.subscribe<EntitiesEvent>('subscribe_entities', { entity_ids: ids }, (event) =>
          onEvent(home, event),
        );
    };
    for (const event_type of registries)
      await session.subscribe('subscribe_events', { event_type }, reload).catch(() => undefined);
    await running(lab, session);
    lab.refresh('home');
    void session.ended.finally(() => {
      take = undefined;
      publisher.stop();
      clearTimeout(settling);
    });
  });
