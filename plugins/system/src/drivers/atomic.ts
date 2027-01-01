import { type Driver, part } from '../driver.ts';

interface ImageStatus {
  version?: string | null;
  timestamp?: string | null;
  imageDigest?: string;
}
interface Entry {
  image?: ImageStatus | null;
  cachedUpdate?: ImageStatus | null;
}
interface Deployment {
  booted?: boolean;
  staged?: boolean;
  version?: string;
  checksum?: string;
}
interface CachedUpdate {
  version?: string;
  checksum?: string;
  'manifest-diff'?: { 'added-size'?: number };
  'rpm-diff'?: { upgraded?: string[][] };
}

const parsed = <T>(text: string): T | undefined => {
  const at = text.indexOf('{');
  try {
    return at < 0 ? undefined : (JSON.parse(text.slice(at, text.lastIndexOf('}') + 1)) as T);
  } catch {
    return undefined;
  }
};
const named = (image: ImageStatus) => image.version ?? image.timestamp?.slice(0, 10) ?? image.imageDigest?.slice(7, 19);
const readError = (line: string) => {
  const error = /^error: (.*)$/i.exec(line)?.[1];
  return error ? { error } : undefined;
};

export const bootc: Driver = {
  id: 'bootc',
  name: 'system',
  type: 'platform',
  find: 'has bootc && ! has rpm-ostree && [ "$me" = 0 ] && bootc status --json 2>/dev/null | grep -q \'"booted":{\'',
  list: `
[ -n "$refresh" ] && bootc upgrade --check >/dev/null
echo; echo =status
bootc status --json --format-version=1 || bootc status --json
echo =end`,
  read(text) {
    const status = parsed<{ status: { booted?: Entry; staged?: Entry } }>(part(text, 'status'))?.status;
    const have = status?.booted?.image;
    const next = status?.booted?.cachedUpdate;
    const newest = status?.staged?.image ?? have;
    if (!next || !have || next.imageDigest === newest?.imageDigest) return { packages: [] };
    return { packages: [], installed: named(have), available: named(next), reboot: true };
  },
  install: `
step 'Downloading…'
root bootc upgrade`,
  undo: 'root bootc rollback',
  busy: ['bootc', 'rpm-ostree'],
  progress: () => readError,
  docs: 'https://bootc-dev.github.io/bootc/upgrades.html',
};

export const rpmOstree: Driver = {
  id: 'rpm-ostree',
  name: 'system',
  type: 'platform',
  find: 'has rpm-ostree && [ -e /run/ostree-booted ]',
  list: `
[ -n "$refresh" ] && rpm-ostree upgrade --check
echo; echo =status
rpm-ostree status --json
echo =end`,
  read(text) {
    const status = parsed<{ deployments: Deployment[]; 'cached-update'?: CachedUpdate | null }>(part(text, 'status'));
    const booted = status?.deployments.find((one) => one.booted);
    const newest = status?.deployments.find((one) => one.staged) ?? booted;
    const next = status?.['cached-update'];
    const nameOf = ({ version, checksum }: Deployment) => version ?? checksum?.slice(0, 12);
    if (!booted || !newest || !next || nameOf(next) === nameOf(newest)) return { packages: [] };
    const packages = (next['rpm-diff']?.upgraded ?? []).flatMap(([name, installed, available]) =>
      name && available ? [{ name, installed, available }] : [],
    );
    return {
      packages,
      installed: nameOf(booted),
      available: nameOf(next),
      download: next['manifest-diff']?.['added-size'],
      reboot: true,
    };
  },
  command: 'rpm-ostree upgrade',
  install: `
step 'Downloading…'
root rpm-ostree upgrade`,
  undo: 'root rpm-ostree rollback',
  busy: [],
  progress: () => (line) => {
    const [, at, all] = /\[(\d+)\/(\d+)\]/.exec(line) ?? [];
    return at ? { step: 'Downloading…', done: (Number(at) / Number(all)) * 80 } : readError(line);
  },
  docs: 'https://coreos.github.io/rpm-ostree/administrator-handbook/',
};
