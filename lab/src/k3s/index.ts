import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { createAccess } from '../access.ts';
import { createRepo, deleteRepo, startGitServer, stopGitServer } from '../git/server.ts';
import { stopMirrorWhenUnused } from '../mirror.ts';
import { removeNetworkWhenUnused } from '../network.ts';
import type { Part } from '../part.ts';
import { cacheDir, labDir } from '../paths.ts';
import { docker } from '../shell.ts';
import { readState, updateState } from '../state.ts';
import { removeVm, stopVm, vmMemory, vmRuns } from '../vm.ts';
import { argoCdAccess, installArgoCd } from './argocd.ts';
import { checkK3s } from './check.ts';
import { kubeconfig, nodes, ports, startNodes, tryKubectl, vm } from './nodes.ts';
import { changeItToolsByHand, installOlderChart, startApps } from './states.ts';

async function up(): Promise<void> {
  await startGitServer();
  await createRepo('homelab', join(labDir, 'k3s', 'repo'));
  await startNodes();
  const known = (await readState()).k3s;
  if (known?.ready) return changeItToolsByHand();
  await installArgoCd();
  const argocd = await argoCdAccess();
  await updateState((state) => {
    state.k3s = { ...state.k3s, argocd };
  });
  await startApps();
  await installOlderChart();
  await changeItToolsByHand();
  const tokens = await createAccess(kubeconfig);
  await updateState((state) => {
    state.k3s = {
      ...state.k3s,
      kubeconfig,
      api: `https://127.0.0.1:${ports.api}`,
      ingress: { http: `http://127.0.0.1:${ports.http}`, https: `https://127.0.0.1:${ports.https}` },
      nodes: nodes.map(({ name, address, role }) => ({ name, address, role })),
      tokens,
      ready: true,
    };
  });
}

async function k8sUsesGit(): Promise<boolean> {
  return (await docker(['ps', '-q', '--filter', 'name=^labstead-k8s$'])) !== '';
}

async function down(): Promise<void> {
  await stopVm(vm);
  if (!(await k8sUsesGit())) await stopGitServer();
  await stopMirrorWhenUnused();
}

async function reset(): Promise<void> {
  await removeVm(vm);
  await deleteRepo('homelab');
  await rm(join(cacheDir, 'k3s'), { recursive: true, force: true });
  await updateState((state) => {
    delete state.k3s;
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
    tryKubectl(['get', 'applications', '-n', 'argocd', '--no-headers']).then((result) => result.stdout.trim()),
  ]);
  return sections.join('\n').split('\n');
}

export const k3sPart: Part = { up, down, reset, purge, status, check: checkK3s };
