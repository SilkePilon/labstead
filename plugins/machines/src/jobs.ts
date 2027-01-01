import { nextRun } from './cron.ts';
import { some } from './facts.ts';
import { blocksOf, linesOf, type Sections } from './rounds.ts';

export interface Job {
  key: string;
  name: string;
  state: 'scheduled' | 'running' | 'succeeded' | 'failed';
  enabled: boolean;
  every?: number;
  schedule?: string;
  nextAt?: number;
  lastAt?: number;
  took?: number;
  problem?: string;
  timer?: boolean;
}
export interface Broken {
  unit: string;
  what: string;
  why: string;
  since?: number;
}

const spans: Record<string, number> = {
  us: 0.001,
  ms: 1,
  s: 1000,
  min: 60_000,
  h: 3_600_000,
  d: 86_400_000,
  w: 604_800_000,
  month: 2_629_800_000,
  y: 31_557_600_000,
};
export function spanOf(text: string | undefined): number | undefined {
  let total = 0;
  for (const [, amount, unit] of (text ?? '').matchAll(/([\d.]+)\s*(us|ms|s|min|h|d|w|month|y)\b/g))
    total += Number(amount) * spans[unit!]!;
  return total || undefined;
}
export function timeOf(text: string | undefined): number | undefined {
  const [, date, time] = /(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)/.exec(text ?? '') ?? [];
  return date ? Date.parse(`${date}T${time}Z`) : undefined;
}

const ofTheSystem = new RegExp(
  `^(${[
    'systemd-.*',
    'apt-.*',
    'dpkg-db-backup',
    'man-db.*',
    'mandb.*',
    'logrotate.*',
    'fstrim',
    'e2scrub.*',
    'motd-news',
    'update-notifier-.*',
    'fwupd-refresh',
    'dnf.*',
    'raid-check',
    'mdcheck.*',
    'mdmonitor.*',
    'mlocate.*',
    'plocate.*',
    'updatedb',
    'unbound-anchor',
    'ua-timer',
    'apport.*',
    'archlinux-keyring.*',
    'shadow',
    'snapd.*',
    'pacman.*',
    'btrfs-.*',
    'check-battery',
    'backup-.*',
    'podman-auto-update',
    'rpm-ostree.*',
    'bootc-.*',
    'flatpak.*',
    'pve-daily-update',
    'zfs-scrub.*',
    'zfs-trim.*',
    'phpsessionclean',
    'ntpsec.*',
    'exim4.*',
    'sysstat.*',
    'atop.*',
    'chkrootkit',
    'grub-.*',
    'launchpadlib.*',
    'ureadahead.*',
    'packagekit.*',
    'kwsupport.*',
    'suse.*',
    'drkonqi.*',
    'sync-clock',
    'setroubleshoot.*',
  ].join('|')})$`,
);
const cronOfTheSystem =
  /^(e2scrub_all|sysstat|popularity-contest|anacron|0hourly|raid-check|zfsutils-linux|mdadm|php|ntpsec|geoipupdate|pveupdate|placeholder|cron\.(hourly|daily|weekly|monthly))$/;

const failures: Record<string, string> = {
  'exit-code': 'The service ended with an error',
  signal: 'The service was stopped by a signal',
  'core-dump': 'The service crashed',
  timeout: 'The service took too long to start or stop',
  'oom-kill': 'Out of memory',
  watchdog: 'The service stopped responding',
  'start-limit-hit': 'The service failed too often in a short time',
  resources: 'The service could not be started',
  protocol: 'The service did not start as expected',
};
const whyOf = (block: Map<string, string>) => {
  const result = block.get('Result') ?? '';
  const code = block.get('ExecMainStatus');
  return result === 'exit-code' && code && code !== '0'
    ? `Exit code ${code}`
    : (failures[result] ?? 'The service failed');
};

