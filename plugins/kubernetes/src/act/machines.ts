import { HostError } from '@labstead/sdk';
import { type AnyLab, change, clear, explain, find, listAll, messageOf, statusOf } from '../api/client.ts';
import { conditionOf } from '../api/objects.ts';
import { pathOf, type Resource, resources } from '../api/resources.ts';
import { runOn } from '../exec/node.ts';
import { eachOf, theCluster } from '../live/cluster.ts';
import type { Node, Pod } from '../live/types.ts';
import { typeOf } from '../read/machines.ts';
import { localId, type Target } from '../target.ts';

const attachments: Resource = {
  group: 'storage.k8s.io',
  version: 'v1',
  plural: 'volumeattachments',
  kind: 'VolumeAttachment',
  spaced: false,
};
const REBOOT = 'labstead/reboot';
const EVICT_LIMIT = 900_000;
const BOOT_LIMIT = 900_000;

const nodePath = (name: string) => pathOf(resources.nodes, undefined, name);
export async function cordon(lab: AnyLab, name: string, off: boolean): Promise<void> {
  await change(lab, nodePath(name), { spec: { unschedulable: off || null } });
}

const isSite = ({ labels }: Pod) =>
  labels['app.kubernetes.io/name'] === 'labstead' && labels['app.kubernetes.io/component'] === undefined;
const isHere = ({ labels }: Pod) =>
  labels['app.kubernetes.io/name'] === 'labstead' && labels['app.kubernetes.io/component'] === 'node';
const isFixed = (pod: Pod) =>
  pod.owner?.kind === 'DaemonSet' || pod.owner?.kind === 'Node' || 'kubernetes.io/config.mirror' in pod.marks;

async function evict(lab: AnyLab, pod: Pod): Promise<void> {
  const path = pathOf(resources.pods, pod.space, pod.name, 'eviction');
  const startedAt = Date.now();
  let said = false;
  for (;;) {
    try {
      await lab.post(path, {
        apiVersion: 'policy/v1',
        kind: 'Eviction',
        metadata: { name: pod.name, namespace: pod.space },
      });
      break;
    } catch (error) {
      const status = statusOf(error);
      if (status === 404) return;
      if (status !== 429) throw explain(error);
      if (!said) lab.step(`${pod.name} waits, its disruption budget allows no stop now`);
      said = true;
      if (Date.now() - startedAt > EVICT_LIMIT)
        throw new HostError('timeout', `${pod.name} may not stop. ${messageOf(error)}`);
      await lab.sleep(5000);
    }
  }
  while (Date.now() - startedAt < EVICT_LIMIT) {
    const left = await find(lab, resources.pods, pod.space, pod.name);
    if (!left || left.metadata.uid !== pod.id) return;
    await lab.sleep(1500);
  }
  throw new HostError('timeout', `${pod.name} does not stop`);
}

async function waitVolumes(lab: AnyLab, name: string): Promise<void> {
  let said = false;
  for (let turn = 0; turn < 120; turn++) {
    const left = await listAll(lab, attachments).catch(() => []);
    if (!left.some(({ spec }) => spec?.nodeName === name)) return;
    if (!said) lab.step('Volumes are moving…');
    said = true;
    await lab.sleep(2000);
  }
  lab.note('Some volumes are still attached to the machine');
}

