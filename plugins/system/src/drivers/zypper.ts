import { type Driver, type Package, type Pending, part, rowsOf } from '../driver.ts';

const attribute = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const sizeOf = (text: string) =>
  Number(attribute(/<install-summary[^>]*>/.exec(text)?.[0] ?? '', 'download-size')) || undefined;
const levels: Record<string, NonNullable<Pending['severity']>> = {
  low: 'low',
  moderate: 'medium',
  important: 'high',
  critical: 'critical',
};
const order = ['low', 'medium', 'high', 'critical'] as const;

function read(text: string): Pending {
  const packages: Package[] = [];
  const planned = part(text, 'planned');
  const upgrades = [...planned.matchAll(/<(to-upgrade|to-install|to-change-arch)>([\s\S]*?)<\/\1>/g)]
    .map(([, , body]) => body)
    .join('');
  const tags = upgrades ? upgrades.matchAll(/<solvable [^>]*>/g) : part(text, 'updates').matchAll(/<update [^>]*>/g);
  for (const [tag] of tags) {
    if ((attribute(tag, 'type') ?? attribute(tag, 'kind')) !== 'package') continue;
    packages.push({
      name: attribute(tag, 'name')!,
      installed: attribute(tag, 'edition-old'),
      available: attribute(tag, 'edition')!,
    });
  }
  const patches = [...part(text, 'security').matchAll(/<update [^>]*>/g)].map(([tag]) => tag);
  const severity = patches
    .flatMap((tag) => levels[attribute(tag, 'severity') ?? ''] ?? [])
    .sort((a, b) => order.indexOf(b) - order.indexOf(a))[0];
  const locked = rowsOf(part(text, 'held')).flatMap((line) => /^\d+\s*\|\s*(\S+)/.exec(line)?.[1] ?? []);
  const busy = /System management is locked by the application with pid \d+ \(([^)]*)\)/.exec(text)?.[1];
  return {
    packages,
    held: locked,
    download: sizeOf(planned),
    fixes: patches.length || undefined,
    severity,
    problem: packages.length === 0 && busy ? `Another package manager is running (${busy})` : undefined,
  };
}

const verb = 'case $(os_id) in *tumbleweed* | *slowroll*) verb=dup ;; *) verb=update ;; esac';
const list = `
${verb}
[ -n "$refresh" ] && root zypper --non-interactive --quiet refresh >/dev/null
echo; echo =planned
[ "$me" = 0 ] && zypper --non-interactive --xmlout $verb --dry-run --details --auto-agree-with-licenses
echo =updates
zypper --non-interactive --xmlout list-updates
echo =security
zypper --non-interactive --xmlout list-patches --category security
echo =held
zypper --non-interactive locks
echo =end`;

const progress: Driver['progress'] = () => (line) => {
  const [, at, of] = /\((\d+)\/(\d+)\)/.exec(line) ?? [];
  const share = at ? Number(at) / Number(of) : 0;
  if (at && /^(Retrieving|In cache)/.test(line)) return { step: 'Downloading…', done: share * 40 };
  if (at && /(Installing|Removing):/.test(line)) return { step: 'Installing…', done: 40 + share * 60 };
  const error = /^(?:Problem(?: \d+)?|Error|Installation of \S+ failed|System management is locked.*):? ?(.*)$/.exec(
    line,
  );
  return error ? { error: error[1] || line } : undefined;
};
const locks = ['/run/zypp.pid', '/run/zypp-rpm.pid', '/usr/lib/sysimage/rpm/.rpm.lock'];

export const zypper: Driver = {
  id: 'zypper',
  name: 'packages',
  type: 'packages',
  find: 'has zypper && ! has transactional-update',
  stamp: '/usr/lib/sysimage/rpm /var/cache/zypp/raw /etc/zypp/repos.d',
  list,
  read,
  command: 'zypper --non-interactive $verb --auto-agree-with-licenses',
  install: `
${verb}
step 'Refreshing package lists…'
root zypper --non-interactive refresh
step 'Downloading…'
update() {
  if [ -n "$only" ]; then root zypper --non-interactive patch --category security --auto-agree-with-licenses
  else root zypper --non-interactive $verb --auto-agree-with-licenses; fi
}
update
code=$?
[ "$code" = 103 ] && { update; code=$?; }
case $code in 102 | 106 | 107) code=0 ;; esac
(exit $code)`,
  onlySecurity: true,
  locks,
  busy: ['zypper', 'zypp-refresh', 'yast2'],
  progress,
  docs: 'https://doc.opensuse.org/documentation/leap/reference/html/book-reference/cha-sw-cl.html',
};

export const transactional: Driver = {
  id: 'transactional',
  name: 'system',
  type: 'packages',
  find: 'has transactional-update',
  stamp: zypper.stamp!,
  list: list.replace(verb, 'verb=dup'),
  read: (text) => ({ ...read(text), reboot: true }),
  command: 'transactional-update --non-interactive dup',
  install: `
step 'Installing…'
root transactional-update --non-interactive dup`,
  undo: 'root transactional-update --non-interactive rollback last',
  locks: [...locks, '/run/transactional-update.lock'],
  busy: ['zypper', 'transactional-update'],
  progress,
  docs: 'https://documentation.suse.com/smart/systems-management/html/Micro-transactional-updates/index.html',
};
