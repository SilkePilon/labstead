import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { runChecks } from '../check.ts';
import { stopMirrorWhenUnused } from '../mirror.ts';
import { addresses, removeNetworkWhenUnused } from '../network.ts';
import type { Part } from '../part.ts';
import { labDir } from '../paths.ts';
import { ensureKey, keyFile, ssh } from '../ssh.ts';
import { updateState } from '../state.ts';
import { dockerIn, removeVm, startVm, stopVm, tryDockerIn, type Vm, vmMemory, vmRuns } from '../vm.ts';
import { inParallel, waitFor } from '../wait.ts';
import { chooseMachines, type Machine, machines } from './machines.ts';

const vm: Vm = {
  name: 'os',
  address: addresses.os,
  memory: 2560,
  expected: 2000,
  dockerPort: 22378,
  ports: machines.map((machine) => machine.port),
};
const imageOf = (machine: Machine) => `os-${machine.name}:lab`;

async function build(machine: Machine): Promise<void> {
  if ((await tryDockerIn(vm, ['image', 'inspect', imageOf(machine)])).code === 0) return;
  const folder = join(labDir, 'os');
  const args = ['build', '-q', '-t', imageOf(machine), '-f', join(folder, `${machine.name}.Dockerfile`), folder];
  for (let attempt = 1; attempt <= 2; attempt++) {
    if ((await tryDockerIn(vm, args, { seconds: 600 })).code === 0) return;
    await pause(attempt * 3000);
  }
  await dockerIn(vm, args, { seconds: 600 });
}

async function start(machine: Machine, publicKey: string): Promise<void> {
  const container = machine.name;
  if ((await tryDockerIn(vm, ['start', container])).code !== 0) {
    await build(machine);
    await tryDockerIn(vm, ['rm', '-f', container]);
    await dockerIn(vm, [
      'run',
      '-d',
      '--name',
      container,
      '--hostname',
      machine.name.replaceAll('.', '-'),
      '--privileged',
      '--cgroupns',
      'private',
      '--restart',
      'unless-stopped',
      '--memory',
      '1g',
      '--tmpfs',
      '/run',
      '--tmpfs',
      '/run/lock',
      '--tmpfs',
      '/tmp',
      '-p',
      `${machine.port}:22`,
      imageOf(machine),
    ]);
    const script =
      'install -d -m 700 -o alex -g alex /home/alex/.ssh && cat > /home/alex/.ssh/authorized_keys && chown alex:alex /home/alex/.ssh/authorized_keys && chmod 600 /home/alex/.ssh/authorized_keys';
    await dockerIn(vm, ['exec', '-i', container, 'sh', '-c', script], { input: `${publicKey}\n` });
  }
  await waitFor(`SSH on ${machine.name}`, 90, async () => (await ssh('alex', machine.port, 'sudo -n true')).code === 0);
  await updateState((state) => {
    state.os = {
      ...state.os,
      username: 'alex',
      privateKey: keyFile,
      machines: { ...state.os?.machines, [machine.name]: { address: '127.0.0.1', port: machine.port } },
    };
  });
}

async function up(names: string[]): Promise<void> {
  const chosen = chooseMachines(names);
  await startVm(vm);
  const publicKey = await ensureKey();
  const failures: string[] = [];
  await inParallel(chosen, 4, async (machine) => {
    try {
      await start(machine, publicKey);
      console.log(`started ${machine.name}`);
    } catch (error) {
      failures.push(`${machine.name}: ${error instanceof Error ? error.message : error}`);
    }
  });
  if (failures.length > 0) throw new Error(failures.join('\n'));
}

async function down(names: string[]): Promise<void> {
  if (!(await vmRuns(vm))) return;
  if (names.length > 0) {
    await inParallel(chooseMachines(names), 6, async (machine) => {
      await tryDockerIn(vm, ['stop', '-t', '15', machine.name]);
    });
    if ((await dockerIn(vm, ['ps', '-q'])) !== '') return;
  }
  await stopVm(vm);
  await stopMirrorWhenUnused();
}

async function reset(names: string[]): Promise<void> {
  await startVm(vm);
  await inParallel(chooseMachines(names), 6, async (machine) => {
    await tryDockerIn(vm, ['rm', '-f', '-v', machine.name]);
    await updateState((state) => {
      delete state.os?.machines?.[machine.name];
    });
  });
  if ((await dockerIn(vm, ['ps', '-q'])) === '') await down([]);
}

async function purge(): Promise<void> {
  await removeVm(vm);
  await updateState((state) => {
    delete state.os;
  });
  await stopMirrorWhenUnused();
  await removeNetworkWhenUnused();
}

async function pendingUpdates(machine: Machine): Promise<number> {
  const result = await ssh('alex', machine.port, `sudo -n sh -c '${machine.pending.replaceAll("'", `'\\''`)}'`, 150);
  return Number(result.stdout.trim().split('\n').at(-1));
}

async function running(): Promise<Machine[]> {
  if (!(await vmRuns(vm))) return [];
  const names = (await dockerIn(vm, ['ps', '--format', '{{.Names}}'])).split('\n');
  return machines.filter((machine) => names.includes(machine.name));
}

async function status(): Promise<string[]> {
  const started = await running();
  if (started.length === 0) return ['stopped'];
  return [
    `running, memory ${await vmMemory(vm)}`,
    ...started.map((machine) => `${machine.name} on port ${machine.port}`),
  ];
}

async function check(): Promise<string[]> {
  const started = await running();
  if (started.length === 0) return ['FAIL  no machine is running'];
  return runChecks(started.map((machine) => [`${machine.name}, updates waiting`, () => pendingUpdates(machine)]));
}

export const osPart: Part = { up, down, reset, purge, status, check };
