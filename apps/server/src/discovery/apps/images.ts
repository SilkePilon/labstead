export interface ImageName {
  registry: string;
  path: string;
}

export function readImage(image: string): ImageName {
  const bare = image
    .trim()
    .toLowerCase()
    .replace(/@sha256:.*$/, '')
    .replace(/:[^/:]*$/, '');
  const parts = bare.split('/');
  const first = parts[0]!;
  const named = parts.length > 1 && (/[.:]/.test(first) || first === 'localhost');
  const path = (named ? parts.slice(1) : parts).filter((part, index) => index > 0 || part !== 'library').join('/');
  return { registry: named ? first : 'docker.io', path };
}

export function fitsImage(image: string | undefined, wanted: string): boolean {
  if (!image) return false;
  const seen = readImage(image);
  const asked = readImage(wanted);
  if (asked.path.endsWith('/*')) return seen.path.startsWith(asked.path.slice(0, -1));
  return seen.path === asked.path || seen.path.endsWith(`/library/${asked.path}`);
}
