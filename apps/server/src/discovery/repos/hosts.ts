import { type Finds, type RepoAddress, type RepoPlace, repoAddress } from '@labstead/sdk';
import type { Rules } from '../apps/rules.ts';

export interface RepoHost {
  host: string;
  port?: string;
  scheme: RepoAddress['scheme'];
  user?: string;
  folders: string[];
  apps: number;
  repos: string[];
}
export interface Known {
  rules: Rules;
  find: Finds;
  address?: string;
}

const MOST_FOLDERS = 2;
const extraLabel = /^(?:ssh|altssh|git-ssh|gitssh|[a-z0-9]+-ssh)\./;

const foldersOf = (path: string) => {
  const names = path.split('/').slice(0, -2);
  return Array.from({ length: Math.min(names.length, MOST_FOLDERS) }, (_, index) =>
    names.slice(0, index + 1).join('/'),
  );
};
export const shownHost = ({ host, port }: Pick<RepoHost, 'host' | 'port'>) => (port ? `${host}:${port}` : host);

export const hostsOfRepos = (repos: readonly string[]): RepoHost[] => {
  const hosts = new Map<string, RepoHost>();
  const found = repos.flatMap((repo) => {
    const address = repoAddress(repo);
    return address && address.scheme !== 'other' ? [{ ...address, repo }] : [];
  });
  for (const one of found.sort((a, b) => Number(b.web) - Number(a.web))) {
    const near = [...hosts.values()].filter(({ host }) => host === one.host);
    const webs = near.filter(({ scheme }) => scheme === 'https' || scheme === 'http');
    const same =
      near.find(({ scheme, port }) => (port ?? '') === (one.port ?? '') && (one.web || scheme === one.scheme)) ??
      (one.web
        ? undefined
        : (webs.find(({ port }) => port === undefined) ?? (webs.length === 1 ? webs[0] : undefined)));
    const folders = one.web ? foldersOf(one.path) : [];
    if (same) {
      same.apps++;
      same.repos.push(one.repo);
      same.folders = [...new Set([...same.folders, ...folders])];
    } else
      hosts.set(`${one.scheme} ${shownHost(one)}`, {
        ...{ host: one.host, scheme: one.scheme, folders, apps: 1, repos: [one.repo] },
        ...(one.port ? { port: one.port } : {}),
        ...(one.user ? { user: one.user } : {}),
      });
  }
  return [...hosts.values()];
};

const escaped = (text: string) => text.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
const pattern = (match: string) => {
  const [host = '', ...path] = match.split('/');
  const named = (text: string, sign: string) => escaped(text).replace(/\{(\w+)\}/g, `(?<$1>${sign}+)`);
  const start = host === '*' ? '[^/]+' : named(host, '[^./]');
  return new RegExp(`^${start}${path.length ? `/${named(path.join('/'), '[^/]')}(?:/|$)` : '/'}`, 'i');
};
const placeOf = (place: string | RepoPlace): RepoPlace => (typeof place === 'string' ? { match: place } : place);
const addressFor = ({ plugin }: Rules, host: string) => {
  const field = Object.values(plugin.connect?.fields ?? {}).find(({ type }) => type === 'address');
  return field && field.default === undefined ? `https://${host}` : undefined;
};

export const knownPlace = (repo: string, all: readonly Rules[]): Known | undefined => {
  const asked = repoAddress(repo);
  if (!asked) return undefined;
  for (const rules of all)
    for (const find of rules.finds)
      for (const { match, address } of (find.git ?? []).map(placeOf)) {
        if (match === '*') continue;
        const found = pattern(match).exec(`${asked.host}/${asked.path}`);
        if (!found) continue;
        const origin = `${asked.web ? asked.scheme : 'https'}://${shownHost(asked)}`;
        const filled =
          address?.replace(
            /\{(\w+)\}/g,
            (_, name: string) => found.groups?.[name] ?? (name === 'origin' ? origin : ''),
          ) ?? addressFor(rules, asked.host);
        return { rules, find, ...(filled ? { address: filled } : {}) };
      }
  return undefined;
};
export const restPlace = (all: readonly Rules[]): Known | undefined => {
  for (const rules of all)
    for (const find of rules.finds) if (find.git?.some((place) => placeOf(place).match === '*')) return { rules, find };
  return undefined;
};
export const ownAddress = ({ scheme, user, ...place }: RepoHost) =>
  `${scheme}://${scheme === 'ssh' && user ? `${user}@` : ''}${shownHost(place)}`;

export const webHosts = (host: string) => {
  const short = host.replace(extraLabel, '');
  return short !== host && short.includes('.') ? [host, short] : [host];
};
