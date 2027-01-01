import { readFile } from 'node:fs/promises';
import { BlockList, isIP } from 'node:net';
import type { Duplex } from 'node:stream';
import { setTimeout as wait } from 'node:timers/promises';
import { HostError, HttpError } from '@labstead/sdk/runtime';
import { openWebSocket } from '../http/socket.ts';
import { caFile } from '../kubernetes/base.ts';
import { Gate } from '../limits.ts';
import type { LinkState } from '../link-state.ts';
import { showPlace } from '../net/addresses.ts';
import { asSocket } from '../net/as-socket.ts';
import { inCluster, onlyInside, readService, type ServiceName } from '../net/inside.ts';
import { Asker } from './ask.ts';
import { PodStream } from './pod-stream.ts';

interface Service {
  metadata: { name: string; namespace: string };
  spec: {
    type?: string;
    clusterIP?: string;
    externalName?: string;
    ports?: { name?: string; port: number; protocol?: string }[];
  };
}
interface Slice {
  ports?: { name?: string; port?: number; protocol?: string }[] | null;
  endpoints?:
    | { hostname?: string; conditions?: { ready?: boolean }; targetRef?: { kind?: string; name?: string } }[]
    | null;
}
interface Pod {
  metadata: { name: string; namespace: string };
  spec: { hostNetwork?: boolean; containers: { ports?: { containerPort: number; protocol?: string }[] }[] };
  status?: { phase?: string };
}
interface List<T> {
  items: T[];
}
interface End {
  pod: string;
  port: number;
}
export interface Spot {
  key: string;
  where: string;
  namespace: string;
  ends: End[];
  again(signal: AbortSignal): Promise<Spot | undefined>;
}
interface Load {
  gate: Gate;
  open: number;
}

const PER_POD = 32;
const ROUNDS = 3;
const FRESH_MS = 5000;
const DENIED_MS = 30_000;
const RANGES_MS = 10 * 60_000;
const RANGES_WAIT_MS = 1500;
const RETURN_MS = 20_000;
const LOOK_MS = 500;
const isTcp = ({ protocol = 'TCP' }: { protocol?: string }) => protocol === 'TCP';
const statusOf = (error: unknown) => (error instanceof HttpError ? error.status : undefined);

export class Cluster {
  readonly #asker: Asker;
  readonly #name: string;
  readonly #loads = new Map<string, Load>();
  readonly #spots = new Map<string, { at: number; spot: Promise<Spot | undefined> }>();
  readonly #denied = new Map<string, number>();
  readonly #served = new Set<string>();
  readonly #streams = new Set<PodStream>();
  #ranges: Promise<BlockList> | undefined;
  #rangesAt = 0;
  #own: Promise<boolean> | undefined;

