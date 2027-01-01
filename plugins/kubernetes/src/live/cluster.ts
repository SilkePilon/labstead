import { type AnyLab, explain, listAll, statusOf } from '../api/client.ts';
import type { Raw } from '../api/objects.ts';
import { type ResourceId, resources } from '../api/resources.ts';
import { type Access, Reflector, type Scope, type Source } from './reflector.ts';
import * as slim from './slim.ts';

const sources = {
  nodes: { resource: resources.nodes, slim: slim.slimNode },
  pods: { resource: resources.pods, slim: slim.slimPod },
  deployments: { resource: resources.deployments, slim: slim.slimWorkload('Deployment') },
  statefulSets: { resource: resources.statefulSets, slim: slim.slimWorkload('StatefulSet') },
  daemonSets: { resource: resources.daemonSets, slim: slim.slimWorkload('DaemonSet') },
  jobs: { resource: resources.jobs, slim: slim.slimJob },
  cronJobs: { resource: resources.cronJobs, slim: slim.slimCronJob },
  services: { resource: resources.services, slim: slim.slimService },
  ingresses: { resource: resources.ingresses, slim: slim.slimIngress },
  ingressClasses: { resource: resources.ingressClasses, slim: slim.slimIngressClass },
  claims: { resource: resources.claims, slim: slim.slimClaim },
  volumes: { resource: resources.volumes, slim: slim.slimVolume },
  storageClasses: { resource: resources.storageClasses, slim: slim.slimStorageClass },
  notices: { resource: resources.events, slim: slim.slimNotice, fields: 'type=Warning,reason!=Unhealthy', most: 400 },
  ingressRoutes: { resource: resources.ingressRoutes, slim: slim.slimIngressRoute },
  httpRoutes: { resource: resources.httpRoutes, slim: slim.slimHttpRoute },
  gateways: { resource: resources.gateways, slim: slim.slimGateway },
  certificates: { resource: resources.certificates, slim: slim.slimCertificate },
  postgres: { resource: resources.postgres, slim: slim.slimPostgres },
  machines: { resource: resources.machines, slim: slim.slimMachine },
} satisfies Record<string, Source<Raw>>;
export type SourceId = keyof typeof sources;
type ItemOf<K extends SourceId> = ReturnType<(typeof sources)[K]['slim']>;
export type Snapshot = { [K in SourceId]: ItemOf<K>[] } & { version: string; seenAt: number };

const GROUPS_EVERY = 600_000;
const AT_ONCE = 6;

export async function eachOf<T>(
  list: readonly T[],
  run: (one: T) => Promise<unknown>,
  atOnce = AT_ONCE,
): Promise<void> {
  const waiting = [...list];
  const work = async () => {
    for (let next = waiting.shift(); next !== undefined; next = waiting.shift()) await run(next);
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, list.length) }, work));
}

export class Cluster {
  version = '';
  watching = false;
  primed = false;
  scopes: Scope[] = [undefined];
  readonly reflectors: { [K in SourceId]: Reflector<ItemOf<K>> };
  #groups = new Set<string>();
  #groupsAt = 0;

  constructor() {
    this.reflectors = Object.fromEntries(
      Object.entries(sources).map(([id, source]) => [id, new Reflector(source as Source<Raw>)]),
    ) as Raw;
  }

  has(group: string): boolean {
    return this.#groups.has(group);
  }

  access(id: SourceId): Access {
    return this.reflectors[id].access;
  }

  async greet(lab: AnyLab): Promise<void> {
    try {
      const { gitVersion } = await lab.get<{ gitVersion: string }>('/version');
      this.version = gitVersion;
    } catch (error) {
      throw explain(error);
    }
    if (Date.now() - this.#groupsAt < GROUPS_EVERY) return;
    const { groups } = await lab.get<{ groups: { name: string }[] }>('/apis');
    this.#groups = new Set(groups.map(({ name }) => name));
    this.#groupsAt = Date.now();
  }

  async prime(lab: AnyLab): Promise<void> {
    await this.greet(lab);
    const { pods } = this.reflectors;
    if ((await pods.list(lab, this.scopes)) === 'denied' && this.scopes[0] === undefined) {
      const spaces = await allowedSpaces(lab);
      if (spaces.length > 0) {
        this.scopes = spaces;
        await pods.list(lab, this.scopes);
      }
    }
    if (pods.access === 'lost') throw new Error(pods.problem ?? 'The cluster does not answer');
    await eachOf(
      this.#offered().filter((id) => id !== 'pods'),
      (id) => this.reflectors[id].list(lab, this.scopesOf(id)),
    );
    this.primed = true;
  }

  scopesOf(id: SourceId): Scope[] {
    return sources[id].resource.spaced ? this.scopes : [undefined];
  }

  #offered(): SourceId[] {
    const builtIn = new Set(['', 'apps', 'batch', 'networking.k8s.io', 'storage.k8s.io']);
    return (Object.keys(sources) as SourceId[]).filter((id) => {
      const { group } = sources[id].resource;
      return builtIn.has(group) || this.#groups.has(group);
    });
  }

