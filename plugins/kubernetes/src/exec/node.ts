import { HostError, type RunChunk, type RunOptions } from '@labstead/sdk';
import { type AnyLab, clear, explain, find, statusOf } from '../api/client.ts';
import type { Thing } from '../api/objects.ts';
import { pathOf, resources } from '../api/resources.ts';
import { digest } from '../digest.ts';
import { ownSpace, theCluster } from '../live/cluster.ts';
import type { Pod } from '../live/types.ts';
import { isOwnTool } from '../read/units.ts';
import { imageProblem } from '../read/words.ts';
import { execText, type Place } from './exec.ts';

const LABELS = { 'app.kubernetes.io/name': 'labstead', 'app.kubernetes.io/component': 'node' };
export const SMALL_IMAGE = 'public.ecr.aws/docker/library/busybox:1.37';
const IDLE = 600;
const READY_LIMIT = 90;
const enter = ['nsenter', '-t', '1', '-m', '-u', '-i', '-n', '-p', '--'];
const keepAlive = `touch /tmp/used; while ls /tmp/busy.* >/dev/null 2>&1 || [ $(($(date +%s) - $(stat -c %Y /tmp/used))) -lt ${IDLE} ]; do sleep 15; done`;

const isHelper = ({ labels, ready }: Pod) =>
  ready && labels['app.kubernetes.io/component'] === 'helper' && labels['app.kubernetes.io/name'] === 'labstead';

const present = /(^|\/)(mirrored-library-)?(busybox|alpine):/;
async function imagesFor(lab: AnyLab, node: string): Promise<string[]> {
  const found = await find(lab, resources.nodes, undefined, node);
  const names: string[] = (found?.status?.images ?? []).flatMap(({ names: list = [] }: { names?: string[] }) => list);
  const here = names.find((name) => present.test(name) && !name.includes('@'));
  return here ? [here, SMALL_IMAGE] : [SMALL_IMAGE];
}

const podFor = (name: string, space: string, node: string, image: string) => ({
  apiVersion: 'v1',
  kind: 'Pod',
  metadata: { name, namespace: space, labels: LABELS },
  spec: {
    nodeName: node,
    hostPID: true,
    hostNetwork: true,
    restartPolicy: 'Never',
    automountServiceAccountToken: false,
    enableServiceLinks: false,
    terminationGracePeriodSeconds: 0,
    tolerations: [{ operator: 'Exists' }],
    containers: [
      {
        name: 'node',
        image,
        command: ['sh', '-c', keepAlive],
        securityContext: { privileged: true },
        resources: { requests: { cpu: '5m', memory: '8Mi' } },
      },
    ],
  },
});

const refused = /violates PodSecurity|admission webhook|denied the request|SecurityContextConstraint/;
function explainRefusal(error: unknown, space: string): Error {
  const known = explain(error);
  if (refused.test(known.message)) {
    return new HostError(
      'denied',
      `The namespace ${space} does not allow pods with full access to a machine. Switch on the helper in the Helm chart, or use a namespace with the label pod-security.kubernetes.io/enforce=privileged`,
    );
  }
  return known;
}

async function ownPod(lab: AnyLab, node: string): Promise<Place> {
  const space = (await ownSpace(lab)) ?? 'kube-system';
  const name = `labstead-node-${digest(node).slice(0, 10)}`;
  const path = pathOf(resources.pods, space, name);
  const images = await imagesFor(lab, node);
  let created = false;
  for (let second = 0; second < READY_LIMIT; second++) {
    const pod = await find<Thing>(lab, resources.pods, space, name);
    const phase = pod?.status?.phase;
    const waiting = pod?.status?.containerStatuses?.[0]?.state?.waiting;
    if (phase === 'Running' && !pod?.metadata.deletionTimestamp) return { space, pod: name, container: 'node' };
    if (/ErrImage|ImagePull/.test(waiting?.reason ?? '')) {
      await lab.delete(path).catch(() => {});
      images.shift();
      if (images.length > 0) continue;
      throw new HostError('service', `The helper on ${node} cannot start. ${imageProblem(waiting.message ?? '')}`);
    }
    if (!pod) {
      try {
        await lab.post(pathOf(resources.pods, space), podFor(name, space, node, images[0]!));
        created = true;
      } catch (error) {
        if (statusOf(error) !== 409) throw explainRefusal(error, space);
      }
    } else if ((phase === 'Succeeded' || phase === 'Failed') && !pod.metadata.deletionTimestamp) {
      if (created && phase === 'Failed')
        throw new HostError(
          'service',
          `The helper on ${node} was refused. ${pod.status?.message ?? pod.status?.reason ?? ''}`.trim(),
        );
      await clear(lab.delete(path));
    }
    await lab.sleep(second < 5 ? 400 : 1000);
  }
  throw new HostError('timeout', `The helper on ${node} does not start`);
}

export async function placeOn(lab: AnyLab, node: string): Promise<Place> {
  const cluster = theCluster();
  await cluster.ready(lab);
  const known = cluster.reflectors.nodes.all.find(({ name }) => name === node);
  if (!known) throw new HostError('missing', `There is no machine ${node}`);
  if (known.system.startsWith('Talos'))
    throw new HostError('input', 'Talos Linux has no shell. It is managed with talosctl');
  const helper = cluster.reflectors.pods.all.find((pod) => pod.node === node && isHelper(pod));
  return helper ? { space: helper.space, pod: helper.name, container: 'helper' } : ownPod(lab, node);
}

const assigned = (env: Record<string, string> | undefined) =>
  Object.entries(env ?? {}).map(([name, value]) => `${name}=${value}`);

export async function* runOn(
  lab: AnyLab,
  node: string,
  command: string,
  options: RunOptions = {},
): AsyncGenerator<RunChunk> {
  const place = await placeOn(lab, node);
  const keep =
    place.container === 'node'
      ? ['sh', '-c', 'touch /tmp/used /tmp/busy.$$; "$@"; code=$?; rm -f /tmp/busy.$$; exit $code', 'run']
      : [];
  yield* execText(lab, place, [...keep, ...enter, 'env', ...assigned(options.env), 'sh', '-c', command], options);
}

export async function runOnce(
  lab: AnyLab,
  node: string,
  command: string,
  options: RunOptions = {},
): Promise<{ code: number; out: string; err: string }> {
  const result = { code: 0, out: '', err: '' };
  for await (const chunk of runOn(lab, node, command, options)) {
    if ('code' in chunk) result.code = chunk.code;
    else if ('out' in chunk) result.out += chunk.out;
    else result.err += chunk.err;
  }
  return result;
}

export async function besideNode(lab: AnyLab, node: string, command: string): Promise<void> {
  let err = '';
  for await (const chunk of execText(lab, await placeOn(lab, node), ['sh', '-c', `touch /tmp/used; ${command}`])) {
    if ('err' in chunk) err += chunk.err;
    if ('code' in chunk && chunk.code !== 0)
      throw new HostError('service', `${node}: ${err.trim().split('\n').at(-1)}`);
  }
}

export const loginOn = [
  ...enter,
  'sh',
  '-c',
  'cd; if command -v bash >/dev/null 2>&1; then exec bash -l; else exec sh -l; fi',
];

export async function sweep(lab: AnyLab): Promise<void> {
  const done = theCluster().reflectors.pods.all.filter(
    (pod) => isOwnTool(pod) && pod.owner?.kind !== 'Job' && (pod.phase === 'Succeeded' || pod.phase === 'Failed'),
  );
  for (const { space, name } of done) await lab.delete(pathOf(resources.pods, space, name));
}
