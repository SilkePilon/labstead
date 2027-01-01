import { type Check, runChecks } from '../check.ts';
import { call } from '../http.ts';
import { attempt } from '../shell.ts';
import { readState } from '../state.ts';
import { kubeconfig, kubectl, ports } from './nodes.ts';

const list = async (kind: string, namespace: string) =>
  JSON.parse(await kubectl(['get', kind, '-n', namespace, '-o', 'json'])).items as any[];

export async function checkK3s(): Promise<string[]> {
  const { k3s } = await readState();
  if (!k3s?.ready) return ['FAIL  the k3s part was never started'];
  const headers = { authorization: `Bearer ${k3s.argocd.token}` };
  const applications = async () =>
    (await call(`${k3s.argocd.url}/api/v1/applications`, { headers })).json.items as any[];
  const application = async (name: string) => (await applications()).find((item) => item.metadata.name === name).status;
  const pods = async (namespace: string, name: string) =>
    (await list('pods', namespace)).filter((pod) => pod.metadata.name.startsWith(name));
  const checks: Check[] = [
    ['nodes', async () => await kubectl(['get', 'nodes', '-o', 'jsonpath={.items[*].status.nodeInfo.kubeletVersion}'])],
    ['node metrics', async () => (await kubectl(['top', 'nodes', '--no-headers'])).split('\n').length === 3],
    ['Argo CD apps', async () => (await applications()).length],
    ['it-tools is out of sync', async () => (await application('it-tools')).sync.status === 'OutOfSync'],
    ['cyberchef is degraded', async () => (await application('cyberchef')).health.status === 'Degraded'],
    [
      'weather-sync is in a crash loop',
      async () =>
        (await pods('home', 'weather-sync')).some((pod) => pod.status.containerStatuses?.[0].restartCount > 1),
    ],
    [
      'podinfo chart is behind',
      async () =>
        JSON.parse((await attempt('helm', ['--kubeconfig', kubeconfig, 'list', '-n', 'web', '-o', 'json'])).stdout)[0]
          .chart,
    ],
    [
      'photo-index runs',
      async () => (await list('jobs', 'media')).map((job) => (job.status.failed ? 'failed' : 'done')).join(', '),
    ],
    [
      'volumes',
      async () =>
        (await kubectl(['get', 'pvc', '-A', '--no-headers'])).split('\n').filter((line) => line.includes('Bound'))
          .length,
    ],
    ['Traefik answers', async () => (await call(`http://127.0.0.1:${ports.http}/`, { accept: [404] })).status === 404],
    [
      'reader may not delete',
      async () =>
        (
          await attempt('kubectl', [
            '--kubeconfig',
            kubeconfig,
            'auth',
            'can-i',
            'delete',
            'pods',
            '--as',
            'system:serviceaccount:labstead:reader',
          ])
        ).stdout.trim() === 'no',
    ],
  ];
  return runChecks(checks);
}
