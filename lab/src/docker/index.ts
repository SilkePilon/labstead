import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { stopMirrorWhenUnused } from '../mirror.ts';
import { addresses, removeNetworkWhenUnused } from '../network.ts';
import type { Part } from '../part.ts';
import { cacheDir } from '../paths.ts';
import { attempt, docker } from '../shell.ts';
import { readState, updateState } from '../state.ts';
import { startActivity, stopActivity } from './activity.ts';
import { optionalApps, setUpApps } from './apps/index.ts';
import { checkDocker } from './check.ts';
import { chooseStacks } from './groups.ts';
import {
  container,
  engine,
  folders,
  hostName,
  hostRuns,
  inside,
  localPort,
  startHost,
  tryEngine,
  tryInside,
  volumes,
} from './host.ts';
import { pullImages } from './images.ts';
import { loadSecrets } from './secrets.ts';
import { seedAppData, writeStacks } from './seed.ts';
import { startStacks } from './stacks.ts';
import { leaveUnusedVolumes, loseNotesFile, notesProjectRuns, startPlainContainer, stopFileBrowser } from './states.ts';

async function up(extra: string[]): Promise<void> {
  const before = (await readState()).docker?.groups ?? [];
  const groups = [...new Set<string>([...before, ...extra])];
  const stacks = chooseStacks(groups);
  await startHost();
  const secrets = await loadSecrets();
  await updateState((state) => {
    state.docker = {
      ...state.docker,
      host: hostName,
      address: addresses.docker,
      api: { tcp: `tcp://127.0.0.1:${localPort(2375)}`, socket: join(folders.socket, 'docker.sock') },
      stacks: { onThisPc: folders.stacks, onTheHost: '/opt/stacks' },
      groups,
    };
  });
  await pullImages(stacks);
  await seedAppData(secrets);
  const wanted = (await notesProjectRuns()) ? stacks.filter((stack) => stack !== 'notes') : stacks;
  await writeStacks(wanted, secrets);
  await startStacks(wanted);
  await startPlainContainer();
  await loseNotesFile();
  await stopFileBrowser();
  await leaveUnusedVolumes();
  await setUpApps(stacks, secrets);
  await startActivity();
}

async function removeGroups(groups: string[]): Promise<void> {
  chooseStacks(groups);
  for (const group of groups) {
    await tryInside(['docker', 'compose', '-f', `/opt/stacks/${group}/compose.yaml`, 'down', '--volumes']);
    await rm(join(folders.stacks, group), { recursive: true, force: true });
  }
  await updateState((state) => {
    state.docker.groups = state.docker.groups.filter((group: string) => !groups.includes(group));
    for (const { app, stack } of optionalApps) if (groups.includes(stack)) delete state.docker.apps?.[app];
  });
}

async function down(groups: string[] = []): Promise<void> {
  if (groups.length > 0) return removeGroups(groups);
  await stopActivity();
  await attempt('docker', ['stop', container], { seconds: 150 });
  await stopMirrorWhenUnused();
}

async function reset(): Promise<void> {
  await stopActivity();
  await startHost();
  const containers = (await engine(['ps', '-aq'])).split('\n').filter(Boolean);
  if (containers.length > 0) await engine(['rm', '-f', ...containers]);
  const unused = (await engine(['volume', 'ls', '-q'])).split('\n').filter(Boolean);
  if (unused.length > 0) await engine(['volume', 'rm', ...unused]);
  await tryEngine(['network', 'prune', '-f']);
  await inside(['sh', '-c', 'rm -rf /opt/appdata/* /opt/stacks/* /srv/media/*']);
  await updateState((state) => {
    delete state.docker;
  });
  await down();
}

async function purge(): Promise<void> {
  await stopActivity();
  if (await hostRuns()) await inside(['sh', '-c', 'rm -rf /opt/stacks/*']);
  await attempt('docker', ['rm', '-f', '-v', container]);
  for (const volume of Object.values(volumes)) await attempt('docker', ['volume', 'rm', '-f', volume]);
  await rm(join(cacheDir, 'docker'), { recursive: true, force: true });
  await updateState((state) => {
    delete state.docker;
  });
  await stopMirrorWhenUnused();
  await removeNetworkWhenUnused();
}

async function status(): Promise<string[]> {
  if (!(await hostRuns())) return ['stopped'];
  const list = await engine(['ps', '-a', '--format', '{{.Names}}\t{{.Status}}\t{{.Image}}']);
  const memory = await docker(['stats', '--no-stream', '--format', '{{.MemUsage}}', container]);
  return [`running, memory ${memory}`, ...list.split('\n').sort()];
}

export const dockerPart: Part = { up, down, reset, purge, status, check: checkDocker };
