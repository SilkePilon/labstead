import type { Draft, update } from '@labstead/sdk';
import { type AnyLab, listAll } from '../api/client.ts';
import { resources } from '../api/resources.ts';
import { theCluster } from '../live/cluster.ts';
import { readReleases } from '../live/releases.ts';
import type { Grouped } from '../read/groups.ts';
import { allows, type Version } from './versions.ts';

type Check = NonNullable<Draft<typeof update>['checks']>[number];

const label = (line: string, name: string) => new RegExp(`${name}="([^"]*)"`).exec(line)?.[1] ?? '';

async function oldApis(lab: AnyLab, { major, minor }: Version): Promise<Check | undefined> {
  const removed = new Set<string>();
  const later = new Set<string>();
  try {
    const answer = await lab.fetch('/metrics', { timeout: '20s' });
    if (!answer.ok) return undefined;
    for await (const line of answer.lines()) {
      if (!line.startsWith('apiserver_requested_deprecated_apis{')) continue;
      const release = label(line, 'removed_release');
      const name = `${label(line, 'resource')} ${[label(line, 'group'), label(line, 'version')].filter(Boolean).join('/')}`;
      const [a = 0, b = 0] = release.split('.').map(Number);
      if (release && (a < major || (a === major && b <= minor))) removed.add(name);
      else later.add(name);
    }
  } catch {
    return undefined;
  }
  if (removed.size > 0)
    return {
      name: 'Removed APIs',
      value: [...removed].join(', '),
      note: 'Something in the cluster still asks for them',
      result: 'stop',
    };
  return {
    name: 'Removed APIs',
    value: 'None in use',
    ...(later.size > 0 ? { note: `Deprecated: ${[...later].join(', ')}` } : {}),
    result: 'ok',
  };
}

async function datastore(lab: AnyLab): Promise<Check | undefined> {
  const answer = await lab.fetch('/readyz?verbose', { timeout: '10s' }).catch(() => undefined);
  if (!answer || answer.status === 403) return undefined;
  const text = await answer.text();
  const failed = [...text.matchAll(/^\[-\](\S+)/gm)].map(([, name]) => name!);
  if (failed.some((name) => name.startsWith('etcd')))
    return { name: 'Datastore', value: 'Not healthy', result: 'stop' };
  if (failed.length > 0) return { name: 'Control plane', value: `Not ready: ${failed.join(', ')}`, result: 'stop' };
  return { name: 'Datastore', value: 'Healthy', result: 'ok' };
}

async function chartRanges(lab: AnyLab, target: Version): Promise<Check | undefined> {
  const releases = await readReleases(lab);
  if (!releases || releases.length === 0) return undefined;
  const closed = releases.filter(({ range }) => range && !allows(range, target));
  if (closed.length > 0) {
    const value = closed.map(({ name, range }) => `${name} needs ${range}`).join(', ');
    return { name: 'Charts', value, note: 'Update these charts first', result: 'look' };
  }
  return { name: 'Charts', value: `${releases.length} checked`, result: 'ok' };
}

async function budgets(lab: AnyLab): Promise<Check | undefined> {
  const list = await listAll(lab, resources.budgets).catch(() => []);
  const closed = list
    .filter(({ status }) => status?.expectedPods > 0 && status.disruptionsAllowed === 0)
    .map(({ metadata }) => metadata.name);
  return closed.length > 0
    ? {
        name: 'Disruption budgets',
        value: closed.join(', '),
        note: 'These apps allow no stop, which holds up the update',
        result: 'look',
      }
    : undefined;
}

function machines(): Check {
  const { all } = theCluster().reflectors.nodes;
  const away = all.filter(({ ready }) => ready !== 'yes').map(({ name }) => name);
  const closed = all.filter(({ cordoned }) => cordoned).map(({ name }) => name);
  if (away.length > 0) return { name: 'Machines', value: `Offline: ${away.join(', ')}`, result: 'stop' };
  return {
    name: 'Machines',
    value: `${all.length} online`,
    ...(closed.length > 0 ? { note: `Scheduling paused: ${closed.join(', ')}` } : {}),
    result: 'ok',
  };
}

const parts =
  /^(longhorn|cert-manager|cilium|calico|metallb|traefik|ingress-nginx|argo-?cd|flux|istio|kube-vip|external-secrets|cnpg|cloudnative-pg|tailscale)/;
function addons({ groups }: Grouped): Check | undefined {
  const found = groups
    .filter(({ base, system, units }) => system && parts.test(base) && units.length > 0)
    .map(({ base, units }) => `${base} ${units[0]!.images[0]?.image.split(':').pop() ?? ''}`.trim());
  return found.length > 0
    ? {
        name: 'Add-ons',
        value: found.slice(0, 8).join(', '),
        note: 'Check that they support the new version',
        result: 'ok',
      }
    : undefined;
}

export async function runChecks(lab: AnyLab, grouped: Grouped, target: Version): Promise<Check[]> {
  const found = await Promise.all([
    machines(),
    datastore(lab),
    oldApis(lab, target),
    chartRanges(lab, target),
    budgets(lab),
    addons(grouped),
  ]);
  return found.filter((check) => check !== undefined);
}

export async function failing(lab: AnyLab): Promise<string | undefined> {
  const check = await datastore(lab);
  return check?.result === 'stop' ? `${check.name}: ${check.value}` : undefined;
}
