import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { Agent, request } from 'node:https';
import { join } from 'node:path';
import { runChecks } from '../check.ts';
import { download } from '../downloads.ts';
import { withLock } from '../lock.ts';
import { needMemory } from '../memory.ts';
import { addresses, ensureNetwork, networkName, removeNetworkWhenUnused } from '../network.ts';
import type { Part } from '../part.ts';
import { cacheDir, labDir, named } from '../paths.ts';
import { attempt, docker } from '../shell.ts';
import { ensureKey, keyFile, ssh } from '../ssh.ts';
import { newSecret, readState, updateState } from '../state.ts';
import { buildQemuImage, qemuImage, vmSource } from '../vm.ts';
import { waitFor } from '../wait.ts';

const iso = { name: 'proxmox-ve_9.2-1.iso', url: 'https://enterprise.proxmox.com/iso/proxmox-ve_9.2-1.iso' };
const container = named('proxmox');
const installer = named('proxmox-install');
const volume = named('proxmox-disks');
const ports = { api: 28006, ssh: 22022 };
const source = join(labDir, 'proxmox');
const answerFile = join(cacheDir, 'proxmox', 'answer.toml');
const apiUrl = `https://127.0.0.1:${ports.api}`;

const isRunning = async (name: string) =>
  (await attempt('docker', ['inspect', '-f', '{{.State.Running}}', name])).stdout.trim() === 'true';

async function checksum(): Promise<string> {
  const response = await fetch(`${iso.url}.sha256`);
  return (await response.text()).trim().split(/\s+/)[0];
}

async function runMachine(name: string, mode: string, mounts: string[] = []): Promise<void> {
  await docker([
    'run',
    '-d',
    '--name',
    name,
    '--hostname',
    'pve',
    '--network',
    networkName,
    '--ip',
    addresses.proxmox,
    '--device',
    '/dev/kvm',
    '--security-opt',
    'label=disable',
    '--memory',
    '4700m',
    '--cpus',
    '6',
    '--stop-timeout',
    '120',
    '-p',
    `127.0.0.1:${ports.api}:8006`,
    '-p',
    `127.0.0.1:${ports.ssh}:22`,
    '-v',
    `${volume}:/disks`,
    '-v',
    `${vmSource}:/lab:ro`,
    '-v',
    `${join(source, 'machine.sh')}:/machine.sh:ro`,
    ...mounts,
    qemuImage,
    'bash',
    '/machine.sh',
    mode,
  ]);
}

async function remoteScript(file: string, seconds: number): Promise<string> {
  const script = await readFile(join(source, file));
  const result = await ssh(
    'root',
    ports.ssh,
    `echo ${script.toString('base64')} | base64 -d > /root/lab.sh && bash /root/lab.sh; code=$?; rm -f /root/lab.sh; exit $code`,
    seconds,
  );
  if (result.code !== 0)
    throw new Error(`${file} failed on Proxmox VE: ${(result.stderr || result.stdout).trim().slice(-600)}`);
  return result.stdout;
}

const sshReady = (seconds: number) =>
  waitFor(
    'SSH on Proxmox VE',
    seconds,
    async () => (await ssh('root', ports.ssh, 'systemctl is-active pvedaemon')).code === 0,
  );

async function powerOff(name: string): Promise<void> {
  if (!(await isRunning(name))) return;
  await ssh('root', ports.ssh, 'poweroff', 15);
  await attempt('timeout', ['90', 'docker', 'wait', name], { seconds: 95 });
  await attempt('docker', ['stop', '-t', '5', name]);
}

async function install(): Promise<void> {
  const isoPath = await download(iso.url, iso.name, await checksum());
  const password = newSecret();
  const answer = (await readFile(join(source, 'answer.toml'), 'utf8'))
    .replace('@ROOT_PASSWORD@', password)
    .replace('@PUBLIC_KEY@', await ensureKey());
  await mkdir(join(cacheDir, 'proxmox'), { recursive: true });
  await writeFile(answerFile, answer, { mode: 0o644 });
  await attempt('docker', ['rm', '-f', installer, container]);
  console.log('installing Proxmox VE');
  await runMachine(installer, 'install', ['-v', `${isoPath}:/source.iso:ro`, '-v', `${answerFile}:/answer.toml:ro`]);
  const ended = await attempt('docker', ['wait', installer], { seconds: 1500 });
  if (ended.stdout.trim() !== '0')
    throw new Error(
      `The installation stopped: ${(await attempt('docker', ['logs', '--tail', '20', installer])).stderr}`,
    );
  await docker(['rm', installer]);
  console.log('preparing guests and tokens');
  await runMachine(installer, 'prepare');
  await sshReady(300);
  await remoteScript('prepare.sh', 900);
  const tokens = JSON.parse((await remoteScript('tokens.sh', 60)).trim().split('\n').at(-1)!);
  await waitFor('QEMU guest agent', 240, async () => (await ssh('root', ports.ssh, 'qm agent 100 ping')).code === 0);
  await powerOff(installer);
  await docker(['rm', '-f', installer]);
  await updateState((state) => {
    state.proxmox = {
      node: 'pve',
      url: apiUrl,
      networkUrl: `https://${addresses.proxmox}:8006`,
      username: 'root@pam',
      password,
      ssh: { address: '127.0.0.1', port: ports.ssh, username: 'root', privateKey: keyFile },
      tokens: {
        reader: { id: tokens.reader['full-tokenid'], secret: tokens.reader.value },
        admin: { id: tokens.admin['full-tokenid'], secret: tokens.admin.value },
      },
      guests: {
        100: 'media (VM, running)',
        101: 'desktop (VM, stopped)',
        200: 'dns (LXC, running)',
        201: 'docs (LXC, stopped)',
      },
    };
  });
}

