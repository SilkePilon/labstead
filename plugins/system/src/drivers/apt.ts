import { type Driver, type Package, part, rowsOf } from '../driver.ts';

const settings = 'env DEBIAN_FRONTEND=noninteractive APT_LISTCHANGES_FRONTEND=none UCF_FORCE_CONFFOLD=1';
const options =
  '-y -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold -o DPkg::Lock::Timeout=600 -o Dpkg::Use-Pty=0 -o APT::Status-Fd=1';
const goal = `if has pveversion || has proxmox-backup-manager; then goal=dist-upgrade; else goal='upgrade --with-new-pkgs'; fi`;

const words = (line: string): string | undefined => {
  const [, kind, text = ''] = /^(pmstatus|pmerror):[^:]*(?::\w+)?:[\d.]+:(.*)$/.exec(line) ?? [];
  if (kind === 'pmerror') return `E: ${text}`;
  if (kind) return /^(?:Unpacking|Configuring|Installed|Removing|Completely)\b/.test(text) ? text : undefined;
  return /^(?:dlstatus|pmconffile|media-change|pmrecover):/.test(line) ? undefined : line;
};

export const apt: Driver = {
  id: 'apt',
  name: 'packages',
  type: 'packages',
  find: 'has apt-get && has dpkg',
  stamp: '/var/lib/dpkg/status /var/lib/apt/lists /var/lib/apt/extended_states',
  list: `
[ -n "$refresh" ] && { root apt-get update -q 2>&1 >/dev/null | grep -E '^(E|W):' >&2; }
${goal}
echo; echo =simulated
apt-get -s -o Debug::NoLocking=1 $goal
echo =files
apt-get -qq -o Debug::NoLocking=1 --print-uris $goal 2>/dev/null | sed "s/^'[^']*' //"
echo =held
apt-mark showhold
echo =audit
dpkg --audit
ls /var/lib/dpkg/updates 2>/dev/null | head -n 1
echo =end`,
  read(text) {
    const packages: Package[] = [];
    const sizes = new Map<string, number>();
    for (const line of rowsOf(part(text, 'files'))) {
      const [, name, size] = /^([^_\s]+)_\S+ (\d+)/.exec(line) ?? [];
      if (name) sizes.set(name, Number(size));
    }
    for (const line of rowsOf(part(text, 'simulated'))) {
      const [, name, installed, available, origin = ''] =
        /^Inst (\S+) (?:\[([^\]]+)\] )?\((\S+) ([^)[]*)/.exec(line) ?? [];
      if (!name) continue;
      const security = /-security|Debian-Security/i.test(origin) || undefined;
      packages.push({ name, installed, available: available!, security, size: sizes.get(name.replace(/:.*$/, '')) });
    }
    const broken = rowsOf(part(text, 'audit')).length > 0 || /^E: Unmet dependencies/m.test(text);
    return {
      packages,
      held: rowsOf(part(text, 'held')),
      download: [...sizes.values()].reduce((a, b) => a + b, 0),
      ...(broken ? { problem: 'An earlier installation was interrupted. The next installation repairs it first' } : {}),
    };
  },
  command: `${settings} apt-get ${options} $goal`,
  install: `
${goal}
set -- ${settings}
if [ -n "$(dpkg --audit 2>/dev/null)" ] || ls /var/lib/dpkg/updates/* >/dev/null 2>&1; then
  step 'Repairing an interrupted installation…'
  root "$@" dpkg --force-confdef --force-confold --configure -a
  root "$@" apt-get ${options} -f install
fi
step 'Refreshing package lists…'
root apt-get update -q
step 'Downloading…'
if [ -n "$only" ]; then root "$@" apt-get ${options} install --only-upgrade $only
else root "$@" apt-get ${options} $goal; fi`,
  onlySecurity: true,
  locks: ['/var/lib/dpkg/lock-frontend', '/var/lib/dpkg/lock', '/var/lib/apt/lists/lock'],
  busy: [],
  progress: () => (line) => {
    const [, phase, , percent, what] = /^(dlstatus|pmstatus|pmerror):([^:]*(?::\w+)?):([\d.]+):(.*)$/.exec(line) ?? [];
    if (phase === 'dlstatus') return { step: 'Downloading…', done: Number(percent) * 0.3 };
    if (phase === 'pmstatus') return { step: 'Installing…', done: 30 + Number(percent) * 0.7 };
    if (phase === 'pmerror') return { error: what };
    const error = /^(?:E:|dpkg: error(?: processing \S+ \S+)?:?) ?(.*)$/.exec(line)?.[1];
    return error ? { error } : undefined;
  },
  words,
  docs: 'https://www.debian.org/doc/manuals/debian-reference/ch02',
};
