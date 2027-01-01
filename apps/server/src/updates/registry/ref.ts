export interface ImageRef {
  host: string;
  path: string;
  tag?: string;
  digest?: string;
}

const hubNames = new Set(['docker.io', 'index.docker.io', 'registry-1.docker.io', 'registry.hub.docker.com']);
export const HUB = 'docker.io';

export const parseRef = (text: string): ImageRef | undefined => {
  const clean = text
    .trim()
    .replace(/^(docker-pullable|docker|https?|oci):\/\//, '')
    .replace(/\/+$/, '');
  const [named = '', digest] = clean.split('@');
  if (!named || named.startsWith('sha256:') || /^[a-f0-9]{64}$/.test(named)) return undefined;
  const slash = named.indexOf('/');
  const first = slash < 0 ? '' : named.slice(0, slash);
  const hasHost = first.includes('.') || first.includes(':') || first === 'localhost';
  const rest = hasHost ? named.slice(slash + 1) : named;
  const colon = rest.lastIndexOf(':');
  const tagged = colon > rest.lastIndexOf('/');
  const path = (tagged ? rest.slice(0, colon) : rest).toLowerCase();
  const tag = tagged ? rest.slice(colon + 1) : undefined;
  if (!/^[a-z0-9]+(?:[._/-]+[a-z0-9]+)*$/.test(path)) return undefined;
  const host = hasHost && !hubNames.has(first) ? first : HUB;
  return {
    host,
    path: host === HUB && !path.includes('/') ? `library/${path}` : path,
    ...(tag && { tag }),
    ...(digest && { digest }),
  };
};

export const sourceOf = ({ host, path }: ImageRef) =>
  host === HUB ? path.replace(/^library\//, '') : `${host}/${path}`;
export const keyOf = ({ host, path }: ImageRef) => `${host}/${path}`;
export const nameOf = ({ path }: ImageRef) => path.slice(path.lastIndexOf('/') + 1);
export const writeRef = (ref: ImageRef) =>
  `${sourceOf(ref)}${ref.tag ? `:${ref.tag}` : ''}${ref.digest ? `@${ref.digest}` : ''}`;