  async ready(lab: AnyLab): Promise<void> {
    for (let turn = 0; this.watching && !this.primed && turn < 200; turn++) await lab.sleep(100);
    if (this.primed && (this.watching || Date.now() - this.reflectors.pods.listedAt < 5000)) return;
    await this.prime(lab);
  }

  async follow(lab: AnyLab, changed: (id: SourceId) => void): Promise<void> {
    this.watching = true;
    try {
      await this.prime(lab);
      const followed = new Set<SourceId>();
      const loops: Promise<void>[] = [];
      for (;;) {
        for (const id of this.#offered()) {
          if (followed.has(id)) continue;
          followed.add(id);
          changed(id);
          for (const scope of this.scopesOf(id)) loops.push(this.reflectors[id].follow(lab, scope, () => changed(id)));
        }
        await Promise.race([...loops, lab.sleep(GROUPS_EVERY)]);
        await this.greet(lab);
      }
    } finally {
      this.watching = false;
      this.primed = false;
    }
  }

  get snapshot(): Snapshot {
    const lists = Object.fromEntries(Object.entries(this.reflectors).map(([id, reflector]) => [id, reflector.all]));
    return { ...lists, version: this.version, seenAt: Date.now() } as Snapshot;
  }

  get missing(): ResourceId[] {
    return (Object.keys(sources) as SourceId[])
      .filter((id) => this.reflectors[id].access === 'denied')
      .map((id) => (id === 'notices' ? 'events' : id));
  }
}

export async function ownSpace(lab: AnyLab): Promise<string | undefined> {
  try {
    const answer = await lab.post('/apis/authentication.k8s.io/v1/selfsubjectreviews', {
      apiVersion: 'authentication.k8s.io/v1',
      kind: 'SelfSubjectReview',
    });
    return /^system:serviceaccount:([^:]+):/.exec(answer.status?.userInfo?.username ?? '')?.[1];
  } catch {
    return undefined;
  }
}

interface ResourceRule {
  verbs: string[];
  apiGroups?: string[];
  resources?: string[];
}
const allows = ({ verbs, apiGroups = [], resources: names = [] }: ResourceRule) =>
  (verbs.includes('*') || verbs.includes('list')) &&
  (apiGroups.includes('') || apiGroups.includes('*')) &&
  (names.includes('pods') || names.includes('*'));

async function seesPods(lab: AnyLab, space: string): Promise<boolean> {
  const answer = await lab.post('/apis/authorization.k8s.io/v1/selfsubjectrulesreviews', {
    apiVersion: 'authorization.k8s.io/v1',
    kind: 'SelfSubjectRulesReview',
    spec: { namespace: space },
  });
  return ((answer.status?.resourceRules ?? []) as ResourceRule[]).some(allows);
}

async function allowedSpaces(lab: AnyLab): Promise<string[]> {
  const given = String(lab.settings.namespaces ?? '')
    .split(/[\s,]+/)
    .filter(Boolean);
  const own = await ownSpace(lab);
  const candidates = new Set([...given, ...(own ? [own] : []), 'default']);
  try {
    for (const { metadata } of await listAll(lab, resources.namespaces)) candidates.add(metadata.name);
  } catch (error) {
    if (statusOf(error) !== 403) throw error;
  }
  const allowed: string[] = [];
  await eachOf([...candidates], async (space) => {
    if (await seesPods(lab, space).catch(() => false)) allowed.push(space);
  });
  return allowed.sort();
}

let current: Cluster | undefined;
export const theCluster = (): Cluster => (current ??= new Cluster());
