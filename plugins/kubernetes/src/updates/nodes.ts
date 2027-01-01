import { HostError } from '@labstead/sdk';
import { cordon, drain } from '../act/machines.ts';
import { workloads } from '../act/rollout.ts';
import { type AnyLab, change, find, listAll, statusOf } from '../api/client.ts';
import { conditionOf, type Thing } from '../api/objects.ts';
import { pathOf, resources } from '../api/resources.ts';
import { theCluster } from '../live/cluster.ts';
import { slimPod, slimWorkload } from '../live/slim.ts';
import type { Node, Workload } from '../live/types.ts';
import { isServer } from '../read/distro.ts';
import { isSystemSpace } from '../read/groups.ts';
import { problemOf } from '../read/words.ts';
import { failing } from './checks.ts';
import { compareVersions, readVersion, type Version } from './versions.ts';

export const MARK = 'labstead/update';
const NODE_LIMIT = 900_000;
const SETTLE = '20s';
const CALM_LIMIT = 300_000;

export const sameVersion = (a: string, b: string): boolean => {
  const [one, two] = [readVersion(a), readVersion(b)];
  return Boolean(one && two && compareVersions(one, two) === 0);
};

const lost = (error: unknown) => {
  const status = statusOf(error);
  return status === undefined || status >= 500 || status === 401 || status === 429;
};
export async function patient<T>(lab: AnyLab, work: () => Promise<T>, limit = 300_000): Promise<T> {
  const startedAt = Date.now();
  for (;;) {
    try {
      return await work();
    } catch (error) {
      if (!lost(error) || Date.now() - startedAt > limit) throw error;
      await lab.sleep(3000);
    }
  }
}

const nodePath = (name: string) => pathOf(resources.nodes, undefined, name);

export function orderNodes(version: Version): { todo: Node[]; all: Node[] } {
  const { all } = theCluster().reflectors.nodes;
  const todo = all
    .filter((node) => !sameVersion(node.version, version.text))
    .sort((a, b) => Number(isServer(b)) - Number(isServer(a)) || a.name.localeCompare(b.name));
  return { todo, all };
}

async function waitVersion(lab: AnyLab, name: string, version: string): Promise<void> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < NODE_LIMIT) {
    const node = await patient(lab, () => lab.get<Thing>(nodePath(name)));
    if (
      sameVersion(node.status?.nodeInfo?.kubeletVersion ?? '', version) &&
      conditionOf(node, 'Ready')?.status === 'True'
    )
      return;
    await lab.sleep(3000);
  }
  throw new HostError('timeout', `${name} does not run ${version} after 15 minutes`);
}

type Part = Pick<Workload, 'kind' | 'space' | 'name'>;
const isReady = ({ wanted, ready }: Workload) => ready >= wanted;
const systemParts = (): Workload[] => {
  const { deployments, statefulSets, daemonSets } = theCluster().reflectors;
  return [...deployments.all, ...statefulSets.all, ...daemonSets.all].filter(({ space }) => isSystemSpace(space));
};

async function sick(lab: AnyLab, parts: Part[]): Promise<string | undefined> {
  for (const { kind, space, name } of parts) {
    const thing = await find(lab, workloads[kind]!, space, name);
    if (!thing) continue;
    const { wanted, ready, updated, current, selector } = slimWorkload(kind)(thing);
    if (current && ready >= wanted && updated >= wanted) continue;
    const labels = Object.entries(selector)
      .map((pair) => pair.join('='))
      .join(',');
    const pods = (await listAll(lab, resources.pods, { space, labels })).map(slimPod);
    const problem = pods.map((pod) => problemOf(pod, Date.now())).find(Boolean);
    return `${name} does not work anymore${problem ? `. ${problem}` : ''}`;
  }
  return undefined;
}

async function waitCalm(lab: AnyLab, parts: Part[]): Promise<void> {
  let problem: string | undefined;
  const startedAt = Date.now();
  while (Date.now() - startedAt < CALM_LIMIT) {
    problem = await failing(lab)
      .then((found) => found ?? sick(lab, parts))
      .catch(() => 'The cluster does not answer');
    if (!problem) return;
    await lab.sleep(3000);
  }
  throw new HostError('service', `The update stopped. ${problem}`);
}

const release = (lab: AnyLab, node: Node) =>
  patient(lab, () =>
    change(lab, nodePath(node.name), {
      metadata: { annotations: { [MARK]: null } },
      ...(node.cordoned ? {} : { spec: { unschedulable: null } }),
    }),
  );

async function giveBack(lab: AnyLab, node: Node): Promise<void> {
  const now = await lab.get<Thing>(nodePath(node.name)).catch(() => undefined);
  const untouched =
    now?.status?.nodeInfo?.kubeletVersion === node.version && conditionOf(now, 'Ready')?.status === 'True';
  if (untouched) await release(lab, node);
  else lab.note(`${node.name} stays closed for apps until it is healthy`);
}

export async function eachNode(
  lab: AnyLab,
  version: Version,
  upgrade: (node: Node, first: boolean) => Promise<void>,
): Promise<void> {
  const { todo, all } = orderNodes(version);
  const away = all.filter(({ ready }) => ready !== 'yes');
  if (away.length > 0)
    throw new HostError(
      'input',
      `${away.map(({ name }) => name).join(', ')} is offline. Every machine has to be online`,
    );
  const moves = all.length > 1 && todo.some((node) => readVersion(node.version)?.minor !== version.minor);
  const parts = systemParts().filter((part) => part.wanted > 0 && isReady(part));
  for (const [index, node] of todo.entries()) {
    const said = (text: string) => lab.step(`${node.name}: ${text}`, index / todo.length);
    const others = all.some((one) => one.name !== node.name && !one.cordoned);
    const mark = `${version.text} ${node.cordoned ? 'keep' : 'open'}`;
    await change(lab, nodePath(node.name), { metadata: { annotations: { [MARK]: mark } } });
    try {
      if (moves && others) {
        said('apps are moving away');
        await drain(lab, node.name, { keepSite: true });
      } else if (others) await cordon(lab, node.name, true);
      said('the new version is being installed');
      await upgrade(node, index === 0);
      said('waiting until it is back');
      await waitVersion(lab, node.name, version.text);
      lab.print(`${node.name} runs ${version.text}`);
      await release(lab, node);
      said('system parts are being checked');
      if (isServer(node)) await lab.sleep(SETTLE);
      await waitCalm(lab, parts);
    } catch (error) {
      await giveBack(lab, node);
      throw error;
    }
    lab.step(`${node.name} runs ${version.text}`, (index + 1) / todo.length);
  }
}

export async function finishUpdates(lab: AnyLab): Promise<void> {
  for (const node of theCluster().reflectors.nodes.all) {
    const [version, then] = (node.marks[MARK] ?? '').split(' ');
    if (!version || node.ready !== 'yes' || !sameVersion(version, node.version)) continue;
    await change(lab, nodePath(node.name), {
      metadata: { annotations: { [MARK]: null } },
      ...(then === 'open' ? { spec: { unschedulable: null } } : {}),
    });
  }
}
