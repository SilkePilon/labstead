import { counted, type Driver, part, rowsOf } from '../driver.ts';

export const apk: Driver = {
  id: 'apk',
  name: 'packages',
  type: 'packages',
  find: 'has apk && [ "$(os_id)" != openwrt ]',
  stamp: '/lib/apk/db/installed /etc/apk/world /etc/apk/repositories',
  list: `
[ -n "$refresh" ] && root apk update -q
echo; echo =updates
apk list --upgradable 2>/dev/null
echo =planned
apk upgrade --simulate 2>&1
echo =end`,
  read(text) {
    const packages = rowsOf(part(text, 'updates')).flatMap((line) => {
      const [, name, available, installed] =
        /^(\S+?)-(\d\S*) \S+ \{.*\[upgradable from: \S+?-(\d\S*)\]/.exec(line) ?? [];
      return name ? [{ name, installed, available: available! }] : [];
    });
    return { packages };
  },
  command: 'apk upgrade',
  install: `
step 'Refreshing package lists…'
root apk update
step 'Installing…'
root apk upgrade`,
  locks: ['/lib/apk/db/lock', '/run/apk/db.lock'],
  busy: [],
  progress: () => (line) => {
    const moved = counted(line, /^(Upgrading|Installing|Purging|Replacing|Downgrading|Reinstalling)/);
    if (moved) return /\/[12]\)/.test(line) ? { step: 'Installing…' } : { step: 'Installing…', done: moved.done };
    const error = /^ERROR: (.*)$/.exec(line)?.[1];
    return error ? { error } : undefined;
  },
  docs: 'https://wiki.alpinelinux.org/wiki/Alpine_Package_Keeper#Upgrading_a_Running_System',
};
