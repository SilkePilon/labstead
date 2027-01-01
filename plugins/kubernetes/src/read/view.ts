import type { Draft, issue, job, machine, platform, unused } from '@labstead/sdk';
import type { AnyLab } from '../api/client.ts';
import { digest } from '../digest.ts';
import type { Cluster, SourceId } from '../live/cluster.ts';
import { readReleases } from '../live/releases.ts';
import { readTunnels } from '../live/tunnels.ts';
import type { Usage } from '../live/usage.ts';
import { type AppDraft, type KnownChart, type PartDraft, readApps, readParts } from './apps.ts';
import { type CertificateDraft, managedCertificates, readFailures, SecretCertificates } from './certificates.ts';
import { type Distro, distroName, distroOf, logoOf } from './distro.ts';
import { type EventDraft, EventLog } from './events.ts';
import { type Grouped, groupUnits } from './groups.ts';
import { readJobs } from './jobs.ts';
import { PLATFORM, readMachines, readPressures } from './machines.ts';
import { addRoutes, type RouteDraft, readRoutes, type TunnelRule } from './routes.ts';
import { readUnused, readVolumes, type VolumeDraft } from './storage.ts';

export interface Items {
  platform: Draft<typeof platform>[];
  machine: Draft<typeof machine>[];
  app: AppDraft[];
  part: PartDraft[];
  volume: VolumeDraft[];
  job: Draft<typeof job>[];
  route: RouteDraft[];
  certificate: CertificateDraft[];
  event: EventDraft[];
  issue: Draft<typeof issue>[];
  unused: Draft<typeof unused>[];
}
export type KindId = keyof Items;

const workloads: SourceId[] = ['pods', 'deployments', 'statefulSets', 'daemonSets', 'postgres', 'machines'];
const ways: SourceId[] = ['services', 'ingresses', 'ingressClasses', 'ingressRoutes', 'httpRoutes', 'gateways'];
const feeds: Record<KindId, SourceId[] | 'all'> = {
  platform: ['nodes'],
  machine: ['nodes'],
  app: [...workloads, ...ways, 'nodes'],
  part: [...workloads, 'nodes'],
  volume: [...workloads, 'claims', 'volumes', 'storageClasses'],
  job: ['jobs', 'cronJobs', 'pods'],
  route: [...ways, ...workloads],
  certificate: ['certificates'],
  event: 'all',
  issue: ['nodes', 'certificates'],
  unused: [...workloads, 'claims', 'volumes'],
};
const allKinds = Object.keys(feeds) as KindId[];

const once = <T>(make: () => T): (() => T) => {
  let made: { value: T } | undefined;
  return () => (made ??= { value: make() }).value;
};

export class View {
  readonly cluster: Cluster;
  readonly usage: Usage;
  readonly #events = new EventLog();
  readonly #secrets = new SecretCertificates();
  #certificates: CertificateDraft[] = [];
  #sent = new Map<string, string>();
  charts = new Map<string, KnownChart>();
  tunnels: TunnelRule[] = [];
  sources = new Map<string, string>();

  constructor(cluster: Cluster, usage: Usage) {
    this.cluster = cluster;
    this.usage = usage;
  }

  get distro(): Distro {
    return distroOf(this.cluster.version, this.cluster.reflectors.nodes.all);
  }

  async readSlow(lab: AnyLab): Promise<void> {
    const { snapshot } = this.cluster;
    this.#certificates = await this.#secrets.read(lab, snapshot, Date.now());
    this.tunnels = await readTunnels(lab, snapshot);
    const releases = (await readReleases(lab).catch(() => undefined)) ?? [];
    this.charts = new Map(releases.map((release) => [`${release.space}/${release.name}`, release]));
  }

  group(): Grouped {
    return groupUnits(this.cluster.snapshot, this.distro);
  }

  read<K extends KindId>(wanted: readonly K[]): Pick<Items, K> {
    const now = Date.now();
    const { cluster, usage, distro } = this;
    const { snapshot } = cluster;
    const grouped = once(() => groupUnits(snapshot, distro));
    const reading = once(() => ({
      snapshot,
      grouped: grouped(),
      usage: usage.pods,
      now,
      charts: this.charts,
      sources: this.sources,
    }));
    const plain = once(() => readApps(reading()));
    const route = once(() => {
      const apps = new Map(plain().map((one) => [one.id, one]));
      return readRoutes({ snapshot, grouped: grouped(), apps, tunnels: this.tunnels });
    });
    const app = once(() => {
      addRoutes(plain(), route());
      return plain();
    });
    const names = () => new Map(plain().map(({ id, name }) => [id, name]));
    const makers: { [Kind in KindId]: () => Items[Kind] } = {
      platform: () => [this.#platform(distro)],
      machine: () => readMachines(snapshot.nodes, usage.nodes, distro, now),
      app,
      part: () => readParts(reading()),
      volume: () => readVolumes(snapshot, grouped(), usage.claims, now),
      job: () => readJobs(snapshot, grouped(), now),
      route,
      certificate: () => [...managedCertificates(snapshot, this.#secrets.prints), ...this.#certificates],
      event: () => this.#events.read(snapshot, grouped(), names(), now),
      issue: () => [...readPressures(snapshot.nodes, now), ...readFailures(snapshot, now)],
      unused: () => readUnused(snapshot, grouped(), now),
    };
    return Object.fromEntries(wanted.map((kind) => [kind, makers[kind]()])) as Pick<Items, K>;
  }

  changes(from: ReadonlySet<SourceId>): Partial<Items> {
    const wanted = allKinds.filter(
      (kind) => feeds[kind] === 'all' || (feeds[kind] as SourceId[]).some((id) => from.has(id)),
    );
    const heavy = [...from].some((id) => id !== 'notices');
    const fresh = Object.entries(this.read(heavy ? wanted : ['event'])).filter(([kind, items]) => {
      const mark = digest(JSON.stringify(items));
      const same = this.#sent.get(kind) === mark;
      this.#sent.set(kind, mark);
      return !same;
    });
    return Object.fromEntries(fresh);
  }

  #platform(distro: Distro): Draft<typeof platform> {
    const nodes = this.cluster.reflectors.nodes.all;
    return {
      id: PLATFORM,
      name: distroName(distro),
      logo: logoOf[distro],
      state: 'online',
      type: 'cluster',
      version: this.cluster.version,
      machines: nodes.map(({ name }) => name),
      shared: nodes.length > 1,
    };
  }
}
