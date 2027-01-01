import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { labDir } from '../paths.ts';
import { attempt } from '../shell.ts';
import { waitFor } from '../wait.ts';
import { kubeconfig, kubectl, tryKubectl } from './nodes.ts';

const manifest = (name: string) => readFile(join(labDir, 'k3s', 'manifests', name), 'utf8');

export async function startApps(): Promise<void> {
  await kubectl(['apply', '-f', '-'], await manifest('root.yaml'));
}

export async function installOlderChart(): Promise<void> {
  const result = await attempt('helm', [
    '--kubeconfig',
    kubeconfig,
    'upgrade',
    '--install',
    'podinfo',
    'oci://ghcr.io/stefanprodan/charts/podinfo',
    '--version',
    '6.15.0',
    '--namespace',
    'web',
    '--create-namespace',
    '--set',
    'replicaCount=1',
    '--set',
    'resources.requests.memory=16Mi',
  ]);
  if (result.code !== 0) throw new Error(`helm: ${result.stderr.trim()}`);
}

const newTag = 'ghcr.io/corentinth/it-tools:2024.10.22-7ca5933';
const oldTag = 'ghcr.io/corentinth/it-tools:2024.5.13-a0bc346';

export async function changeItToolsByHand(): Promise<void> {
  const deployment = ['deployment', 'it-tools', '-n', 'tools'];
  await waitFor(
    'the it-tools app in Argo CD',
    240,
    async () => (await tryKubectl(['get', 'application', 'it-tools', '-n', 'argocd'])).code === 0,
  );
  if ((await tryKubectl(['get', ...deployment])).code !== 0) {
    const operation = {
      operation: { initiatedBy: { username: 'alex' }, sync: { syncOptions: ['CreateNamespace=true'] } },
    };
    await kubectl([
      'patch',
      'application',
      'it-tools',
      '-n',
      'argocd',
      '--type',
      'merge',
      '-p',
      JSON.stringify(operation),
    ]);
    await waitFor('the first sync of it-tools', 240, async () => (await tryKubectl(['get', ...deployment])).code === 0);
  }
  const image = await kubectl(['get', ...deployment, '-o', 'jsonpath={.spec.template.spec.containers[0].image}']);
  if (image === newTag) await kubectl(['set', 'image', '-n', 'tools', 'deployment/it-tools', `it-tools=${oldTag}`]);
}
