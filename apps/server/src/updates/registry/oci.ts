import type { Clock } from '../clock.ts';
import { createAuth, type Logins } from './auth.ts';
import { type Gate, Refused, type Reply } from './gate.ts';
import { HUB, type ImageRef } from './ref.ts';

export interface Build {
  arch: string;
  digest: string;
  size: number | null;
}
export interface Manifest {
  digest: string;
  builds: Build[];
  annotations: Record<string, string>;
  config?: string;
}
export interface ImageConfig {
  created: number | null;
  labels: Record<string, string>;
  env: string[];
}
export type Cursor = [before: string, last: string];
export interface Listing {
  tags: string[];
  cursor?: Cursor;
  whole: boolean;
}

const indexTypes = [
  'application/vnd.oci.image.index.v1+json',
  'application/vnd.docker.distribution.manifest.list.v2+json',
];
const manifestTypes = [
  'application/vnd.oci.image.manifest.v1+json',
  'application/vnd.docker.distribution.manifest.v2+json',
];
const accept = [...indexTypes, ...manifestTypes].join(', ');
const mostPages = 80;

interface RawManifest {
  manifests?: { digest: string; size: number; platform?: { architecture?: string; os?: string; variant?: string } }[];
  config?: { digest: string; size: number };
  layers?: { size: number }[];
  annotations?: Record<string, string>;
}
interface RawConfig {
  created?: string;
  architecture?: string;
  config?: { Labels?: Record<string, string> | null; Env?: string[] | null };
}

const isLocal = (host: string) => {
  const name = host.replace(/:\d+$/, '');
  return (
    name === 'localhost' ||
    !name.includes('.') ||
    /\.(local|lan|home|internal|arpa)$/.test(name) ||
    /^(127|10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(name)
  );
};
const isDropped = (fault: unknown) => fault instanceof TypeError;
const linkOf = (reply: Reply, base: string) => {
  const found = /<?([^<>;,\s]+)>?\s*;\s*rel="?next"?/.exec(reply.headers.get('link') ?? '')?.[1];
  return found ? new URL(found, base).href : undefined;
};
const sizeOf = ({ layers, config }: RawManifest) =>
  layers ? layers.reduce((sum, { size }) => sum + size, config?.size ?? 0) : null;
export const dateOf = (text: string | undefined) => {
  const time = Date.parse(text ?? '');
  return Number.isFinite(time) && time > Date.UTC(2010, 0) ? time : null;
};

export const pushOrdered = (host: string) => host === 'ghcr.io' || host === 'lscr.io';

export const createOci = (gate: Gate, logins: Logins, clock: Clock) => {
  const ask = createAuth(gate, logins, clock);
  const plain = new Set<string>();
  const secure = new Set<string>();

  const open = async (ref: ImageRef, path: string, options: Parameters<typeof ask>[3] = {}) => {
    const host = ref.host === HUB ? 'registry-1.docker.io' : ref.host;
    const url = (scheme: string) => `${scheme}://${host}/v2/${ref.path}/${path}`;
    if (plain.has(host)) return ask(ref.host, ref.path, url('http'), options);
    const safely = async () => {
      const reply = await ask(ref.host, ref.path, url('https'), options);
      secure.add(host);
      return reply;
    };
    try {
      return await safely();
    } catch (fault) {
      if (fault instanceof Refused) secure.add(host);
      if (!isDropped(fault)) throw fault;
      if (secure.has(host) || !isLocal(host)) return safely();
      try {
        const reply = await ask(ref.host, ref.path, url('http'), options);
        plain.add(host);
        return reply;
      } catch (second) {
        const speaksPlain = second instanceof Refused && second.status !== 400;
        if (speaksPlain) plain.add(host);
        throw speaksPlain ? second : fault;
      }
    }
  };
  const raw = async (ref: ImageRef, which: string) => {
    const reply = await open(ref, `manifests/${which}`, { headers: { accept } });
    return { digest: reply.headers.get('docker-content-digest') ?? which, body: reply.json<RawManifest>() };
  };

  const list = async (ref: ImageRef, after?: string) => {
    const tags: string[] = [];
    let page: string | undefined = `tags/list?n=1000${after ? `&last=${encodeURIComponent(after)}` : ''}`;
    for (let count = 0; page && count < mostPages; count++) {
      const reply: Reply = page.startsWith('http') ? await ask(ref.host, ref.path, page) : await open(ref, page);
      tags.push(...(reply.json<{ tags: string[] | null }>().tags ?? []));
      page = linkOf(reply, reply.url);
    }
    return tags;
  };

  return {
    async tags(ref: ImageRef, cursor?: Cursor): Promise<Listing> {
      const fresh = cursor && (await list(ref, cursor[0]));
      const resumed = fresh?.[0] === cursor?.[1] ? fresh : undefined;
      const tags = resumed ?? (await list(ref));
      const [before, last] = tags.slice(-2);
      const next: Cursor | undefined = before && last ? [before, last] : resumed && cursor;
      return { tags, whole: !resumed, ...(next && pushOrdered(ref.host) && { cursor: next }) };
    },
    async tagsAfter(ref: ImageRef, tag: string): Promise<Listing> {
      const after = pushOrdered(ref.host) ? await list(ref, tag) : [];
      if (!after.length && !(pushOrdered(ref.host) && (await this.digest(ref, tag)))) return this.tags(ref);
      const [before, last] = after.slice(-2);
      return { tags: after, whole: true, ...(before && last && { cursor: [before, last] as Cursor }) };
    },
    async digest(ref: ImageRef, which: string): Promise<string | null> {
      const reply = await open(ref, `manifests/${which}`, { method: 'HEAD', headers: { accept }, ok: [404] });
      return reply.status === 404 ? null : reply.headers.get('docker-content-digest');
    },
    async manifest(ref: ImageRef, which: string): Promise<Manifest> {
      const { digest, body } = await raw(ref, which);
      const annotations = body.annotations ?? {};
      if (!body.manifests) {
        return {
          digest,
          annotations,
          builds: [{ arch: '', digest, size: sizeOf(body) }],
          ...(body.config && { config: body.config.digest }),
        };
      }
      const real = body.manifests.filter(
        ({ platform }) => platform?.os === 'linux' && platform.architecture !== 'unknown',
      );
      return {
        digest,
        annotations,
        builds: real.map(({ digest: one, platform }) => ({ arch: platform!.architecture!, digest: one, size: null })),
      };
    },
    async build(ref: ImageRef, digest: string): Promise<{ size: number | null; config?: string }> {
      const { body } = await raw(ref, digest);
      return { size: sizeOf(body), ...(body.config && { config: body.config.digest }) };
    },
    async config(ref: ImageRef, digest: string): Promise<ImageConfig & { arch: string }> {
      const body = (await open(ref, `blobs/${digest}`, { most: 4 * 1024 * 1024 })).json<RawConfig>();
      const labels = body.config?.Labels ?? {};
      return {
        arch: body.architecture ?? '',
        created: dateOf(body.created) ?? dateOf(labels['org.opencontainers.image.created']),
        labels,
        env: (body.config?.Env ?? []).map((line) => line.split('=')[0]!),
      };
    },
    async blob(ref: ImageRef, digest: string) {
      return (await open(ref, `blobs/${digest}`)).text();
    },
  };
};
export type Oci = ReturnType<typeof createOci>;
export const missing = (fault: unknown) => fault instanceof Refused && [401, 403, 404].includes(fault.status);