function timers(sections: Sections, bootedAt: number | undefined, all: boolean): Job[] {
  const services = new Map(blocksOf(linesOf(sections, 'services')).map((block) => [block.get('Id') ?? '', block]));
  return blocksOf(linesOf(sections, 'timers')).flatMap((block) => {
    const name = (block.get('Id') ?? '').replace(/\.timer$/, '');
    const service = services.get(block.get('Unit') ?? '');
    const result = service?.get('Result');
    const lastAt = timeOf(service?.get('ExecMainStartTimestamp')) ?? timeOf(block.get('LastTriggerUSec'));
    const endedAt = timeOf(service?.get('ExecMainExitTimestamp'));
    const failed = service?.get('ActiveState') === 'failed' || (result !== undefined && result !== 'success');
    if (!name || (!all && ofTheSystem.test(name) && !failed)) return [];
    const running =
      /^(active|activating)$/.test(service?.get('ActiveState') ?? '') && endedAt === undefined && lastAt !== undefined;
    const after = spanOf(block.get('NextElapseUSecMonotonic'));
    const calendar = /OnCalendar=([^;]+?) ;/.exec(block.get('TimersCalendar') ?? '')?.[1];
    return some<Job>({
      key: block.get('Id')!,
      name,
      state: running ? 'running' : failed ? 'failed' : lastAt ? 'succeeded' : 'scheduled',
      enabled: block.get('ActiveState') === 'active',
      every: spanOf(/On(?:UnitActive|UnitInactive)USec=([^;]+) ;/.exec(block.get('TimersMonotonic') ?? '')?.[1]),
      schedule: calendar,
      nextAt: timeOf(block.get('NextElapseUSecRealtime')) ?? (after && bootedAt ? bootedAt + after : undefined),
      lastAt,
      took: lastAt && endedAt && endedAt >= lastAt ? endedAt - lastAt : undefined,
      problem: failed && service ? whyOf(service) : undefined,
      timer: true,
    });
  });
}

const commandName = (command: string) => {
  const parts = command
    .split(/\s*(?:&&|\|\||;|\|)\s*/)
    .filter((part) => part && !/^(cd|test|\[|sleep|command|export|if|\.|source)\b/.test(part));
  const words = (parts[0] ?? command)
    .split(/\s+/)
    .filter(
      (word) =>
        !/^\w+=/.test(word) &&
        !/^(sudo|nice|ionice|env|flock|timeout|chronic|-\S+|\d+\w?)$/.test(word.split('/').at(-1)!),
    );
  const [first = command, second] = words;
  const name = first.split('/').at(-1)!;
  return /^(sh|bash|zsh|python3?|perl|php|node|docker|ruby)$/.test(name) && second
    ? `${name} ${second.split('/').at(-1)}`
    : name;
};

function crons(sections: Sections, offset: number, now: number, all: boolean): Job[] {
  const jobs: Job[] = [];
  const used = new Map<string, number>();
  let owner = '';
  let file = '';
  for (const line of linesOf(sections, 'cron')) {
    const [, from, name] = /^(file|user) (\S+)$/.exec(line) ?? [];
    if (from) {
      owner = from === 'user' ? name! : '';
      file = from === 'file' ? name! : '';
      continue;
    }
    const text = line.trim();
    const pattern = /^(@\w+|\S+\s+\S+\s+\S+\s+\S+\s+\S+)\s+(.*)$/;
    const [, rule, rest] = pattern.exec(text) ?? [];
    if (!rule || !rest || rule === '@reboot') continue;
    const command = owner ? rest : rest.replace(/^\S+\s+/, '');
    const fileName = file.split('/').at(-1)!;
    const isMain = file === '' || file === '/etc/crontab';
    const title = isMain ? commandName(command) : fileName;
    if (
      !all &&
      (cronOfTheSystem.test(title) ||
        /run-parts|\/usr\/(lib|libexec)\/(sysstat|atrun|save-entropy)|periodic|adjkerntz|newsyslog/.test(command))
    )
      continue;
    const count = (used.get(title) ?? 0) + 1;
    used.set(title, count);
    jobs.push(
      some<Job>({
        key: `cron:${title}${count > 1 ? `:${count}` : ''}`,
        name: count > 1 ? `${title} ${count}` : title,
        state: 'scheduled',
        enabled: true,
        schedule: rule,
        nextAt: nextRun(rule, now, offset),
      }),
    );
  }
  return jobs;
}

export interface JobsOptions {
  bootedAt?: number;
  offset: number;
  now: number;
  all: boolean;
}
export const readJobs = (sections: Sections, { bootedAt, offset, now, all }: JobsOptions): Job[] => [
  ...timers(sections, bootedAt, all),
  ...crons(sections, offset, now, all),
];

export function readBroken(sections: Sections): Broken[] {
  const timed = new Set(blocksOf(linesOf(sections, 'timers')).map((block) => block.get('Unit')));
  return blocksOf(linesOf(sections, 'failed')).flatMap((block) => {
    const unit = block.get('Id') ?? '';
    if (!unit || timed.has(unit)) return [];
    return some<Broken>({
      unit,
      what: block.get('Description') || unit,
      why: whyOf(block),
      since: timeOf(block.get('StateChangeTimestamp')),
    });
  });
}
