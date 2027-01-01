import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { addresses } from '../network.ts';
import { cacheDir, labDir, named } from '../paths.ts';
import { attempt, run } from '../shell.ts';
import { newSecret, readState, updateState } from '../state.ts';
import { dockerIn, startVm, tryDockerIn, type Vm } from '../vm.ts';
import { waitFor } from '../wait.ts';

const image = 'registry.rancher.com/rancher/k3s:v1.36.6-k3s1';
const network = 'rack';
export const nodes = [
  { name: 'rack-1', address: '10.88.0.11', role: 'server' },
  { name: 'rack-2', address: '10.88.0.12', role: 'agent' },
  { name: 'rack-3', address: '10.88.0.13', role: 'agent' },
] as const;
export const kubeconfig = join(cacheDir, 'k3s', 'kubeconfig');
export const ports = { api: 26443, http: 21080, https: 21443, argocd: 21081 };
export const vm: Vm = {
  name: 'k3s',
  address: addresses.k3s,
  memory: 3072,
  expected: 2500,
  dockerPort: 22376,
  ports: Object.values(ports),
};

export const kubectl = (args: string[], input?: string) =>
  run('kubectl', ['--kubeconfig', kubeconfig, ...args], { input });
export const tryKubectl = (args: string[], input?: string) =>
  attempt('kubectl', ['--kubeconfig', kubeconfig, ...args], { input });

type Node = (typeof nodes)[number];

async function createNode(node: Node, token: string): Promise<void> {
  const server = node.role === 'server';
  await dockerIn(
    vm,
    [
      'create',
      '--name',
      node.name,
      '--hostname',
      node.name,
      '--privileged',
      '--restart',
      'unless-stopped',
      '--init',
      '--entrypoint',
      '/bin/sh',
      '--network',
      network,
      '--ip',
      node.address,
      '--tmpfs',
      '/run',
      '--tmpfs',
      '/var/run',
      '-v',
      `${node.name}:/var/lib/rancher/k3s`,
      '-e',
      `K3S_TOKEN=${token}`,
      ...(server
        ? [
            '-p',
            `${ports.api}:6443`,
            '-p',
            `${ports.http}:80`,
            '-p',
            `${ports.https}:443`,
            '-p',
            `${ports.argocd}:30081`,
          ]
        : ['-e', `K3S_URL=https://${nodes[0].address}:6443`]),
      image,
      '/etc/node.sh',
      node.role,
      '--node-name',
      node.name,
      '--node-ip',
      node.address,
      '--disable-default-registry-endpoint',
      ...(server
        ? ['--system-default-registry', 'registry.rancher.com', '--tls-san', '127.0.0.1', '--tls-san', addresses.k3s]
        : []),
    ],
    { seconds: 600 },
  );
  await dockerIn(vm, ['cp', '-q', join(labDir, 'k3s', 'manifests', 'etc', 'rancher'), `${node.name}:/etc/`]);
  await dockerIn(vm, ['cp', '-q', join(labDir, 'k3s', 'manifests', 'node.sh'), `${node.name}:/etc/node.sh`]);
  await dockerIn(vm, ['start', node.name]);
}

async function writeKubeconfig(): Promise<void> {
  const text = await waitFor('k3s kubeconfig', 120, async () => {
    const found = await tryDockerIn(vm, ['exec', nodes[0].name, 'cat', '/etc/rancher/k3s/k3s.yaml']);
    return found.code === 0 && found.stdout.includes('client-key-data') && found.stdout;
  });
  await mkdir(join(cacheDir, 'k3s'), { recursive: true });
  await writeFile(
    kubeconfig,
    text.replace('127.0.0.1:6443', `127.0.0.1:${ports.api}`).replaceAll('default', named('k3s')),
    { mode: 0o600 },
  );
  await chmod(kubeconfig, 0o600);
}

const allReady = async () => {
  const list = await tryKubectl(['get', 'nodes', '--no-headers']);
  return list.stdout.split('\n').filter((line) => / Ready /.test(line)).length === nodes.length;
};

export async function startNodes(): Promise<void> {
  await startVm(vm);
  const token = (await readState()).k3s?.token ?? newSecret(16);
  await updateState((state) => {
    state.k3s = { ...state.k3s, token };
  });
  if ((await tryDockerIn(vm, ['network', 'inspect', network])).code !== 0)
    await dockerIn(vm, ['network', 'create', '--subnet', '10.88.0.0/24', network]);
  for (const node of nodes) {
    if ((await tryDockerIn(vm, ['start', node.name])).code !== 0) await createNode(node, token);
  }
  await writeKubeconfig();
  await waitFor('k3s nodes', 240, allReady);
}
