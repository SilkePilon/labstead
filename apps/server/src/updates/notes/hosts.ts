import { type Gate, Refused } from '../registry/gate.ts';
import { decode, htmlToMarkdown } from './html.ts';
import type { Release } from './match.ts';
import { type Severity, severityOf } from './signals.ts';

export interface Repo {
  host: string;
  path: string;
  type: 'github' | 'gitlab' | 'forgejo';
}
export interface Advisory {
  id: string;
  severity?: Severity;
  text: string;
  patched: string[];
}
export interface RepoFacts {
  archived: boolean;
  replacedBy?: string;
}
export type Tokens = (host: string) => string | undefined;

export const parseRepo = (link: string): Repo | undefined => {
  const clean = link
    .trim()
    .replace(/^git@([^:]+):/, 'https://$1/')
    .replace(/^(git|ssh):\/\/(git@)?/, 'https://');
  if (!URL.canParse(clean)) return undefined;
  const { hostname, pathname } = new URL(clean);
  const host = hostname.replace(/^www\./, '');
  const parts = pathname
    .replace(/\.git(?=\/|$)/, '')
    .split('/')
    .filter(Boolean);
  if (host === 'github.com')
    return parts.length > 1 ? { host, path: parts.slice(0, 2).join('/'), type: 'github' } : undefined;
  if (/gitlab/.test(host)) {
    const end = parts.indexOf('-');
    const path = parts.slice(0, end < 0 ? undefined : end);
    return path.length > 1 ? { host, path: path.join('/'), type: 'gitlab' } : undefined;
  }
  if (parts.length < 2 || !/codeberg\.org|forgejo|gitea/.test(host)) return undefined;
  return { host, path: parts.slice(0, 2).join('/'), type: 'forgejo' };
};
export const repoKey = ({ host, path }: Repo) => `${host}/${path}`.toLowerCase();

interface RawRelease {
  tag_name: string;
  body?: string | null;
  description?: string | null;
  draft?: boolean;
  prerelease?: boolean;
  upcoming_release?: boolean;
  published_at?: string;
  released_at?: string;
  html_url?: string;
  _links?: { self?: string };
}
const largestBody = 64_000;
const shaped = (raw: RawRelease): Release => {
  const link = raw.html_url ?? raw._links?.self;
  const at = Date.parse(raw.published_at ?? raw.released_at ?? '');
  return {
    tag: raw.tag_name,
    at: Number.isFinite(at) ? at : null,
    preview: raw.prerelease === true || raw.upcoming_release === true,
    ...(link && { link }),
    body: (raw.body ?? raw.description ?? '').slice(0, largestBody),
  };
};

