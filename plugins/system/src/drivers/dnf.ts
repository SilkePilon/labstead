import { type Driver, type Package, part, rowsOf } from '../driver.ts';

const severities = ['low', 'medium', 'high', 'critical'] as const;
const levels: Record<string, number> = { low: 0, moderate: 1, important: 2, critical: 3 };

const tail = (nevra: string) => nevra.replace(/-[^-]+-[^-]+$/, '');

export const dnf: Driver = {
  id: 'dnf',
  name: 'packages',
  type: 'packages',
  find: '{ has dnf || has yum; } && ! has rpm-ostree && [ ! -e /run/ostree-booted ]',
  stamp: '/usr/lib/sysimage/rpm /var/lib/rpm /var/cache/libdnf5 /var/cache/dnf /etc/dnf',
  list: `
dnf=$(command -v dnf || command -v yum)
[ -n "$refresh" ] && fresh=--refresh || fresh=
echo; echo =updates
$dnf -q $fresh repoquery --upgrades --latest-limit=1 --qf '%{name}|%{arch}|%{evr}|%{downloadsize}|%{repoid}\\n'
echo =have
rpm -qa --qf '%{NAME}|%{ARCH}|%{EPOCH}:%{VERSION}-%{RELEASE}\\n'
echo =security
if has dnf5; then $dnf -q advisory list --security --updates; else $dnf -q updateinfo list --security --updates; fi
echo =held
$dnf -q versionlock list 2>/dev/null
echo =end`,
  read(text) {
    const have = new Map<string, string>();
    for (const line of rowsOf(part(text, 'have'))) {
      const [name, arch, version = ''] = line.split('|');
      have.set(`${name}|${arch}`, version.replace(/^\(none\):|^0:/, ''));
    }
    const secure = new Set<string>();
    const advisories = new Set<string>();
    let worst = -1;
    for (const line of rowsOf(part(text, 'security'))) {
      const [, advisory, rest = ''] = /^(\S+-\d{4}[:-]\S+)\s+(.*)$/.exec(line) ?? [];
      const found = rest.split(/\s+/).find((word) => /-[^-]+-[^-]+\.\w+$/.test(word));
      if (!advisory || !found) continue;
      advisories.add(advisory);
      secure.add(tail(found.replace(/\.\w+$/, '')));
      const level = /\b(low|moderate|important|critical)\b/i.exec(rest)?.[1]?.toLowerCase();
      if (level) worst = Math.max(worst, levels[level]!);
    }
    const packages: Package[] = [];
    for (const line of rowsOf(part(text, 'updates'))) {
      const [name, arch, available, size] = line.split('|');
      if (!name || !available || size === undefined) continue;
      packages.push({
        name,
        installed: have.get(`${name}|${arch}`),
        available: available.replace(/^0:/, ''),
        security: secure.has(name) || undefined,
        size: Number(size) || undefined,
      });
    }
    return {
      packages,
      held: rowsOf(part(text, 'held')).filter((line) => !/^(#|Last metadata|Package name:|evr)/.test(line)),
      download: packages.reduce((total, { size = 0 }) => total + size, 0),
      fixes: advisories.size || undefined,
      severity: worst >= 0 ? severities[worst] : undefined,
    };
  },
  command: 'dnf -y upgrade --refresh',
  install: `
dnf=$(command -v dnf || command -v yum)
step 'Downloading…'
if [ -n "$only" ]; then root $dnf -y upgrade --security
else root $dnf -y upgrade --refresh; fi`,
  onlySecurity: true,
  locks: ['/usr/lib/sysimage/rpm/.rpm.lock', '/var/lib/rpm/.rpm.lock', '/run/dnf/rpmtransaction.lock'],
  busy: ['dnf', 'dnf5', 'yum', 'dnf-automatic', 'packagekitd-'],
  progress: () => (line) => {
    const [, at, of, what = ''] = /^\s*\[\s*(\d+)\/(\d+)\]\s+(.*)$/.exec(line) ?? [];
    if (at) {
      const installs =
        /^(Installing|Upgrading|Downgrading|Reinstalling|Removing|Obsoleting|Running|Verify|Prepare|Erasing)/i.test(
          what,
        );
      const share = Number(at) / Number(of);
      return installs ? { step: 'Installing…', done: 40 + share * 60 } : { step: 'Downloading…', done: share * 40 };
    }
    const [, down, all] = /^\((\d+)\/(\d+)\): /.exec(line) ?? [];
    if (down) return { step: 'Downloading…', done: (Number(down) / Number(all)) * 40 };
    const [, done, total] =
      /^\s+(?:Upgrading|Installing|Cleanup|Erasing|Verifying|Running scriptlet|Obsoleting|Removing)\s*: .*\s(\d+)\/(\d+)\s*$/.exec(
        line,
      ) ?? [];
    if (done && !line.includes('Verifying'))
      return { step: 'Installing…', done: 40 + (Number(done) / Number(total)) * 55 };
    const error = /^(?:Error|Failed to|Problem(?: \d+)?):? ?(.*)$/.exec(line)?.[1];
    return error ? { error } : undefined;
  },
  docs: 'https://dnf5.readthedocs.io/en/latest/commands/upgrade.8.html',
};
