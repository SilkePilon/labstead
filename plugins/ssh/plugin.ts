import { definePlugin, type Lab, machine } from '@labstead/sdk';
import describe from './src/describe.sh';
import { type Described, readDescription } from './src/describe.ts';
import join from './src/join.sh';
import leave from './src/leave.sh';
import { readLogs } from './src/logs.ts';
import { wake } from './src/wake.ts';

interface Kept {
  described: Described;
  since: number;
  state: 'online' | 'offline' | 'stopped';
  asleep?: boolean;
}
const HOUR = 3_600_000;
let describedAt = 0;

const away = new Set(['connect', 'timeout', 'refused', 'name']);
const codeOf = (error: unknown) => (error as { code?: string }).code ?? '';

async function ask(lab: Pick<Lab, 'ssh'>): Promise<Described> {
  const { out } = await lab.ssh.run('sh', { input: describe, timeout: '25s' });
  const described = readDescription(out, Date.now());
  if (!described.system) throw new Error('This system has no shell that Labstead can use');
  if (described.root === 'yes') return described;
  const became = await lab.ssh.run('true', { root: true, timeout: '20s' }).catch((error: unknown) => {
    if (codeOf(error) === 'denied' || codeOf(error) === 'login') return undefined;
    throw error;
  });
  return became?.code === 0 ? { ...described, root: 'yes', power: true } : described;
}

const cannotOf = ({ power, facts }: Described): string[] => [
  ...(power ? [] : ['reboot', 'shutdown']),
  ...(facts.type === 'physical' && facts.macs?.length ? [] : ['start']),
];

const become =
  'root() { if [ "$(id -u)" = 0 ]; then "$@"; elif command -v sudo >/dev/null 2>&1; then sudo -n "$@"; else doas -n "$@"; fi; }';

async function power(lab: Pick<Lab, 'ssh'>, command: 'reboot' | 'poweroff'): Promise<void> {
  const script = `${become}\nif [ "$(id -u)" != 0 ] && command -v sudo >/dev/null 2>&1; then sudo -n -l ${command} >/dev/null || exit 1; fi\n(sleep 2; root ${command}) >/dev/null 2>&1 &`;
  const options = { input: script, timeout: '20s' };
  const { code } = await lab.ssh.run('sh', { ...options, root: true }).catch((error: unknown) => {
    if (codeOf(error) !== 'denied') throw error;
    return lab.ssh.run('sh', options);
  });
  if (code !== 0) throw new Error('This needs root rights on the machine');
}

