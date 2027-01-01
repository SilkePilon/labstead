import { app, definePlugin, event, job, machine, part, platform, text, unused, volume } from '@labstead/sdk';
import { joinNetwork } from './src/act/join.ts';
import { restart, start, stop } from './src/act/power.ts';
import { remove } from './src/act/remove.ts';
import { questions } from './src/ask/questions.ts';
import { runBeside, startBeside, stopBeside } from './src/beside/beside.ts';
import { collectContainers, collectRepos } from './src/collect/containers.ts';
import { collectJobs, runJob } from './src/collect/jobs.ts';
import { collectSizes, collectUnused, collectVolumes } from './src/collect/volumes.ts';
import { testConnection } from './src/connect.ts';
import { run } from './src/host/runner.ts';
import { install } from './src/install/install.ts';
import { planInstall } from './src/install/plan.ts';
import { uninstall } from './src/install/remove.ts';
import { platformInfo } from './src/platform.ts';
import { applySetup, finishSetup } from './src/setup/apply.ts';
import { checkFiles } from './src/setup/check.ts';
import { planSetup } from './src/setup/plan.ts';
import { listFiles, readSetup, revealVariable } from './src/setup/read.ts';
import { readFile, writeFile } from './src/talk/files.ts';
import { readInside } from './src/talk/inspect.ts';
import { readLogs } from './src/talk/logs.ts';
import { openTerminal } from './src/talk/terminal.ts';
import { watch } from './src/watch.ts';

export default definePlugin({
  id: 'docker',
  name: 'Docker',
  what: 'Containers, Compose projects and volumes',
  about: 'Shows and controls everything that runs in Docker or Podman, edits Compose files and installs updates.',
  group: 'Cluster',
  popular: 95,
  logo: 'docker',
  finds: [
    {
      sockets: [
        '/var/run/docker.sock',
        '$DOCKER_HOST',
        '/run/podman/podman.sock',
        '$XDG_RUNTIME_DIR/docker.sock',
        '$XDG_RUNTIME_DIR/podman/podman.sock',
      ],
    },
    { images: ['tecnativa/docker-socket-proxy', 'linuxserver/socket-proxy', 'wollomatic/socket-proxy'], port: 2375 },
  ],
  platform: platformInfo,
  connect: {
    via: 'docker',
    optional: true,
    fields: {
      address: {
        type: 'address',
        optional: true,
        label: 'Address',
        what: 'Left empty, the Docker socket of this machine is used',
        example: 'ssh://alex@nas.home.example',
      },
      ca: { type: 'secret', optional: true, label: 'CA certificate' },
      cert: { type: 'secret', optional: true, label: 'Client certificate' },
      key: { type: 'secret', optional: true, label: 'Client key' },
      sshKey: { type: 'secret', optional: true, label: 'SSH key' },
      sshPassphrase: { type: 'secret', optional: true, label: 'Passphrase of the key' },
      sshPassword: { type: 'secret', optional: true, label: 'SSH password' },
    },
    guide: {
      get: 'Find the address',
      steps: [
        'For this machine, mount */var/run/docker.sock* in the container of the site',
        'For another machine, enter *ssh://user@host* and an SSH key or password',
        'For a socket proxy, enter *tcp://host:2375*',
      ],
      access: 'Full control over containers',
      why: 'Docker has no smaller access. A socket proxy can limit it',
      wide: true,
      docs: 'https://docs.docker.com/engine/security/protect-access/',
    },
    test: testConnection,
  },
  provides: { platform, machine, app, part, volume, unused, event, job },
  rank: { machine: 20, app: 50 },
  collect: {
    containers: { every: '30s', gives: ['platform', 'machine', 'app', 'part'], run: collectContainers },
    jobs: { every: '5m', gives: ['job'], run: collectJobs },
    repos: { every: '1h', gives: ['app'], details: true, run: collectRepos },
    volumes: { every: '5m', gives: ['volume'], run: collectVolumes },
    sizes: { every: '6h', gives: ['volume'], details: true, run: collectSizes },
    unused: { every: '6h', gives: ['unused'], run: collectUnused },
  },
  watch,
  actions: {
    start: { on: ['app', 'part'], timeout: '15m', run: start },
    stop: { on: ['app', 'part'], timeout: '15m', run: stop },
    restart: { on: ['app', 'part'], timeout: '15m', run: restart },
    run: { on: 'job', timeout: '1h', run: runJob },
    joinNetwork: {
      on: 'part',
      name: 'Join network',
      what: 'Connects the container to a network, so that it can reach apps without an open port.',
      icon: 'network',
      permission: 'change',
      input: { network: text({ label: 'Network' }) },
      confirm: 'Connect {name} to another network?',
      busy: 'Connecting…',
      done: 'Connected',
      run: joinNetwork,
    },
    remove: { on: ['part', 'volume', 'unused'], timeout: '30m', run: remove },
  },
  inspect: { on: ['app', 'part'], read: readInside },
  setup: {
    on: ['app', 'part'],
    read: readSetup,
    plan: planSetup,
    apply: applySetup,
    after: finishSetup,
    reveal: revealVariable,
    files: listFiles,
    check: checkFiles,
  },
  questions,
  installer: { on: ['machine'], plan: planInstall, install, remove: uninstall },
  logs: { on: ['app', 'part'], all: true, read: readLogs },
  terminal: { on: ['app', 'part', 'machine'], open: openTerminal },
  files: { on: ['app', 'part', 'machine'], read: readFile, write: writeFile },
  runner: { on: ['machine', 'part'], run },
  beside: { on: ['part'], start: startBeside, run: runBeside, stop: stopBeside },
});
