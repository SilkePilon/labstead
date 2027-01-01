import { createHash } from 'node:crypto';

export interface FakeImage {
  archs?: string[];
  at?: string;
  labels?: Record<string, string>;
  env?: string[];
  size?: number;
  salt?: string;
}
export interface FakeRelease {
  tag: string;
  body?: string;
  at?: string;
  preview?: boolean;
}
type Reply = { status?: number; body?: unknown; headers?: Record<string, string> };

const sha = (text: string) => `sha256:${createHash('sha256').update(text).digest('hex')}`;
const index = 'application/vnd.oci.image.index.v1+json';

export const createWorld = () => {
  const images = new Map<string, Map<string, FakeImage>>();
  const releases = new Map<string, FakeRelease[]>();
  const advisories = new Map<string, unknown[]>();
  const archived = new Set<string>();
  const about = new Map<string, string>();
  const pages = new Map<string, (request: Request) => Reply>();
  const asked: string[] = [];
  const blobs = new Map<string, unknown>();

  const built = (path: string, image: FakeImage) => {
    const archs = image.archs ?? ['amd64', 'arm64'];
    const manifests = archs.map((arch) => {
      const config = {
        architecture: arch,
        created: image.at ?? '2026-12-20T10:00:00Z',
        config: { Labels: image.labels ?? {}, Env: (image.env ?? []).map((name) => `${name}=x`) },
        salt: `${path} ${image.salt ?? ''}`,
      };
      const configDigest = sha(JSON.stringify(config));
      blobs.set(configDigest, config);
      const manifest = {
        config: { digest: configDigest, size: 1000 },
        layers: [{ size: (image.size ?? 50_000_000) - 1000 }],
      };
      const digest = sha(JSON.stringify(manifest));
      blobs.set(digest, manifest);
      return { digest, size: 500, platform: { architecture: arch, os: 'linux' } };
    });
    const body = { manifests };
    const digest = sha(JSON.stringify(body));
    blobs.set(digest, body);
    return { digest, body, manifests };
  };
  const digestOf = (image: string, tag: string) => built(image, images.get(image)!.get(tag)!).digest;

  const registry = (host: string, url: URL, request: Request): Reply => {
    const [, path = '', what = '', which = ''] = /^\/v2\/(.+)\/(tags|manifests|blobs)\/(.+)$/.exec(url.pathname) ?? [];
    const key = host === 'registry-1.docker.io' ? `docker.io/${path}` : `${host}/${path}`;
    const tags = images.get(key);
    if (!tags) return { status: 404, body: {} };
    if (what === 'tags') {
      const all = [...tags.keys()];
      const last = url.searchParams.get('last');
      const pushed = host === 'ghcr.io' || host === 'lscr.io';
      const sorted = pushed ? all : all.sort();
      const from = last ? sorted.indexOf(last) + 1 : 0;
      return { body: { name: path, tags: last && !sorted.includes(last) ? null : sorted.slice(from) } };
    }
    if (what === 'blobs') return { body: blobs.get(which) };
    const image = tags.get(which);
    const found = image ? built(key, image) : blobs.has(which) ? { digest: which, body: blobs.get(which) } : undefined;
    if (!found) return { status: 404, body: {} };
    return {
      body: request.method === 'HEAD' ? '' : found.body,
      headers: { 'docker-content-digest': found.digest, 'content-type': index },
    };
  };
  const hub = (url: URL): Reply => {
    const [, space, name, tag] =
      /^\/v2\/namespaces\/([^/]+)\/repositories\/([^/]+)(?:\/tags(?:\/(.+))?)?$/.exec(url.pathname) ?? [];
    const key = `docker.io/${space}/${name}`;
    const tags = images.get(key);
    if (!tags) return { status: 404, body: {} };
    if (!url.pathname.includes('/tags')) return { body: { description: about.get(key) ?? '', full_description: '' } };
    const shape = ([tagName, image]: [string, FakeImage]) => {
      const { digest, manifests } = built(key, image);
      return {
        name: tagName,
        digest,
        tag_last_pushed: image.at ?? '2026-12-20T10:00:00Z',
        images: manifests.map((one) => ({
          architecture: one.platform.architecture,
          os: 'linux',
          digest: one.digest,
          size: image.size ?? 50_000_000,
        })),
      };
    };
    if (tag)
      return tags.has(decodeURIComponent(tag))
        ? { body: shape([tag, tags.get(decodeURIComponent(tag))!]) }
        : { status: 404, body: {} };
    return {
      body: {
        results: [...tags]
          .map(shape)
          .sort((a, b) => b.tag_last_pushed.localeCompare(a.tag_last_pushed))
          .slice(0, 100),
      },
    };
  };
  const github = (url: URL): Reply => {
    const [, repo = '', what = ''] = /^\/repos\/([^/]+\/[^/]+)\/?(.*)$/.exec(url.pathname) ?? [];
    if (what === 'releases') {
      const list = url.searchParams.get('page') === '1' ? (releases.get(repo) ?? []) : [];
      return {
        body: list.map(({ tag, body = '', at = '2026-12-20T09:00:00Z', preview = false }) => ({
          tag_name: tag,
          body,
          published_at: at,
          prerelease: preview,
          html_url: `https://github.com/${repo}/releases/tag/${tag}`,
        })),
      };
    }
    if (what === 'security-advisories') return { body: advisories.get(repo) ?? [] };
    return releases.has(repo) ? { body: { archived: archived.has(repo), full_name: repo } } : { status: 404, body: {} };
  };

  const answer = (request: Request): Reply => {
    const url = new URL(request.url);
    const page = pages.get(`${url.host}${url.pathname}`) ?? pages.get(url.host);
    if (page) return page(request);
    if (url.host === 'api.github.com') return github(url);
    if (url.host === 'hub.docker.com') return hub(url);
    if (url.pathname.startsWith('/v2/')) return registry(url.host, url, request);
    return { status: 404, body: {} };
  };

  const world = {
    drop: () => false,
    asked,
    images,
    releases,
    advisories,
    archived,
    about,
    pages,
    digestOf,
    image(name: string, tags: Record<string, FakeImage> | string[]) {
      const entries = Array.isArray(tags)
        ? tags.map((tag): [string, FakeImage] => [tag, { salt: tag }])
        : Object.entries(tags);
      const known = images.get(name) ?? new Map<string, FakeImage>();
      for (const [tag, image] of entries) known.set(tag, { salt: tag, ...image });
      images.set(name, known);
    },
    async fetch(input: string | URL | globalThis.Request, init?: RequestInit): Promise<Response> {
      const request = new Request(input, { ...init, signal: null });
      asked.push(`${request.method} ${request.url}`);
      if (world.drop()) throw new TypeError('fetch failed');
      const { status = 200, body, headers = {} } = answer(request);
      const text = typeof body === 'string' ? body : JSON.stringify(body ?? {});
      const response = new Response(request.method === 'HEAD' || status === 304 ? null : text, { status, headers });
      Object.defineProperty(response, 'url', { value: request.url });
      return response;
    },
  };
  return world;
};
export type World = ReturnType<typeof createWorld>;