  constructor(state: LinkState, name: string) {
    this.#asker = new Asker(state);
    this.#name = name;
    state.signal.addEventListener('abort', () => {
      for (const stream of this.#streams) stream.destroy(new HostError('connect', `${name} is not connected`));
    });
  }

  isOwn(): Promise<boolean> {
    this.#own ??= this.#compare();
    return this.#own;
  }

  async holds(address: string): Promise<boolean> {
    if (!this.#ranges || Date.now() - this.#rangesAt > RANGES_MS) {
      this.#rangesAt = Date.now();
      this.#ranges = this.#readRanges();
    }
    const late = wait(RANGES_WAIT_MS, undefined, { ref: false });
    const ranges = await Promise.race([this.#ranges, late]);
    return ranges?.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4') ?? false;
  }

  locate(host: string, port: number, signal: AbortSignal): Promise<Spot | undefined> {
    const key = showPlace(host, port);
    const known = this.#spots.get(key);
    if (known && Date.now() - known.at < FRESH_MS) return known.spot;
    for (const [old, { at }] of this.#spots) if (Date.now() - at >= FRESH_MS) this.#spots.delete(old);
    const spot = this.#look(key, host, port, this.#asker.state.signal);
    this.#spots.set(key, { at: Date.now(), spot });
    spot.catch(() => this.#spots.delete(key));
    return during(spot, signal);
  }

  async open(first: Spot, signal: AbortSignal): Promise<Duplex> {
    const { key, where, namespace } = first;
    if ((this.#denied.get(namespace) ?? 0) > Date.now()) throw onlyInside('forward');
    const failed = new Set<string>();
    let spot = first;
    let last: unknown;
    for (let round = 1; ; round++) {
      spot = await this.#ready(spot, failed, last, signal);
      const end = this.#pick(spot, failed);
      try {
        const stream = await this.#forward(namespace, end, where, signal);
        this.#served.add(key);
        return stream;
      } catch (error) {
        this.#spots.delete(key);
        if (signal.aborted) throw error;
        const status = statusOf(error);
        if (status === 403) {
          this.#denied.set(namespace, Date.now() + DENIED_MS);
          throw onlyInside('forward');
        }
        const gone = status === 400 || status === 404 || (status !== undefined && status >= 500);
        if (!gone || round >= ROUNDS) throw this.#fault(error, where);
        last = error;
        failed.add(end.pod);
      }
    }
  }

  #fault(error: unknown, where: string): HostError {
    if (error instanceof HostError && ['limit', 'stopped'].includes(error.code)) return error;
    return new HostError('connect', `${where}: ${this.#name} does not open a connection (${(error as Error).message})`);
  }

  async #ready(spot: Spot, failed: Set<string>, last: unknown, signal: AbortSignal): Promise<Spot> {
    const until = Date.now() + (this.#served.has(spot.key) ? RETURN_MS : 0);
    const look = async () => (await spot.again(signal).catch(() => undefined)) ?? { ...spot, ends: [] };
    let now = last === undefined ? spot : await look();
    while (!now.ends.some(({ pod }) => !failed.has(pod))) {
      if (Date.now() >= until) {
        this.#served.delete(spot.key);
        if (last !== undefined) throw this.#fault(last, spot.where);
        throw new HostError('refused', `${spot.where}: no pod of this app is ready`);
      }
      await wait(LOOK_MS, undefined, { signal });
      now = await look();
    }
    return now;
  }

  #load(id: string): Load {
    let load = this.#loads.get(id);
    if (!load) this.#loads.set(id, (load = { gate: new Gate(PER_POD), open: 0 }));
    return load;
  }

  #pick(spot: Spot, failed: Set<string>): End {
    const ends = spot.ends.filter(({ pod }) => !failed.has(pod));
    const busy = ({ pod }: End) => this.#loads.get(`${spot.namespace}/${pod}`)?.open ?? 0;
    return ends.reduce((best, one) => (busy(one) < busy(best) ? one : best));
  }

  async #forward(namespace: string, { pod, port }: End, where: string, signal: AbortSignal): Promise<Duplex> {
    const id = `${namespace}/${pod}`;
    const load = this.#load(id);
    load.open++;
    let leave = () => {};
    const release = () => {
      leave();
      load.open--;
      if (load.open === 0) this.#loads.delete(id);
    };
    try {
      leave = await load.gate.enter(signal);
      const path = `/api/v1/namespaces/${namespace}/pods/${encodeURIComponent(pod)}/portforward?ports=${port}`;
      const { socket } = await openWebSocket(this.#asker.work(signal), path, { protocols: ['v4.channel.k8s.io'] });
      const stream = new PodStream(socket, where);
      this.#streams.add(stream);
      stream.on('error', () => this.#spots.clear());
      stream.once('close', () => {
        this.#streams.delete(stream);
        release();
      });
      return asSocket(stream);
    } catch (error) {
      release();
      throw error;
    }
  }

  async #look(key: string, host: string, port: number, signal: AbortSignal): Promise<Spot | undefined> {
    const again = (during: AbortSignal) => this.#look(key, host, port, during);
    const name = readService(host);
    try {
      if (name) return await this.#service(name, port, { key, where: key, again }, signal);
      const ip = encodeURIComponent(host);
      const services = await this.#get<List<Service>>(`/api/v1/services?fieldSelector=spec.clusterIP%3D${ip}`, signal);
      const service = services?.items[0]?.metadata;
      if (service)
        return await this.#service(
          { service: service.name, namespace: service.namespace, sure: true },
          port,
          { key, where: key, again },
          signal,
        );
      const pods = await this.#get<List<Pod>>(`/api/v1/pods?fieldSelector=status.podIP%3D${ip}`, signal);
      const pod = pods?.items.find(({ spec, status }) => !spec.hostNetwork && status?.phase === 'Running');
      if (!pod) return undefined;
      const open = pod.spec.containers.some(({ ports }) =>
        ports?.some((one) => isTcp(one) && one.containerPort === port),
      );
      if (!open) throw new HostError('refused', `${key}: the pod does not name this port`);
      const { namespace, name: id } = pod.metadata;
      return { key, where: key, namespace, ends: [{ pod: id, port }], again };
    } catch (error) {
      if (statusOf(error) === 403) {
        if (name?.sure) throw onlyInside('forward');
        return undefined;
      }
      if (error instanceof HostError && error.code === 'refused' && !(error instanceof HttpError)) throw error;
      throw this.#fault(error, key);
    }
  }

  async #service(
    { service, namespace, pod }: ServiceName,
    port: number,
    about: Pick<Spot, 'key' | 'where' | 'again'>,
    signal: AbortSignal,
  ): Promise<Spot | undefined> {
    const slicesPath = `/apis/discovery.k8s.io/v1/namespaces/${namespace}/endpointslices`;
    const [found, slices] = await Promise.all([
      this.#get<Service>(`/api/v1/namespaces/${namespace}/services/${service}`, signal),
      this.#get<List<Slice>>(`${slicesPath}?labelSelector=kubernetes.io%2Fservice-name%3D${service}`, signal),
    ]);
    if (!found) return undefined;
    const { type, clusterIP, externalName, ports = [] } = found.spec;
    if (type === 'ExternalName')
      throw new HostError('refused', `${about.where} is another name for ${externalName}. Use that address`);
    const opening = ports.find((one) => isTcp(one) && one.port === port);
    const headless = clusterIP === 'None';
    if (!opening && !headless) throw new HostError('refused', `${about.where}: the service has no port ${port}`);
    const ends = new Map<string, End>();
    for (const slice of slices?.items ?? []) {
      const inside = slice.ports?.find((one) =>
        headless ? one.port === port : (one.name ?? '') === (opening?.name ?? ''),
      );
      if (!inside?.port || !isTcp(inside)) continue;
      for (const { hostname, conditions, targetRef } of slice.endpoints ?? [])
        if (conditions?.ready !== false && targetRef?.kind === 'Pod' && targetRef.name && (!pod || hostname === pod))
          ends.set(targetRef.name, { pod: targetRef.name, port: inside.port });
    }
    return { ...about, namespace, ends: [...ends.values()] };
  }

  #get<T>(path: string, signal: AbortSignal): Promise<T | undefined> {
    return this.#asker.get<T>(path, signal);
  }

  async #readRanges(): Promise<BlockList> {
    const { signal } = this.#asker.state;
    const [services, nodes] = await Promise.all([
      this.#get<List<{ spec: { cidrs?: string[] } }>>('/apis/networking.k8s.io/v1/servicecidrs', signal).catch(
        () => undefined,
      ),
      this.#get<List<{ spec: { podCIDRs?: string[] } }>>('/api/v1/nodes', signal).catch(() => undefined),
    ]);
    const ranges = new BlockList();
    const all = [
      ...(services?.items.flatMap(({ spec }) => spec.cidrs ?? []) ?? []),
      ...(nodes?.items.flatMap(({ spec }) => spec.podCIDRs ?? []) ?? []),
    ];
    for (const range of all) {
      const [net = '', bits] = range.split('/');
      if (isIP(net)) ranges.addSubnet(net, Number(bits), isIP(net) === 6 ? 'ipv6' : 'ipv4');
    }
    return ranges;
  }

  async #compare(): Promise<boolean> {
    if (!inCluster()) return false;
    const { link } = this.#asker.state;
    if (!link.address && !link.fields.kubeconfig) return true;
    const own = await readFile(caFile, 'utf8').catch(() => undefined);
    const { tls } = await this.#asker.state.base();
    return own !== undefined && `${tls?.ca ?? ''}`.trim() === own.trim();
  }
}

function during<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    signal.addEventListener('abort', stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
    if (signal.aborted) stop();
  });
}
