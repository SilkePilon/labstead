import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { download } from './downloads.ts';
import { withLock } from './lock.ts';
import { needMemory } from './memory.ts';
import { hubHosts, startMirror } from './mirror.ts';
import { ensureNetwork, networkName } from './network.ts';
import { cacheDir, labDir, named } from './paths.ts';
import { attempt, docker, type RunOptions, run } from './shell.ts';
import { ensureKey } from './ssh.ts';
import { waitFor } from './wait.ts';

export const qemuImage = `${named('qemu')}:lab`;
export const vmSource = join(labDir, 'vm');
const baseVolume = named('vm-base-2');
const installer = named('vm-install');
const cloud = {
  name: 'debian-13-genericcloud-amd64.qcow2',
  folder: 'https://cloud.debian.org/images/cloud/trixie/latest',
};

export type Vm = {
  name: string;
  address: string;
  memory: number;
  expected: number;
  dockerPort: number;
  ports: number[];
};

const containerOf = (vm: Vm) => named(vm.name);
const volumeOf = (vm: Vm) => named(`${vm.name}-disk`);
export const dockerAddress = (vm: Vm) => `tcp://127.0.0.1:${vm.dockerPort}`;
export const dockerIn = (vm: Vm, args: string[], options?: RunOptions) =>
  run('docker', ['-H', dockerAddress(vm), ...args], options);
export const tryDockerIn = (vm: Vm, args: string[], options?: RunOptions) =>
  attempt('docker', ['-H', dockerAddress(vm), ...args], options);

export async function buildQemuImage(): Promise<void> {
  if ((await attempt('docker', ['image', 'inspect', qemuImage])).code === 0) return;
  await docker(['build', '-q', '-t', qemuImage, vmSource], { seconds: 900 });
}

async function buildBase(): Promise<void> {
  const check = await attempt('docker', [
    'run',
    '--rm',
    '--name',
    named('vm-check'),
    '-v',
    `${baseVolume}:/base`,
    qemuImage,
    'test',
    '-e',
    '/base/ready',
  ]);
  if (check.code === 0) return;
  const path = await download(`${cloud.folder}/${cloud.name}`, cloud.name);
  const seed = join(cacheDir, 'vm', 'seed');
  await mkdir(seed, { recursive: true });
  await writeFile(join(seed, 'meta-data'), 'instance-id: lab\nlocal-hostname: lab\n');
  await writeFile(
    join(seed, 'user-data'),
    (await readFile(join(vmSource, 'user-data'), 'utf8'))
      .replaceAll('@PUBLIC_KEY@', await ensureKey())
      .replace('@HUB_HOSTS@', hubHosts.join(' ')),
  );
  await attempt('docker', ['rm', '-f', installer]);
  await docker([
    'run',
    '-d',
    '--name',
    installer,
    '--network',
    networkName,
    '--device',
    '/dev/kvm',
    '--security-opt',
    'label=disable',
    '-v',
    `${vmSource}:/lab:ro`,
    '-v',
    `${seed}:/seed:ro`,
    '-v',
    `${path}:/source.qcow2:ro`,
    '-v',
    `${baseVolume}:/disks`,
    qemuImage,
    'bash',
    '/lab/linux.sh',
    'install',
    'lab',
    '2048',
    '22:22',
  ]);
  const ended = await attempt('docker', ['wait', installer], { seconds: 600 });
  if (ended.stdout.trim() !== '0') throw new Error('The small Linux machine could not be installed');
  await docker(['rm', installer]);
  await docker([
    'run',
    '--rm',
    '--name',
    named('vm-check'),
    '-v',
    `${baseVolume}:/base`,
    qemuImage,
    'touch',
    '/base/ready',
  ]);
}

export async function startVm(vm: Vm): Promise<void> {
  if (!(await vmRuns(vm))) await needMemory(vm.name, vm.expected);
  await ensureNetwork();
  await startMirror();
  if ((await attempt('docker', ['start', containerOf(vm)])).code !== 0) {
    await withLock('vm-base', 900, async () => {
      await buildQemuImage();
      await buildBase();
    });
    const ports = [vm.dockerPort, ...vm.ports];
    const forwards = [`${vm.dockerPort}:2375`, ...vm.ports.map((port) => `${port}:${port}`)];
    await docker([
      'run',
      '-d',
      '--name',
      containerOf(vm),
      '--hostname',
      vm.name,
      '--network',
      networkName,
      '--ip',
      vm.address,
      '--device',
      '/dev/kvm',
      '--security-opt',
      'label=disable',
      '--memory',
      `${vm.memory + 400}m`,
      '--cpus',
      '6',
      '--stop-timeout',
      '90',
      '-v',
      `${vmSource}:/lab:ro`,
      '-v',
      `${baseVolume}:/base:ro`,
      '-v',
      `${volumeOf(vm)}:/disks`,
      ...ports.flatMap((port) => ['-p', `127.0.0.1:${port}:${port}`]),
      qemuImage,
      'bash',
      '/lab/linux.sh',
      'run',
      vm.name,
      String(vm.memory),
      forwards.join(','),
    ]);
  }
  await waitFor(
    `the machine ${vm.name}`,
    120,
    async () => (await tryDockerIn(vm, ['version'], { seconds: 5 })).code === 0,
  );
}

export const vmRuns = async (vm: Vm) =>
  (await attempt('docker', ['inspect', '-f', '{{.State.Running}}', containerOf(vm)])).stdout.trim() === 'true';
export const vmMemory = (vm: Vm) => docker(['stats', '--no-stream', '--format', '{{.MemUsage}}', containerOf(vm)]);

export async function stopVm(vm: Vm): Promise<void> {
  await attempt('docker', ['stop', containerOf(vm)], { seconds: 120 });
}

export async function removeVm(vm: Vm): Promise<void> {
  await attempt('docker', ['rm', '-f', containerOf(vm)]);
  await attempt('docker', ['volume', 'rm', '-f', volumeOf(vm)]);
}

export async function removeVmBase(): Promise<void> {
  await attempt('docker', ['rm', '-f', installer]);
  await attempt('docker', ['volume', 'rm', '-f', baseVolume]);
  await attempt('docker', ['rmi', '-f', qemuImage]);
  await rm(join(cacheDir, 'vm'), { recursive: true, force: true });
}