function askApi(path: string, token = 'reader'): Promise<any> {
  return readState().then(
    ({ proxmox }) =>
      new Promise((done, fail) => {
        const { id, secret } = proxmox.tokens[token];
        const sent = request(
          `${apiUrl}/api2/json${path}`,
          {
            agent: new Agent({ rejectUnauthorized: false }),
            headers: { authorization: `PVEAPIToken=${id}=${secret}` },
            timeout: 8000,
          },
          (response) => {
            let text = '';
            response.on('data', (chunk) => (text += chunk));
            response.on('end', () =>
              response.statusCode === 200
                ? done(JSON.parse(text).data)
                : fail(new Error(`Proxmox VE answered ${response.statusCode}`)),
            );
          },
        );
        sent.on('timeout', () => sent.destroy(new Error('Proxmox VE gave no answer')));
        sent.on('error', fail);
        sent.end();
      }),
  );
}

async function up(): Promise<void> {
  if (!(await isRunning(container))) await needMemory('proxmox', 2600);
  await ensureNetwork();
  await withLock('vm-base', 900, buildQemuImage);
  if (!(await readState()).proxmox?.tokens) await install();
  if ((await attempt('docker', ['start', container])).code !== 0) await runMachine(container, 'run');
  await waitFor('Proxmox VE API', 240, () => askApi('/version'));
  await waitFor(
    'the guests of Proxmox VE',
    180,
    async () =>
      (await askApi('/cluster/resources?type=vm')).filter((guest: any) => guest.status === 'running').length === 2,
  );
  await waitFor('the guest agent', 120, () => askApi('/nodes/pve/qemu/100/agent/get-osinfo', 'admin'));
}

async function reset(): Promise<void> {
  await attempt('docker', ['rm', '-f', container]);
  await attempt('docker', [
    'run',
    '--rm',
    '--name',
    named('proxmox-clean'),
    '-v',
    `${volume}:/disks`,
    qemuImage,
    'rm',
    '-f',
    '/disks/work.qcow2',
  ]);
}

async function purge(): Promise<void> {
  await attempt('docker', ['rm', '-f', container, installer]);
  await attempt('docker', ['volume', 'rm', '-f', volume]);
  await updateState((state) => {
    delete state.proxmox;
  });
  await removeNetworkWhenUnused();
}

const checkProxmox = () =>
  runChecks([
    ['reader token', async () => (await askApi('/version')).version],
    [
      'guests',
      async () =>
        (await askApi('/cluster/resources?type=vm'))
          .map((guest: any) => `${guest.name} ${guest.status}`)
          .sort()
          .join(', '),
    ],
    ['admin token', async () => (await askApi('/access/permissions', 'admin'))['/']['VM.PowerMgmt'] === 1],
    ['reader may not start guests', async () => !(await askApi('/access/permissions'))['/']['VM.PowerMgmt']],
    [
      'guest agent in media',
      async () => (await askApi('/nodes/pve/qemu/100/agent/get-osinfo', 'admin')).result['pretty-name'],
    ],
    [
      'updates waiting',
      async () =>
        Number(
          (
            await ssh(
              'root',
              ports.ssh,
              'apt-get update -qq; apt list --upgradable 2>/dev/null | grep -c upgradable',
              90,
            )
          ).stdout,
        ),
    ],
  ]);

async function status(): Promise<string[]> {
  if (!(await isRunning(container))) return ['stopped'];
  const memory = await docker(['stats', '--no-stream', '--format', '{{.MemUsage}}', container]);
  const { version } = await askApi('/version');
  const guests = (await askApi('/cluster/resources?type=vm')) as {
    vmid: number;
    name: string;
    type: string;
    status: string;
  }[];
  return [
    `Proxmox VE ${version}, memory ${memory}`,
    ...guests.map((guest) => `${guest.vmid} ${guest.name} ${guest.type} ${guest.status}`),
  ];
}

export const proxmoxPart: Part = { up, down: () => powerOff(container), reset, purge, status, check: checkProxmox };
