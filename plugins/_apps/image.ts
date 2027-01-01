export interface ImageName {
  registry: string;
  repo: string;
  owner: string;
  base: string;
  tag?: string;
  digest?: string;
}

const isRegistry = (part: string) => /[.:]/.test(part) || part === 'localhost';

export function readImage(text: string): ImageName {
  const [named = '', digest] = text.split('@');
  const parts = named.split('/');
  const registry = parts.length > 1 && isRegistry(parts[0]!) ? parts.shift()! : 'docker.io';
  const last = parts.pop() ?? '';
  const colon = last.indexOf(':');
  const base = (colon < 0 ? last : last.slice(0, colon)).toLowerCase();
  const tag = colon < 0 ? undefined : last.slice(colon + 1);
  const owners = registry === 'docker.io' && parts[0] === 'library' ? parts.slice(1) : parts;
  const repo = [...owners, base].join('/').toLowerCase();
  return {
    registry,
    repo,
    owner: owners.join('/').toLowerCase(),
    base,
    ...(tag ? { tag } : {}),
    ...(digest ? { digest } : {}),
  };
}

export const isId = (text: string) => /^(sha256:)?[0-9a-f]{12,64}$/.test(text);

export function withoutTag(text: string): string {
  const { registry, repo } = readImage(text);
  return registry === 'docker.io' ? repo : `${registry}/${repo}`;
}

export function withTag(text: string): { image: string; tag: string } {
  const { tag, digest } = readImage(text);
  const image = digest ? text.split('@')[0]! : text;
  if (digest) return { image: withoutTag(text), tag: digest };
  return { image: withoutTag(image), tag: tag ?? 'latest' };
}
