export interface RepoAddress {
  host: string;
  port?: string;
  user?: string;
  scheme: 'https' | 'http' | 'ssh' | 'git' | 'other';
  web: boolean;
  path: string;
}

const schemes = ['https', 'http', 'ssh', 'git'] as const;
const clean = (path: string) =>
  path
    .replace(/[?#].*$/, '')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.git$/, '');

export const repoAddress = (text: string): RepoAddress | undefined => {
  const plain = text.trim().replace(/^git\+(?=(?:https?|ssh):)/i, '');
  const full = /^([a-z][a-z0-9+.-]*):\/\/(?:([^/@]*)@)?(\[[^\]]+\]|[^/:]+)(?::(\d+))?\/(.+)$/i.exec(plain);
  const short = full ? null : /^(?:([^/@:]+)@)?(\[[^\]]+\]|[^/:@]+):(?!\/\/)(.+)$/.exec(plain);
  const [user, host, port, path] = full
    ? [full[2], full[3], full[4], full[5]]
    : [short?.[1], short?.[2], undefined, short?.[3]];
  if (!host || !path || !clean(path)) return undefined;
  const named = full?.[1]?.toLowerCase().replace(/^ssh\+git$|^git\+ssh$/, 'ssh');
  const scheme = full ? (schemes.find((one) => one === named) ?? 'other') : 'ssh';
  const name = user?.split(':', 1)[0];
  return {
    host: host.toLowerCase().replace(/\.$/, ''),
    ...(port ? { port } : {}),
    ...(name ? { user: name } : {}),
    scheme,
    web: scheme === 'https' || scheme === 'http',
    path: clean(path),
  };
};

const plainPath = (path: string) => {
  try {
    return decodeURIComponent(path).toLowerCase();
  } catch {
    return path.toLowerCase();
  }
};
export const sameRepo = (a: string, b: string) => {
  const [one, two] = [repoAddress(a), repoAddress(b)];
  if (!one || !two) return a === b;
  return one.host === two.host && plainPath(one.path) === plainPath(two.path);
};

export const publicRepo = (text: string): string | undefined => {
  const found = repoAddress(text);
  if (!found || found.scheme === 'other') return undefined;
  const { scheme, user, host, port, path } = found;
  return `${scheme}://${scheme === 'ssh' && user ? `${user}@` : ''}${host}${port ? `:${port}` : ''}/${path}`;
};

const innerAddress =
  /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|\[)/;
const innerName = /(^[^.]+|\.(svc|local|lan|home|internal|intranet|home\.arpa|cluster\.local|ts\.net))$/;
export const isInnerHost = (host: string) => innerAddress.test(host) || innerName.test(host);

const usualPorts: Record<string, string> = { https: '443', http: '80', ssh: '22', git: '9418' };
const portOf = ({ scheme, port }: RepoAddress) => port ?? usualPorts[scheme];
export const isSameServer = (a: RepoAddress, b: RepoAddress) =>
  a.host === b.host && (a.web !== b.web || portOf(a) === portOf(b));

const areaOf = (host: string) => host.split('.').slice(-2).join('.');
export const mayBeSameHost = (a: string, b: string) =>
  a === b || isInnerHost(a) || isInnerHost(b) || (areaOf(a) === areaOf(b) && !/^\d+\.\d+$/.test(areaOf(a)));

const robots = /\[bot\]$|^(renovate|dependabot|github-actions|argocd-image-updater|fluxcdbot|flux|weave flux)\b/i;
export const isRobot = (author: string | undefined) => author !== undefined && robots.test(author);

export const firstLine = (message: string) => message.trim().split('\n', 1)[0]!.trim();
