import { counted, type Driver, part, rowsOf } from '../driver.ts';

export const pkg: Driver = {
  id: 'pkg',
  name: 'packages',
  type: 'packages',
  find: '[ "$(uname -s)" = FreeBSD ] && pkg -N >/dev/null 2>&1 && [ ! -e /usr/local/opnsense ] && ! grep -qs pfSense /etc/platform',
  stamp: '/var/db/pkg/local.sqlite /var/db/pkg/repos',
  list: `
[ -n "$refresh" ] && root pkg update -q
echo; echo =updates
pkg upgrade -nU
echo =held
pkg lock -lq
echo =end`,
  read(text) {
    const packages = rowsOf(part(text, 'updates')).flatMap((line) => {
      const [, name, installed, available] = /^(\S+): (\S+) -> (\S+)/.exec(line) ?? [];
      return name ? [{ name, installed, available: available! }] : [];
    });
    const [, amount, unit] = /^([\d.]+) ([KMG]i?B) to be downloaded/m.exec(text) ?? [];
    const size = { K: 2 ** 10, M: 2 ** 20, G: 2 ** 30 }[unit?.[0] ?? ''];
    return { packages, held: rowsOf(part(text, 'held')), download: amount && size ? Number(amount) * size : undefined };
  },
  command: 'pkg upgrade -y',
  install: `
step 'Downloading…'
root env ASSUME_ALWAYS_YES=yes pkg upgrade -y`,
  busy: ['pkg', 'pkg-static'],
  progress: () => (line) => {
    const moved = counted(line, /^(Upgrading|Installing|Extracting|Deinstalling|Reinstalling|Fetching)/);
    if (moved) return { step: 'Installing…', done: moved.done };
    const error = /^pkg: (.*)$/.exec(line)?.[1];
    return error ? { error } : undefined;
  },
  docs: 'https://docs.freebsd.org/en/books/handbook/ports/#pkgng-upgrading',
};

export const freebsdUpdate: Driver = {
  id: 'freebsd-update',
  name: 'system',
  type: 'platform',
  find: '[ "$(uname -s)" = FreeBSD ] && has freebsd-update && [ "$me" = 0 ] && [ ! -e /usr/local/opnsense ] && ! pkg info -q FreeBSD-runtime 2>/dev/null',
  list: `
told=$(mktemp)
[ -n "$refresh" ] && env PAGER=cat freebsd-update --not-running-from-cron fetch >"$told" 2>&1
echo; echo =have
freebsd-version -u
echo =ready
freebsd-update updatesready >/dev/null 2>&1 && echo yes
echo =told
grep -v "^/" "$told"
rm -f "$told"
echo =end`,
  read(text) {
    if (!part(text, 'ready').includes('yes')) return { packages: [] };
    const installed = part(text, 'have').trim();
    const available = /updating to\s+(\S+?):/.exec(part(text, 'told'))?.[1];
    return { packages: [], installed, available: available ?? 'Patches', reboot: true };
  },
  install: `
step 'Installing…'
root env PAGER=cat freebsd-update --not-running-from-cron install`,
  undo: 'root env PAGER=cat freebsd-update --not-running-from-cron rollback',
  busy: ['freebsd-update'],
  docs: 'https://docs.freebsd.org/en/books/handbook/cutting-edge/#updating-upgrading-freebsdupdate',
};
