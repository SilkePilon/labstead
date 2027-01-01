import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { dockerPart } from './docker/index.ts';
import { removeGitServer } from './git/server.ts';
import { k3sPart } from './k3s/index.ts';
import { k8sPart } from './k8s/index.ts';
import { removeMirror } from './mirror.ts';
import { removeNetworkWhenUnused } from './network.ts';
import { osPart } from './os/index.ts';
import type { Part } from './part.ts';
import { cacheDir } from './paths.ts';
import { proxmoxPart } from './proxmox/index.ts';
import { removeVmBase } from './vm.ts';

const parts: Record<string, Part> = {
  docker: dockerPart,
  k3s: k3sPart,
  k8s: k8sPart,
  proxmox: proxmoxPart,
  os: osPart,
};
const actions = ['up', 'down', 'status', 'check', 'reset', 'purge'] as const;
type Action = (typeof actions)[number];

function usage(): never {
  console.error(`usage: lab <${actions.join('|')}> <${Object.keys(parts).join('|')}|all> [--with name,name]`);
  process.exit(2);
}

const [action, target, flag, list] = process.argv.slice(2);
if (!actions.includes(action as Action) || !target || (flag && (flag !== '--with' || !list))) usage();
if (target !== 'all' && !parts[target]) usage();

const options = list?.split(',') ?? [];
const chosen = target === 'all' ? Object.keys(parts) : [target];

for (const name of chosen) {
  const started = Date.now();
  try {
    if (action === 'status' || action === 'check') {
      const lines = await parts[name][action]();
      console.log([name, ...lines.map((line) => `  ${line}`)].join('\n'));
      if (lines.some((line) => line.startsWith('FAIL'))) process.exitCode = 1;
      continue;
    }
    await parts[name][action as 'up' | 'down' | 'reset' | 'purge'](options);
  } catch (error) {
    console.error(`${name}: ${action} failed. ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
    continue;
  }
  console.log(`${name}: ${action} done in ${Math.round((Date.now() - started) / 1000)} seconds`);
}

if (action === 'purge' && target === 'all' && !process.exitCode) {
  await removeGitServer();
  await removeMirror();
  await removeVmBase();
  await removeNetworkWhenUnused();
  for (const name of ['downloads', 'ssh', 'proxmox', 'lab.json'])
    await rm(join(cacheDir, name), { recursive: true, force: true });
}
