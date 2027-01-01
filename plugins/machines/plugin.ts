import {
  bytes,
  choice,
  count,
  definePlugin,
  disk,
  flag,
  type Item,
  issue,
  job,
  machine,
  percent,
  pool,
  text,
  volume,
} from '@labstead/sdk';
import { quote, runAsRoot } from './src/act.ts';
import { followAll, settled } from './src/follow.ts';
import { disksOf, issuesOf, jobsOf, machineOf, poolsOf, volumesOf } from './src/items.ts';
import top from './src/script/top.sh';
import { readTop } from './src/top.ts';

type Held = Pick<Item, 'id' | 'from' | 'machine'>;
const unitOf = (item: Held) =>
  quote(
    String(item.from[0]?.id ?? item.id)
      .split(':')
      .slice(1)
      .join(':'),
  );
const machineFor = (item: Held) => {
  if (item.machine) return item.machine;
  throw new Error('The machine is not known');
};
const serviceOf = (unit: string) => `service=$(systemctl show -p Unit ${unit} | sed 's/^Unit=//'); `;

const poolCommand = (item: Held, work: 'start' | 'stop') => {
  const name = unitOf(item);
  const [scrub, state, btrfs] = work === 'start' ? ['', 'check', 'start'] : ['-s ', 'idle', 'cancel'];
  return `if [ -e /sys/block/${name}/md/sync_action ]; then echo ${state} | root tee /sys/block/${name}/md/sync_action >/dev/null
elif command -v zpool >/dev/null 2>&1 && zpool list ${name} >/dev/null 2>&1; then root zpool scrub ${scrub}${name}
else place=$(findmnt -rno TARGET -S LABEL=${name} | head -n 1); root btrfs scrub ${btrfs} "$place" >/dev/null; fi`;
};

export default definePlugin({
  id: 'machines',
  name: 'Machines',
  what: 'Processor, memory, disks and sensors',
  about:
    'Reads processor, disks and temperatures of every machine. On Docker it starts a small helper container with access to the machine.',
  group: 'Machines',
  standard: true,
  icon: 'server',
  sees: [machine],
  provides: { machine, disk, pool, volume, job, issue },
  rank: { machine: 60 },
  settings: {
    every: choice(
      { 10: '10 seconds', 15: '15 seconds', 30: '30 seconds', 60: '1 minute' },
      { default: '15', label: 'Interval' },
    ),
    smart: flag({ default: true, label: 'Disk health', what: 'Every 6 hours, without waking disks that sleep' }),
    systemJobs: flag({ default: false, label: 'System jobs', what: 'Also shows the timers that come with the system' }),
  },
  watch: followAll,
  collect: {
    live: {
      every: '15s',
      details: true,
      gives: ['machine'],
      run: async (lab) => {
        const read = (await settled(lab))?.filter(({ fresh }) => fresh);
        return { machine: (read ?? []).map(({ id, reader }) => machineOf(id, reader!.reading!)) as never };
      },
    },
    storage: {
      every: '1m',
      gives: ['disk', 'pool', 'volume'],
      run: async (lab) => {
        const read = await settled(lab);
        if (!read) return;
        return {
          disk: read.flatMap(({ id, reader }) => disksOf(id, reader!.reading!, reader!.smart)),
          pool: read.flatMap(({ id, reader }) => poolsOf(id, reader!.reading!)),
          volume: read.flatMap(({ id, reader }) => volumesOf(id, reader!.reading!)),
        };
      },
    },
    jobs: {
      every: '5m',
      gives: ['job', 'issue'],
      run: async (lab) => {
        const read = await settled(lab);
        if (!read) return;
        const now = Date.now();
        return {
          job: read.flatMap(({ id, reader }) => jobsOf(id, reader!, lab.settings.systemJobs, now)),
          issue: read.flatMap(({ id, reader }) => issuesOf(id, reader!, now)),
        };
      },
    },
  },
  actions: {
    reboot: {
      on: 'machine',
      run: async (lab, { item }) => {
        await runAsRoot(lab, item.id, '(sleep 2; root reboot) >/dev/null 2>&1 &');
      },
    },
    shutdown: {
      on: 'machine',
      run: async (lab, { item }) => {
        await runAsRoot(lab, item.id, '(sleep 2; root poweroff) >/dev/null 2>&1 &');
      },
    },
    run: {
      on: 'job',
      run: async (lab, { item }) => {
        await runAsRoot(lab, machineFor(item), `${serviceOf(unitOf(item))}root systemctl start --no-block "$service"`);
      },
    },
    stop: {
      on: 'job',
      when: { state: ['running'] },
      run: async (lab, { item }) => {
        await runAsRoot(lab, machineFor(item), `${serviceOf(unitOf(item))}root systemctl stop "$service"`);
      },
    },
    enable: {
      on: 'job',
      when: { enabled: [false] },
      run: async (lab, { item }) => {
        await runAsRoot(lab, machineFor(item), `root systemctl enable --now ${unitOf(item)}`);
      },
    },
    disable: {
      on: 'job',
      when: { enabled: [true] },
      run: async (lab, { item }) => {
        await runAsRoot(lab, machineFor(item), `root systemctl disable --now ${unitOf(item)}`);
      },
    },
    test: {
      on: 'disk',
      run: async (lab, { item, input }) => {
        const length = input.length === 'long' ? 'long' : 'short';
        await runAsRoot(lab, machineFor(item), `root smartctl -t ${length} ${quote(String(item.path))} >/dev/null`);
      },
    },
    check: {
      on: 'pool',
      run: async (lab, { item }) => {
        await runAsRoot(lab, machineFor(item), poolCommand(item, 'start'));
      },
    },
    stopCheck: {
      on: 'pool',
      run: async (lab, { item }) => {
        await runAsRoot(lab, machineFor(item), poolCommand(item, 'stop'));
      },
    },
    restartService: {
      name: 'Restart service',
      on: 'issue',
      icon: 'restart',
      permission: 'restart',
      busy: 'Restarting…',
      done: 'Restarted',
      run: async (lab, { item }) => {
        await runAsRoot(lab, machineFor(item), `root systemctl restart ${unitOf(item)}`);
      },
    },
  },
  questions: {
    consumers: {
      what: 'Programs that use the most processor time and memory on a machine',
      on: 'machine',
      output: {
        name: text({ label: 'Program' }),
        user: text({ optional: true }),
        cpu: percent({ label: 'CPU', what: 'Of one core' }),
        memory: bytes(),
        processes: count(),
      },
      list: true,
      cache: '10s',
      run: async (lab, { item }) => {
        const { out } = await lab.run(item!.id, 'sh', { input: top, timeout: '20s' });
        return readTop(out);
      },
    },
  },
});
