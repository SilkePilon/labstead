import { isIP } from 'node:net';
import type { Duplex } from 'node:stream';
import { HostError } from '@labstead/sdk/runtime';
import type { LinkState } from '../link-state.ts';
import { isLocalAddress } from '../net/addresses.ts';
import { dial } from '../net/dial.ts';
import { inCluster, isOnlyInside, readService } from '../net/inside.ts';
import type { Place } from '../net/places.ts';
import type { Link } from '../types.ts';
import { Cluster, type Spot } from './cluster.ts';
import { Engine } from './engine.ts';

export interface Way {
  link: Link;
  name: string;
  home: boolean;
  ssh?: Link;
}
export type FindWays = (app: string | undefined) => Way[];
type Asking = Pick<Link, 'id' | 'via' | 'app'>;
interface Hit {
  way: Way;
  cluster: Cluster;
  spot: Spot;
}

const MOST_CHOSEN = 2000;
const STRAIGHT = 'straight';
const DOCKER = 'docker';
const isNameFault = (error: unknown): error is HostError => error instanceof HostError && error.code === 'name';

export class Ways {
  readonly #find: FindWays;
  readonly #stateOf: (link: Link) => LinkState;
  readonly #clusters = new WeakMap<LinkState, Cluster>();
  readonly #engines = new WeakMap<LinkState, Engine>();
  readonly #chosen = new Map<string, string>();

  constructor(find: FindWays, stateOf: (link: Link) => LinkState) {
    this.#find = find;
    this.#stateOf = stateOf;
  }

  async dial(place: Place, from: Asking, signal: AbortSignal): Promise<Duplex> {
    if (!place.typed || from.via === 'kubernetes') return dial(place, signal);
    const { host } = place;
    const ways = this.#find(from.app).filter(({ link }) => link.id !== from.id);
    const clusters = ways.filter(({ link }) => link.via === 'kubernetes');
    if (isIP(host)) {
      if (clusters.length === 0 || !isLocalAddress(host)) return dial(place, signal);
      const near = await Promise.all(clusters.map((way) => this.#cluster(way).holds(host)));
      return this.#clusterFirst(
        place,
        from,
        clusters.filter((_, index) => near[index]),
        signal,
      );
    }
    const service = readService(host);
    const abroad = inCluster() ? await this.#abroad(clusters) : clusters;
    const engines = from.via === 'docker' ? [] : ways.filter(({ link }) => link.via === 'docker');
    const own = service ? abroad : engines.filter((way) => this.#engine(way).isAway);
    if (own.some(({ home }) => home) || (service?.sure && !inCluster()))
      return service
        ? this.#clusterFirst(place, from, abroad, signal)
        : this.#first(place, () => this.#throughDocker(place, own, signal), signal);

    const key = `${from.id} ${host}`;
    const chosen = this.#chosen.get(key);
    if (chosen === STRAIGHT) return dial(place, signal);
    let missing: HostError | undefined;
    if (chosen === undefined) {
      try {
        const stream = await dial(place, signal);
        this.#choose(key, STRAIGHT);
        return stream;
      } catch (error) {
        if (!isNameFault(error)) throw error;
        missing = error;
      }
    }
    const able = missing?.details?.silent === true ? [] : service ? abroad : engines;
    const stream = service
      ? await this.#throughCluster(place, from, able, signal)
      : await this.#throughDocker(place, able, signal);
    if (stream) {
      if (!service) this.#choose(key, DOCKER);
      return stream;
    }
    this.#chosen.delete(key);
    throw missing ?? new HostError('name', `${host}: the name cannot be found`);
  }

  #clusterFirst(place: Place, from: Asking, ways: Way[], signal: AbortSignal): Promise<Duplex> {
    const through = async () => {
      const stream = await this.#throughCluster(place, from, ways, signal);
      if (stream || ways.length === 0 || isIP(place.host)) return stream;
      const names = ways.map(({ name }) => name).join(' or ');
      throw new HostError('name', `There is no service ${place.host} in ${names}`);
    };
    return this.#first(place, through, signal);
  }

  async #first(place: Place, through: () => Promise<Duplex | undefined>, signal: AbortSignal): Promise<Duplex> {
    let missing: HostError | undefined;
    try {
      const stream = await through();
      if (stream) return stream;
    } catch (error) {
      if (!isNameFault(error)) throw error;
      missing = error;
    }
    try {
      return await dial(place, signal);
    } catch (error) {
      throw missing && !signal.aborted ? missing : error;
    }
  }

  async #throughCluster(place: Place, from: Asking, all: Way[], signal: AbortSignal): Promise<Duplex | undefined> {
    const { host, port } = place;
    const key = `${from.id} ${host}`;
    const homes = all.filter(({ home }) => home);
    const known = all.filter(({ link }) => link.id === this.#chosen.get(key));
    const ways = homes.length > 0 ? homes : known.length > 0 ? known : all;
    let closed: HostError | undefined;
    const hits = await Promise.all(
      ways.map(async (way): Promise<Hit[]> => {
        const cluster = this.#cluster(way);
        try {
          const spot = await cluster.locate(host, port, signal);
          return spot ? [{ way, cluster, spot }] : [];
        } catch (error) {
          if (!isOnlyInside(error)) throw error;
          closed = error;
          return [];
        }
      }),
    );
    const [hit, other] = hits.flat();
    if (other)
      throw new HostError(
        'input',
        `${host} exists in ${hit!.way.name} and in ${other.way.name}. Connect it from the page of its app`,
      );
    if (!hit) {
      this.#chosen.delete(key);
      if (closed) throw closed;
      return undefined;
    }
    const stream = await hit.cluster.open(hit.spot, signal);
    this.#choose(key, hit.way.link.id);
    return stream;
  }

  async #throughDocker({ host, port }: Place, all: Way[], signal: AbortSignal): Promise<Duplex | undefined> {
    const homes = all.filter(({ home }) => home);
    const found = await Promise.all(
      (homes.length > 0 ? homes : all).map(async (way) => {
        const engine = this.#engine(way);
        const address = await engine.locate(host).catch((error) => {
          if (way.home) throw error;
          return undefined;
        });
        return address ? [{ way, engine, address }] : [];
      }),
    );
    const [hit, other] = found.flat();
    if (!hit) return undefined;
    if (other)
      throw new HostError(
        'input',
        `${host} exists in ${hit.way.name} and in ${other.way.name}. Connect it from the page of its app`,
      );
    const beside = hit.way.ssh && this.#stateOf(hit.way.ssh);
    return hit.engine.open(hit.address, host, port, beside, signal);
  }

  async #abroad(clusters: Way[]): Promise<Way[]> {
    const own = await Promise.all(
      clusters.map((way) =>
        this.#cluster(way)
          .isOwn()
          .catch(() => false),
      ),
    );
    return clusters.filter((_, index) => !own[index]);
  }

  #choose(key: string, way: string): void {
    if (this.#chosen.size >= MOST_CHOSEN) this.#chosen.clear();
    this.#chosen.set(key, way);
  }

  #cluster({ link, name }: Way): Cluster {
    const state = this.#stateOf(link);
    let cluster = this.#clusters.get(state);
    if (!cluster) this.#clusters.set(state, (cluster = new Cluster(state, name)));
    return cluster;
  }

  #engine({ link }: Way): Engine {
    const state = this.#stateOf(link);
    let engine = this.#engines.get(state);
    if (!engine) this.#engines.set(state, (engine = new Engine(state)));
    return engine;
  }
}