export const readFeed = (xml: string): Release[] =>
  [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].flatMap(([, entry = '']) => {
    const link = /<link[^>]*href="([^"]+\/releases\/tag\/([^"]+))"/.exec(entry);
    if (!link) return [];
    const at = Date.parse(/<updated>([^<]+)</.exec(entry)?.[1] ?? '');
    const html = decode(/<content[^>]*>([\s\S]*?)<\/content>/.exec(entry)?.[1] ?? '');
    return [
      {
        tag: decodeURIComponent(link[2]!),
        at: Number.isFinite(at) ? at : null,
        preview: false,
        link: link[1]!,
        body: htmlToMarkdown(html).slice(0, largestBody),
      },
    ];
  });

const isPublic = (url: URL) =>
  url.protocol === 'https:' &&
  !url.port &&
  !url.username &&
  /\.[a-z]{2,}$/.test(url.hostname) &&
  !/\.(local|lan|home|internal|arpa|example|test)$/.test(url.hostname);
const notesLink = /\[[^\]]*(?:release notes|changelog|blog|what'?s new)[^\]]*\]\((https:\/\/[^)\s]+)\)/i;

export const createHosts = (gate: Gate, tokens: Tokens) => {
  const headers = ({ host, type }: Repo) => {
    const token = tokens(host);
    return {
      ...(type === 'github' && { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' }),
      ...(token && { authorization: type === 'forgejo' ? `token ${token}` : `Bearer ${token}` }),
    };
  };
  const spare = (repo: Repo) => Boolean(tokens(repo.host)) || (gate.left('api.github.com') ?? 60) > 8;
  const api = ({ host, path, type }: Repo) =>
    type === 'github'
      ? `https://api.github.com/repos/${path}`
      : type === 'gitlab'
        ? `https://${host}/api/v4/projects/${encodeURIComponent(path)}`
        : `https://${host}/api/v1/repos/${path}`;

  return {
    async releases(repo: Repo, enough: (found: Release[]) => boolean): Promise<Release[]> {
      if (repo.type === 'github' && (gate.pausedUntil('api.github.com') > Date.now() || !spare(repo)))
        return readFeed((await gate.ask(`https://github.com/${repo.path}/releases.atom`)).text());
      const found: Release[] = [];
      const size = repo.type === 'forgejo' ? 'limit=50' : 'per_page=50';
      for (let page = 1; page <= 4; page++) {
        const reply = await gate.ask(`${api(repo)}/releases?${size}&page=${page}`, {
          headers: headers(repo),
          ok: [404],
        });
        if (reply.status === 404) break;
        const list = reply.json<RawRelease[]>();
        found.push(...list.filter(({ draft }) => !draft).map(shaped));
        if (!list.length || enough(found)) break;
      }
      return found;
    },
    async follow(release: Release): Promise<string | undefined> {
      if (release.body.length > 900) return undefined;
      const link = notesLink.exec(release.body)?.[1];
      if (!link || !URL.canParse(link) || !isPublic(new URL(link))) return undefined;
      const reply = await gate.ask(link, { most: 4 * 1024 * 1024, headers: { accept: 'text/html' } });
      return htmlToMarkdown(reply.text()).slice(0, 200_000);
    },
    async advisories(repo: Repo): Promise<Advisory[]> {
      if (repo.type !== 'github' || !spare(repo)) return [];
      const reply = await gate.ask(`${api(repo)}/security-advisories?state=published&per_page=50`, {
        headers: headers(repo),
        ok: [404],
      });
      if (reply.status === 404) return [];
      const list =
        reply.json<
          {
            ghsa_id: string;
            cve_id: string | null;
            severity: string | null;
            summary: string;
            vulnerabilities: { patched_versions: string | null }[] | null;
          }[]
        >();
      return list.map(({ ghsa_id, cve_id, severity, summary, vulnerabilities }) => {
        const level = severityOf(`severity: ${severity}`);
        return {
          id: cve_id ?? ghsa_id,
          ...(level && { severity: level }),
          text: summary,
          patched: (vulnerabilities ?? []).flatMap(({ patched_versions }) =>
            (patched_versions ?? '').split(/[,\s]+/).filter((one) => /\d/.test(one)),
          ),
        };
      });
    },
    async facts(repo: Repo): Promise<RepoFacts | undefined> {
      if (repo.type === 'github' && !spare(repo)) return undefined;
      try {
        const { archived, full_name } = (await gate.ask(api(repo), { headers: headers(repo) })).json<{
          archived?: boolean;
          full_name?: string;
        }>();
        const moved = full_name && full_name.toLowerCase() !== repo.path.toLowerCase();
        return { archived: archived === true, ...(moved && { replacedBy: full_name }) };
      } catch (fault) {
        if (fault instanceof Refused) return undefined;
        throw fault;
      }
    },
    async issues(repo: Repo, from: number, to: number): Promise<number | undefined> {
      if (repo.type !== 'github' || !tokens(repo.host)) return undefined;
      const day = (time: number) => new Date(time).toISOString().slice(0, 19);
      const query = `repo:${repo.path} is:issue is:open created:${day(from)}..${day(to)}`;
      const reply = await gate.ask(`https://api.github.com/search/issues?per_page=1&q=${encodeURIComponent(query)}`, {
        headers: headers(repo),
      });
      return reply.json<{ total_count: number }>().total_count;
    },
  };
};
export type Hosts = ReturnType<typeof createHosts>;
