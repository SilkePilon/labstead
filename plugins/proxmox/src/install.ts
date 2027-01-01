import { HostError, type Item } from '@labstead/sdk';
import { read } from './api.ts';
import { ready } from './basics.ts';
import { memory } from './memory.ts';
import type { ProxmoxLab } from './options.ts';
import { ownId } from './places.ts';
import { rebootNode } from './power.ts';
import { needSsh, quote, sshRun, sshStream } from './ssh.ts';
import { compareVersions, newestKernel } from './versions.ts';

const UNIT = 'labstead-update';
const LOG = '/var/log/labstead-update.log';
const END = 'labstead-update ended with ';
const RECONNECTS = 60;

const script = [
  'export DEBIAN_FRONTEND=noninteractive LC_ALL=C',
  'apt-get update',
  'apt-get -y -o APT::Status-Fd=1 -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold dist-upgrade',
  `echo "${END}$?"`,
].join('; ');

const begin = [
  `if systemctl is-active -q ${UNIT}; then echo 'An update already runs on this node' >&2; exit 1; fi`,
  `systemctl reset-failed ${UNIT} 2>/dev/null`,
  `systemd-run --quiet --collect --unit=${UNIT} -p StandardOutput=truncate:${LOG} -p StandardError=append:${LOG} /bin/sh -c ${quote(script)}`,
].join('; ');

const followFrom = (line: number) =>
  `pid=$(systemctl show -p MainPID --value ${UNIT}); if [ "$pid" -gt 0 ]; then tail -n +${line} --pid="$pid" -f ${LOG}; else tail -n +${line} ${LOG}; fi`;

const phases: Record<string, string> = { dlstatus: 'Downloading packages…', pmstatus: 'Installing packages…' };

class Progress {
  readonly #lab: ProxmoxLab;
  readonly last: string[] = [];
  seen = 0;
  code: number | undefined;
  #told = -1;

  constructor(lab: ProxmoxLab) {
    this.#lab = lab;
  }

  take(line: string): void {
    this.seen++;
    if (line.startsWith(END)) {
      this.code = Number(line.slice(END.length));
      return;
    }
    const [, phase, percent] = /^(dlstatus|pmstatus):[^:]*(?::[^:]+)?:(\d+(?:\.\d+)?):/.exec(line) ?? [];
    if (!phase) {
      if (!line.trim()) return;
      this.#lab.print(line);
      this.last.push(line.trim());
      if (this.last.length > 12) this.last.shift();
      return;
    }
    const text = line.slice(line.indexOf(percent!) + percent!.length + 1);
    if (phase === 'pmstatus' && /^(?:Unpacking|Configuring|Installed|Removing)\b/.test(text)) this.#lab.print(text);
    const done = Math.floor(Number(percent));
    if (done === this.#told) return;
    this.#told = done;
    this.#lab.step(phases[phase]!, done);
  }
}

async function watch(lab: ProxmoxLab, node: string, progress: Progress): Promise<void> {
  let rest = '';
  for await (const chunk of sshStream(lab, node, followFrom(progress.seen + 1), { timeout: '2h' })) {
    if (!('out' in chunk)) continue;
    const lines = (rest + chunk.out).split('\n');
    rest = lines.pop()!;
    for (const line of lines) progress.take(line);
  }
}

async function upgrade(lab: ProxmoxLab, node: string): Promise<void> {
  const started = await sshRun(lab, node, begin, { timeout: '30s' });
  if (started.code !== 0) throw new HostError('service', started.err.trim() || 'The update did not start');
  lab.step('Refreshing the package list…');
  const progress = new Progress(lab);
  for (let tries = 0; progress.code === undefined; tries++) {
    if (tries > RECONNECTS) throw new HostError('connect', `${node} does not answer. The update goes on, see ${LOG}`);
    if (tries > 0) await lab.sleep('3s');
    await watch(lab, node, progress).catch((error) => {
      lab.signal.throwIfAborted();
      lab.log('The connection broke during the update', error instanceof Error ? error.message : error);
    });
  }
  if (progress.code !== 0) throw new HostError('service', progress.last.slice(-4).join('\n'));
  lab.step('Packages installed', 100);
}

async function afterwards(lab: ProxmoxLab, node: string): Promise<void> {
  const installed = await read<
    { Package: string; OldVersion?: string; CurrentState?: string; RunningKernel?: string }[]
  >(lab, `/nodes/${node}/apt/versions`, {}, '60s');
  const running = installed.find(({ RunningKernel }) => RunningKernel)?.RunningKernel ?? '';
  const newest = newestKernel(installed);
  if (!newest || compareVersions(newest, running) <= 0) return;
  if (lab.settings.reboot) await rebootNode(lab, node);
  else lab.step(`Kernel ${newest} starts at the next reboot`);
}

let turn: Promise<unknown> = Promise.resolve();

export async function installUpdate(lab: ProxmoxLab, item: Item): Promise<void> {
  await ready(lab);
  const [type, node = ''] = ownId(item, lab.connection.id).split('/');
  if (type !== 'packages')
    throw new HostError('denied', 'A new major release is installed by hand. Open the official guide');
  await needSsh(lab, 'Installing updates');
  const before = turn;
  const mine = (async () => {
    await before.catch(() => {});
    lab.signal.throwIfAborted();
    const online = memory.members.filter((member) => member.online).length;
    if (memory.members.length > 1 && online * 2 <= memory.members.length)
      throw new HostError('denied', 'The cluster has no quorum. Bring the other nodes back first');
    lab.step(`Updating ${node}…`);
    await upgrade(lab, node);
    await afterwards(lab, node);
  })();
  turn = mine;
  await mine;
  lab.refresh();
}
