import type { AnyLab } from './api/client.ts';
import { type Resource, type ResourceId, resources } from './api/resources.ts';
import { type Cluster, eachOf } from './live/cluster.ts';

export type { AnyLab };

interface Need {
  verb: string;
  on: ResourceId;
  sub?: string;
}
const needs: Record<string, Need[]> = {
  restart: [{ verb: 'patch', on: 'deployments' }],
  start: [{ verb: 'patch', on: 'deployments' }],
  stop: [{ verb: 'patch', on: 'deployments' }],
  remove: [{ verb: 'delete', on: 'pods' }],
  debug: [{ verb: 'patch', on: 'pods', sub: 'ephemeralcontainers' }],
  run: [{ verb: 'create', on: 'jobs' }],
  renew: [{ verb: 'update', on: 'certificates', sub: 'status' }],
  enable: [{ verb: 'patch', on: 'cronJobs' }],
  disable: [{ verb: 'patch', on: 'cronJobs' }],
  pauseApps: [{ verb: 'patch', on: 'nodes' }],
  allowApps: [{ verb: 'patch', on: 'nodes' }],
  drain: [
    { verb: 'patch', on: 'nodes' },
    { verb: 'create', on: 'pods', sub: 'eviction' },
  ],
  reboot: [
    { verb: 'create', on: 'pods' },
    { verb: 'patch', on: 'nodes' },
  ],
  shutdown: [{ verb: 'create', on: 'pods' }],
  expand: [{ verb: 'patch', on: 'claims' }],
  setup: [{ verb: 'patch', on: 'deployments' }],
  logs: [{ verb: 'get', on: 'pods', sub: 'log' }],
  terminal: [{ verb: 'create', on: 'pods', sub: 'exec' }],
  beside: [
    { verb: 'create', on: 'pods' },
    { verb: 'create', on: 'pods', sub: 'exec' },
  ],
  files: [{ verb: 'create', on: 'pods', sub: 'exec' }],
};

export class Rights {
  #known = new Map<string, boolean>();

  async may(lab: AnyLab, { verb, on, sub }: Need, space?: string): Promise<boolean> {
    const { group, plural }: Resource = resources[on];
    const key = `${verb}/${on}/${sub ?? ''}/${space ?? ''}`;
    const known = this.#known.get(key);
    if (known !== undefined) return known;
    const { status } = await lab.post('/apis/authorization.k8s.io/v1/selfsubjectaccessreviews', {
      apiVersion: 'authorization.k8s.io/v1',
      kind: 'SelfSubjectAccessReview',
      spec: {
        resourceAttributes: {
          verb,
          group,
          resource: plural,
          ...(sub ? { subresource: sub } : {}),
          ...(space ? { namespace: space } : {}),
        },
      },
    });
    this.#known.set(key, status?.allowed === true);
    return status?.allowed === true;
  }
}

const readable: Partial<Record<ResourceId, string>> = {
  nodes: 'machines',
  pods: 'pods',
  deployments: 'apps',
  services: 'services',
  ingresses: 'addresses',
  claims: 'volumes',
  cronJobs: 'jobs',
  events: 'events',
  certificates: 'certificates',
};

export async function eachOfRights(lab: AnyLab, cluster: Cluster): Promise<{ cannot: string[]; about: string }> {
  const rights = new Rights();
  const space = cluster.scopes[0];
  const cannot: string[] = [];
  await eachOf(Object.entries(needs), async ([ability, list]) => {
    const allowed = await Promise.all(
      list.map((need) => rights.may(lab, need, resources[need.on].spaced ? space : undefined)),
    );
    if (allowed.includes(false)) cannot.push(ability);
  });
  const hidden = cluster.missing.map((id) => readable[id]).filter((name) => name !== undefined);
  const metrics = await rights.may(lab, { verb: 'get', on: 'nodes', sub: 'proxy' });
  const parts = [
    cluster.scopes[0] === undefined ? '' : `Only ${cluster.scopes.join(', ')}.`,
    hidden.length > 0 ? `Not allowed to read ${hidden.join(', ')}.` : '',
    metrics || cluster.has('metrics.k8s.io') ? '' : 'No CPU and memory, metrics-server is missing.',
    cannot.length === 0
      ? 'Full control'
      : cannot.length >= Object.keys(needs).length - 1
        ? 'Read only'
        : 'Some actions are not allowed',
  ];
  return { cannot: cannot.sort(), about: parts.filter(Boolean).join(' ') };
}