export default definePlugin({
  id: 'ssh',
  name: 'SSH',
  what: 'Any machine with an SSH server',
  about:
    'Connects a machine over SSH, with a key or a password. Gives its state, a terminal, files and logs, and lets other plugins read it and install its updates.',
  group: 'Machines',
  icon: 'terminal',
  sees: [machine],
  provides: { machine },
  rank: { machine: 40 },
  reach: ['local:9'],
  finds: { port: 22, mdns: ['_ssh._tcp', '_sftp-ssh._tcp'] },
  connect: {
    via: 'ssh',
    fields: {
      address: { type: 'address', example: '192.0.2.10' },
      user: { type: 'text', default: 'labstead', example: 'labstead' },
      key: { type: 'secret', optional: true, label: 'Private key' },
      password: { type: 'secret', optional: true },
      passphrase: { type: 'secret', optional: true, label: 'Passphrase of the key' },
      rootPassword: {
        type: 'secret',
        optional: true,
        label: 'Password for sudo',
        what: 'Only when it differs from the password of the user',
      },
      jump: { type: 'text', optional: true, label: 'Jump host', example: 'alex@192.0.2.1' },
      runs: {
        type: 'choice',
        choices: { always: 'Always on', sometimes: 'Sleeps or is switched off' },
        default: 'always',
        label: 'Usually',
      },
    },
    guide: {
      get: 'Create user and key',
      steps: [
        'Open a terminal on the machine',
        'Run the command below, it creates the user *labstead*',
        'Copy the key that it prints into *Private key*',
      ],
      access: 'Status, updates, reboot, disk health',
      why: 'The user may run a short list of commands as root and nothing else',
      commands: [
        {
          label: 'Create user and key',
          text: join.trim(),
          what: 'Creates the user labstead without a password, a new key, and a file with the allowed commands in /etc/sudoers.d.',
        },
        {
          label: 'Undo',
          text: leave.trim(),
          what: 'Removes the user, its key and the file with the allowed commands.',
        },
      ],
      docs: 'https://man.openbsd.org/ssh-keygen',
    },
    test: async (lab) => {
      const described = await ask(lab);
      const { os, name, root } = described;
      const notes: Record<Described['root'], string> = {
        yes: 'With root rights',
        some: 'With rights for updates',
        password: 'Password for sudo is missing',
        no: 'Without root rights',
      };
      return { name, version: os, about: notes[root], cannot: cannotOf(described) };
    },
  },
  collect: {
    machine: {
      every: '30s',
      run: async (lab) => {
        const kept = await lab.keep.get<Kept>('machine');
        const now = Date.now();
        let described = kept?.described;
        let state: Kept['state'] = 'online';
        try {
          if (!described || kept?.state !== 'online' || now - describedAt > HOUR) {
            described = await ask(lab);
            describedAt = now;
          } else await lab.ssh.run('true', { timeout: '15s' });
        } catch (error) {
          if (!described || !away.has(codeOf(error))) throw error;
          state = kept?.asleep || lab.config.runs === 'sometimes' ? 'stopped' : 'offline';
        }
        const since = kept?.state === state ? kept.since : now;
        const next: Kept = { described, since, state, ...(state !== 'online' && kept?.asleep ? { asleep: true } : {}) };
        if (JSON.stringify(next) !== JSON.stringify(kept)) await lab.keep.set('machine', next);
        const cannot = [...cannotOf(described), ...(state === 'online' ? [] : ['run', 'terminal', 'files', 'logs'])];
        return {
          machine: {
            type: 'physical',
            ...described.facts,
            id: 'machine',
            name: described.name,
            state,
            since,
            ...(cannot.length > 0 ? { cannot } : {}),
          },
        };
      },
    },
  },
  actions: {
    reboot: {
      on: 'machine',
      when: { state: ['online'] },
      run: async (lab) => {
        await power(lab, 'reboot');
        lab.refresh('machine');
      },
    },
    shutdown: {
      on: 'machine',
      when: { state: ['online'] },
      run: async (lab) => {
        await power(lab, 'poweroff');
        const kept = await lab.keep.get<Kept>('machine');
        if (kept) await lab.keep.set('machine', { ...kept, asleep: true });
      },
    },
    start: {
      name: 'Wake up',
      on: 'machine',
      when: { state: ['offline', 'stopped'] },
      timeout: '4m',
      run: async (lab, { item }) => {
        const kept = await lab.keep.get<Kept>('machine');
        const macs = item.macs ?? kept?.described.facts.macs ?? [];
        if (macs.length === 0) throw new Error('The MAC address of this machine is not known');
        lab.step('Sending the wake-up packet…');
        await wake(lab, macs, item.ips ?? kept?.described.facts.ips ?? []);
        lab.step('Waiting for the machine…');
        const until = Date.now() + 3 * 60_000;
        while (Date.now() < until) {
          await lab.sleep('5s');
          const { code } = await lab.ssh.run('true', { timeout: '5s' }).catch(() => ({ code: 1 }));
          if (code !== 0) continue;
          lab.refresh('machine');
          return;
        }
        throw new Error(
          'The machine did not wake up within 3 minutes. Wake on LAN has to be on in its BIOS and its system',
        );
      },
    },
  },
  logs: { on: ['machine'], read: (lab, { query }) => readLogs(lab, query) },
  terminal: { on: ['machine'], open: (lab, { cols, rows }) => lab.ssh.shell({ cols, rows }) },
  runner: { on: ['machine'], run: (lab, { command, options }) => lab.ssh.stream(command, options) },
  files: {
    on: ['machine'],
    read: (lab, { path }) => lab.ssh.read(path),
    write: (lab, { path, data }) => lab.ssh.write(path, data),
  },
});
