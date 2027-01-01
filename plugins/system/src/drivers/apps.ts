import { type Driver, part, rowsOf } from '../driver.ts';

const plainError = (line: string) => {
  const error = /^error: (.*)$/i.exec(line)?.[1];
  return error ? { error } : undefined;
};
const units: Record<string, number> = { kB: 1e3, MB: 1e6, GB: 1e9 };
const sizeOf = (text: string | undefined) => {
  const [, amount, unit] = /^([\d.]+)\s?(kB|MB|GB)$/.exec(text ?? '') ?? [];
  return amount ? Number(amount) * units[unit!]! : undefined;
};

export const snap: Driver = {
  id: 'snap',
  name: 'snaps',
  type: 'packages',
  find: 'has snap && [ -S /run/snapd.socket ]',
  list: `
echo; echo =updates
snap refresh --list
echo =have
snap list
echo =end`,
  read(text) {
    const have = new Map(
      rowsOf(part(text, 'have')).map((line): [string, string] => [line.split(/\s+/)[0]!, line.split(/\s+/)[1]!]),
    );
    const packages = rowsOf(part(text, 'updates')).flatMap((line) => {
      const [name = '', available = '', revision = '', size] = line.split(/\s+/);
      if (!/^\d+$/.test(revision)) return [];
      return [{ name, installed: have.get(name), available, size: sizeOf(size) }];
    });
    return { packages, download: packages.reduce((total, { size = 0 }) => total + size, 0) || undefined };
  },
  command: 'snap refresh',
  install: `
step 'Installing…'
root snap refresh`,
  busy: [],
  progress: () => plainError,
  docs: 'https://snapcraft.io/docs/managing-updates',
};

export const flatpak: Driver = {
  id: 'flatpak',
  name: 'Flatpaks',
  type: 'packages',
  find: 'has flatpak && [ -n "$(flatpak list --system --columns=application 2>/dev/null | head -n 1)" ]',
  list: `
echo; echo =updates
flatpak remote-ls --system --updates --columns=application,version,branch,download-size
echo =have
flatpak list --system --columns=application,branch,version
echo =end`,
  read(text) {
    const have = new Map(
      rowsOf(part(text, 'have')).map((line): [string, string] => {
        const [name, branch, version] = line.split('\t');
        return [`${name}|${branch}`, version || branch || ''];
      }),
    );
    const packages = part(text, 'updates')
      .split('\n')
      .flatMap((line) => {
        const [name, version, branch = '', size] = line.split('\t').map((word) => word.trim());
        if (!name?.includes('.')) return [];
        return [
          {
            name,
            installed: have.get(`${name}|${branch}`),
            available: version || branch,
            size: sizeOf(size?.replace(/\u00a0/g, ' ')),
          },
        ];
      });
    return { packages, download: packages.reduce((total, { size = 0 }) => total + size, 0) || undefined };
  },
  command: 'flatpak update --system --noninteractive -y',
  install: `
step 'Installing…'
root flatpak update --system --noninteractive -y`,
  busy: [],
  progress: () => plainError,
  docs: 'https://docs.flatpak.org/en/latest/using-flatpak.html',
};

interface Outdated {
  name: string;
  installed_versions: string[];
  current_version: string;
  pinned?: boolean;
}
export const brew: Driver = {
  id: 'brew',
  name: 'Homebrew packages',
  type: 'packages',
  find: 'has brew && [ "$me" != 0 ]',
  list: `
[ -n "$refresh" ] && brew update --quiet >/dev/null
echo; echo =updates
HOMEBREW_NO_AUTO_UPDATE=1 brew outdated --json=v2
echo =end`,
  read(text) {
    const body = part(text, 'updates');
    const at = body.indexOf('{');
    if (at < 0) return { packages: [] };
    const { formulae = [], casks = [] } = JSON.parse(body.slice(at)) as { formulae?: Outdated[]; casks?: Outdated[] };
    const all = [...formulae, ...casks];
    return {
      packages: all
        .filter(({ pinned }) => !pinned)
        .map(({ name, installed_versions: [installed], current_version: available }) => ({
          name,
          installed,
          available,
        })),
      held: all.filter(({ pinned }) => pinned).map(({ name }) => name),
    };
  },
  install: `
step 'Installing…'
NONINTERACTIVE=1 brew upgrade`,
  busy: [],
  progress: () => plainError,
  docs: 'https://docs.brew.sh/FAQ#how-do-i-update-my-local-packages',
};
