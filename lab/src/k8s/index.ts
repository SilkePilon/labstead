import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createAccess } from '../access.ts';
import { runChecks } from '../check.ts';
import { download } from '../downloads.ts';
import { createRepo, deleteRepo, startGitServer, stopGitServer } from '../git/server.ts';
import { stopMirrorWhenUnused } from '../mirror.ts';
import { addresses, removeNetworkWhenUnused } from '../network.ts';
import type { Part } from '../part.ts';
import { cacheDir, labDir, named } from '../paths.ts';
import { attempt, docker, run } from '../shell.ts';
import { readState, updateState } from '../state.ts';
import { dockerAddress, dockerIn, removeVm, startVm, stopVm, type Vm, vmMemory, vmRuns } from '../vm.ts';
import { waitFor } from '../wait.ts';

const fluxVersion = 'v2.9.6';
const ports = { api: 26444, http: 21180 };
const vm: Vm = {
  name: 'k8s',
  address: addresses.k8s,
  memory: 3072,
  expected: 2800,
  dockerPort: 22377,
  ports: Object.values(ports),
};
const nodes = ['shelf-control-plane', 'shelf-worker', 'shelf-worker2'];
const kubeconfig = join(cacheDir, 'k8s', 'kubeconfig');
const source = join(labDir, 'k8s');

const kind = (args: string[], input?: string) =>
  run('kind', args, { env: { DOCKER_HOST: dockerAddress(vm), KUBECONFIG: kubeconfig }, input, seconds: 600 });
const kubectl = (args: string[], input?: string) => run('kubectl', ['--kubeconfig', kubeconfig, ...args], { input });
const tryKubectl = (args: string[]) => attempt('kubectl', ['--kubeconfig', kubeconfig, ...args]);
const items = async (type: string) => JSON.parse(await kubectl(['get', type, '-A', '-o', 'json'])).items as any[];
const readyOf = (item: any) => item?.status?.conditions?.find((condition: any) => condition.type === 'Ready')?.status;

async function createCluster(): Promise<void> {
  const existing = await kind(['get', 'clusters']);
  if (!existing.split('\n').includes('shelf'))
    await kind(['create', 'cluster', '--config', '-'], await readFile(join(source, 'manifests', 'kind.yaml'), 'utf8'));
  for (const node of nodes) {
    await dockerIn(vm, ['exec', node, 'mkdir', '-p', '/etc/containerd/certs.d/docker.io']);
    await dockerIn(vm, [
      'cp',
      '-q',
      join(source, 'manifests', 'hosts.toml'),
      `${node}:/etc/containerd/certs.d/docker.io/hosts.toml`,
    ]);
  }
  const text = await kind(['get', 'kubeconfig', '--name', 'shelf']);
  await mkdir(join(cacheDir, 'k8s'), { recursive: true });
  await writeFile(kubeconfig, `${text.replace('0.0.0.0', '127.0.0.1').replaceAll('kind-shelf', named('k8s'))}\n`, {
    mode: 0o600,
  });
}

async function installFlux(): Promise<void> {
  const manifest = await download(
    `https://github.com/fluxcd/flux2/releases/download/${fluxVersion}/install.yaml`,
    `flux-${fluxVersion}.yaml`,
  );
  await kubectl(['apply', '--server-side', '--force-conflicts', '-f', manifest]);
  await kubectl([
    'scale',
    '-n',
    'flux-system',
    '--replicas=0',
    'deployment/image-reflector-controller',
    'deployment/image-automation-controller',
  ]);
  for (const name of ['source-controller', 'kustomize-controller', 'helm-controller']) {
    await kubectl(['rollout', 'status', '-n', 'flux-system', `deployment/${name}`, '--timeout=280s']);
  }
  await kubectl(['apply', '-f', join(source, 'manifests', 'source.yaml')]);
}

async function up(): Promise<void> {
  await startGitServer();
  await createRepo('fleet', join(source, 'repo'));
  await startVm(vm);
  if (!(await readState()).k8s?.ready) {
    await createCluster();
    await installFlux();
    const tokens = await createAccess(kubeconfig);
    await updateState((state) => {
      state.k8s = { kubeconfig, api: `https://127.0.0.1:${ports.api}`, nodes, tokens, ready: true };
    });
  }
  await waitFor(
    'k8s nodes',
    240,
    async () =>
      (await tryKubectl(['get', 'nodes', '--no-headers'])).stdout.split('\n').filter((line) => / Ready /.test(line))
        .length === nodes.length,
  );
}

async function down(): Promise<void> {
  await stopVm(vm);
  const k3sRuns = (await docker(['ps', '-q', '--filter', 'name=^labstead-k3s$'])) !== '';
  if (!k3sRuns) await stopGitServer();
  await stopMirrorWhenUnused();
}

async function reset(): Promise<void> {
  await removeVm(vm);
  await deleteRepo('fleet');
  await rm(join(cacheDir, 'k8s'), { recursive: true, force: true });
  await updateState((state) => {
    delete state.k8s;
  });
  await stopMirrorWhenUnused();
}

async function purge(): Promise<void> {
  await reset();
  await removeNetworkWhenUnused();
}

async function status(): Promise<string[]> {
  if (!(await vmRuns(vm))) return ['stopped'];
  const sections = await Promise.all([
    vmMemory(vm).then((memory) => `running, memory ${memory}`),
    tryKubectl(['get', 'nodes', '--no-headers']).then((result) => result.stdout.trim()),
    tryKubectl(['get', 'kustomizations,helmreleases', '-A', '--no-headers']).then((result) => result.stdout.trim()),
  ]);
  return sections.join('\n').split('\n');
}

const check = () =>
  runChecks([
    ['nodes', async () => (await items('nodes')).map((node) => node.status.nodeInfo.kubeletVersion).join(' ')],
    ['node metrics', async () => (await kubectl(['top', 'nodes', '--no-headers'])).split('\n').length === 3],
    ['Git source is ready', async () => readyOf((await items('gitrepositories'))[0]) === 'True'],
    [
      'recipes fails',
      async () => readyOf((await items('kustomizations')).find((item) => item.metadata.name === 'recipes')) === 'False',
    ],
    [
      'homepage is suspended',
      async () => (await items('kustomizations')).find((item) => item.metadata.name === 'homepage').spec.suspend,
    ],
    [
      'Helm releases',
      async () =>
        (await items('helmreleases'))
          .map((item) => `${item.metadata.name} ${item.status.history?.[0]?.chartVersion}`)
          .join(', '),
    ],
    [
      'volumes',
      async () => (await items('persistentvolumeclaims')).filter((item) => item.status.phase === 'Bound').length,
    ],
  ]);

export const k8sPart: Part = { up, down, reset, purge, status, check };