export async function drain(lab: AnyLab, name: string, options: { keepSite?: boolean } = {}): Promise<void> {
  const cluster = theCluster();
  await cluster.ready(lab);
  const others = cluster.reflectors.nodes.all.filter(
    (node) => node.name !== name && node.ready === 'yes' && !node.cordoned,
  );
  if (others.length === 0) throw new HostError('input', 'There is no other machine that can run the apps');
  const here = cluster.reflectors.pods.all.filter(
    (pod) => pod.node === name && pod.phase !== 'Succeeded' && pod.phase !== 'Failed' && !isHere(pod),
  );
  const moving = here.filter((pod) => !isFixed(pod) && !(options.keepSite && isSite(pod)));
  const alone = moving.filter(({ owner }) => !owner);
  if (alone.length > 0)
    throw new HostError(
      'input',
      `Nothing would start ${alone.map((pod) => pod.name).join(', ')} again on another machine. Remove them first`,
    );
  await cordon(lab, name, true);
  let done = 0;
  lab.step(`${moving.length} pods are moving…`, 0);
  await eachOf(
    [...moving].sort((a, b) => Number(isSite(a)) - Number(isSite(b))),
    async (pod) => {
      await evict(lab, pod);
      lab.print(`Pod ${pod.name} moved away from ${name}`);
      done++;
      lab.step(`${done} of ${moving.length} pods moved`, done / moving.length);
    },
  );
  await waitVolumes(lab, name);
}

const bootOf = async (lab: AnyLab, name: string) => {
  const node = await find(lab, resources.nodes, undefined, name);
  return {
    boot: node?.status?.nodeInfo?.bootID as string | undefined,
    ready: conditionOf(node, 'Ready')?.status === 'True',
  };
};

const switchOff = (how: 'reboot' | 'poweroff') =>
  `command -v systemctl >/dev/null 2>&1 || command -v ${how} >/dev/null 2>&1 || exit 7; (sleep 2; systemctl ${how} 2>/dev/null || ${how}) >/dev/null 2>&1 &`;

async function realMachine(lab: AnyLab, item: Target): Promise<Node> {
  const name = localId(lab, item);
  const cluster = theCluster();
  await cluster.ready(lab);
  const node = cluster.reflectors.nodes.all.find((one) => one.name === name);
  if (!node) throw new HostError('missing', `There is no machine ${name}`);
  if (typeOf(node) === 'container')
    throw new HostError('input', `${name} is a container. Restart it where the container runs`);
  return node;
}

async function send(lab: AnyLab, name: string, command: string): Promise<void> {
  for await (const chunk of runOn(lab, name, command))
    if ('code' in chunk && chunk.code !== 0) throw new HostError('service', `${name} refused the command`);
}

export async function reboot(lab: AnyLab, item: Target): Promise<void> {
  const node = await realMachine(lab, item);
  const { name } = node;
  const cluster = theCluster();
  const { boot = '' } = await bootOf(lab, name);
  const alone = !cluster.reflectors.nodes.all.some((one) => one.name !== name && one.ready === 'yes' && !one.cordoned);
  if (!alone) {
    await change(lab, nodePath(name), {
      metadata: { annotations: { [REBOOT]: `${boot}/${node.cordoned ? 'keep' : 'open'}` } },
    });
    await drain(lab, name, { keepSite: true });
  }
  lab.step(`${name} is rebooting…`);
  await send(lab, name, switchOff('reboot'));
  const startedAt = Date.now();
  while (Date.now() - startedAt < BOOT_LIMIT) {
    await lab.sleep(4000);
    const now = await bootOf(lab, name).catch(() => undefined);
    if (now?.ready && now.boot && now.boot !== boot) {
      await finishReboots(lab);
      return;
    }
  }
  throw new HostError('timeout', `${name} did not come back after 15 minutes`);
}

export async function shutdown(lab: AnyLab, item: Target): Promise<void> {
  const { name } = await realMachine(lab, item);
  await send(lab, name, switchOff('poweroff'));
}

export async function finishReboots(lab: AnyLab): Promise<void> {
  for (const node of theCluster().reflectors.nodes.all) {
    const [boot, then] = (node.marks[REBOOT] ?? '').split('/');
    if (!boot || boot === node.bootId || node.ready !== 'yes') continue;
    await clear(
      lab.patch(
        nodePath(node.name),
        {
          metadata: { annotations: { [REBOOT]: null } },
          ...(then === 'open' ? { spec: { unschedulable: null } } : {}),
        },
        { headers: { 'content-type': 'application/merge-patch+json' } },
      ),
    );
  }
}
