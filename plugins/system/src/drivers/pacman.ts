import { type Driver, part, rowsOf } from '../driver.ts';

export const pacman: Driver = {
  id: 'pacman',
  name: 'packages',
  type: 'packages',
  find: 'has pacman && [ -d /var/lib/pacman/local ]',
  stamp: '/var/lib/pacman/local /var/lib/pacman/sync /etc/pacman.conf',
  list: `
copy=$(mktemp -d) && chmod 755 "$copy" && ln -s /var/lib/pacman/local "$copy/local"
if [ "$me" = 0 ]; then pacman -Sy --dbpath "$copy" --logfile /dev/null >/dev/null
elif has fakeroot; then fakeroot -- pacman -Sy --dbpath "$copy" --logfile /dev/null --disable-sandbox >/dev/null
else cp -r /var/lib/pacman/sync "$copy/sync"; fi
echo; echo =updates
pacman -Qu --dbpath "$copy"
echo =sizes
pacman -Sup --print-format '%n %s' --dbpath "$copy" --logfile /dev/null
echo =stale
[ -e /var/lib/pacman/db.lck ] && ! runs pacman pamac yay paru && echo lock
echo =end
rm -rf "$copy"`,
  read(text) {
    const sizes = new Map(
      rowsOf(part(text, 'sizes')).map((line): [string, number] => [line.split(' ')[0]!, Number(line.split(' ')[1])]),
    );
    const held: string[] = [];
    const packages = rowsOf(part(text, 'updates')).flatMap((line) => {
      const [, name, installed, available, ignored] = /^(\S+) (\S+) -> (\S+)( \[ignored\])?/.exec(line) ?? [];
      if (!name) return [];
      if (ignored) {
        held.push(name);
        return [];
      }
      return [{ name, installed, available: available!, size: sizes.get(name) }];
    });
    return {
      packages,
      held,
      download: [...sizes.values()].reduce((total, size) => total + (Number.isFinite(size) ? size : 0), 0),
      problem: rowsOf(part(text, 'stale')).includes('lock')
        ? 'An earlier installation was interrupted. The next installation repairs it first'
        : undefined,
    };
  },
  command: 'pacman -Syu --noconfirm --noprogressbar',
  install: `
if [ -e /var/lib/pacman/db.lck ] && ! runs pacman pamac yay paru; then
  step 'Repairing an interrupted installation…'
  root rm -f /var/lib/pacman/db.lck
fi
step 'Downloading…'
has archlinux-keyring-wkd-sync && root pacman -Sy --needed --noconfirm --noprogressbar archlinux-keyring
root pacman -Syu --noconfirm --noprogressbar`,
  locks: [],
  busy: ['pacman', 'pamac', 'yay', 'paru'],
  progress: () => {
    let all = 0;
    let loaded = 0;
    let moved = 0;
    return (line) => {
      const count = /^Packages \((\d+)\)/.exec(line)?.[1];
      if (count) all = Number(count);
      if (/^ \S+ downloading\.\.\.$/.test(line))
        return { step: 'Downloading…', ...(all ? { done: (++loaded / all) * 40 } : {}) };
      if (/^(upgrading|installing|removing|reinstalling|downgrading) \S+\.\.\.$/.test(line))
        return { step: 'Installing…', ...(all ? { done: 40 + (++moved / all) * 55 } : {}) };
      const error = /^error: (.*)$/.exec(line)?.[1];
      return error ? { error } : undefined;
    };
  },
  docs: 'https://wiki.archlinux.org/title/System_maintenance#Upgrading_the_system',
};
