import { type Driver, part, rowsOf } from '../driver.ts';

const split = (full: string) => /^(.+)-([^-]+_\d+)$/.exec(full) ?? [];

export const xbps: Driver = {
  id: 'xbps',
  name: 'packages',
  type: 'packages',
  find: 'has xbps-install',
  stamp: '/var/db/xbps',
  list: `
echo; echo =updates
xbps-install -Mun
echo =have
xbps-query -l
echo =held
xbps-query -H
echo =end`,
  read(text) {
    const have = new Map(
      rowsOf(part(text, 'have')).flatMap((line): [string, string][] => {
        const [, name, version] = split(line.split(/\s+/)[1] ?? '');
        return name ? [[name, version!]] : [];
      }),
    );
    const packages = rowsOf(part(text, 'updates')).flatMap((line) => {
      const [full = '', action, , , , size] = line.split(/\s+/);
      const [, name, available] = split(full);
      if (!name || !/^(update|install)$/.test(action ?? '')) return [];
      return [{ name, installed: have.get(name), available: available!, size: Number(size) || undefined }];
    });
    return {
      packages,
      held: rowsOf(part(text, 'held')).map((line) => split(line)[1] ?? line),
      download: packages.reduce((total, { size = 0 }) => total + size, 0),
    };
  },
  command: 'xbps-install -Suy',
  install: `
step 'Downloading…'
root xbps-install -Sy
root xbps-install -uy xbps
root xbps-install -Suy`,
  busy: ['xbps-install', 'xbps-remove'],
  progress: () => (line) => {
    if (/: (unpacking|updating to|configuring) /.test(line)) return { step: 'Installing…' };
    const error = /^ERROR: (.*)$/.exec(line)?.[1];
    return error ? { error } : undefined;
  },
  docs: 'https://docs.voidlinux.org/xbps/index.html',
};
