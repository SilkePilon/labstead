import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

interface Known {
  processors: string[];
  size?: number;
  health?: boolean;
  user?: string;
}
interface Manifest {
  errors?: unknown;
  manifests?: { digest: string; platform?: { os: string; architecture: string } }[];
  config?: { digest: string };
  layers?: { size: number }[];
}

const PAUSE_MS = 400;
const folder = resolve(import.meta.dirname, '../../../../../store');
const file = join(folder, 'images.json');
const withHub = process.argv.includes('--docker-hub');
const accept = [
  'application/vnd.oci.image.index.v1+json',
  'application/vnd.docker.distribution.manifest.list.v2+json',
  'application/vnd.oci.image.manifest.v1+json',
  'application/vnd.docker.distribution.manifest.v2+json',
].join(',');
const tokens: Record<string, (name: string) => string> = {
  'ghcr.io': (name) => `https://ghcr.io/token?scope=repository:${name}:pull`,
  'codeberg.org': (name) => `https://codeberg.org/v2/token?service=container_registry&scope=repository:${name}:pull`,
  'public.ecr.aws': (name) => `https://public.ecr.aws/token/?scope=repository:${name}:pull`,
  'registry-1.docker.io': (name) =>
    `https://auth.docker.io/token?service=registry.docker.io&scope=repository:${name}:pull`,
};
const hosts: Record<string, string> = { 'lscr.io': 'ghcr.io', 'docker.io': 'registry-1.docker.io' };

const readJson = async <T>(url: string, headers: Record<string, string> = {}): Promise<T> =>
  (await (await fetch(url, { headers, signal: AbortSignal.timeout(20_000) })).json()) as T;

const look = async (image: string): Promise<Known> => {
  const [, place = '', name = '', tag = ''] = /^([^/]+)\/(.+):([^:/]+)$/.exec(image) ?? [];
  const host = hosts[place] ?? place;
  const headers: Record<string, string> = { accept };
  const ask = tokens[host];
  if (ask) headers.authorization = `Bearer ${(await readJson<{ token: string }>(ask(name))).token}`;
  const base = `https://${host}/v2/${name}`;
  const top = await readJson<Manifest>(`${base}/manifests/${tag}`, headers);
  if (top.errors) throw new Error(`${image} does not exist`);
  const list = (top.manifests ?? []).filter(({ platform }) => platform?.os === 'linux');
  const one = list.find(({ platform }) => platform!.architecture === 'amd64');
  const main = one ? await readJson<Manifest>(`${base}/manifests/${one.digest}`, headers) : top;
  const about = await readJson<{ architecture: string; config?: { User?: string; Healthcheck?: unknown } }>(
    `${base}/blobs/${main.config!.digest}`,
    headers,
  );
  return {
    processors: list.length
      ? [...new Set(list.map(({ platform }) => platform!.architecture))].sort()
      : [about.architecture],
    size: (main.layers ?? []).reduce((sum, { size }) => sum + size, 0),
    ...(about.config?.Healthcheck ? { health: true } : {}),
    ...(about.config?.User ? { user: about.config.User } : {}),
  };
};

const known = (() => {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Record<string, Known>;
  } catch {
    return {};
  }
})();
const images = new Set(
  readdirSync(folder)
    .filter((name) => name.endsWith('.yaml'))
    .flatMap((name) =>
      [...readFileSync(join(folder, name), 'utf8').matchAll(/^\s+image: (\S+)$/gm)].map(([, one]) => one!),
    ),
);
const next: Record<string, Known> = {};
const waiting = [...images].sort();
let faults = 0;
const save = () => {
  const list = Object.entries(next).sort(([one], [two]) => one.localeCompare(two));
  writeFileSync(file, `${JSON.stringify(Object.fromEntries(list), null, 2)}\n`);
};
const lane = async () => {
  for (let image = waiting.shift(); image; image = waiting.shift()) {
    if (known[image]) next[image] = known[image]!;
    else if (image.startsWith('docker.io/') && !withHub) process.stderr.write(`${image}: skipped, add --docker-hub\n`);
    else {
      try {
        next[image] = await look(image);
        save();
      } catch (error) {
        faults++;
        process.stderr.write(`${image}: ${error instanceof Error ? error.message : error}\n`);
      }
      await pause(PAUSE_MS);
    }
  }
};
await Promise.all([lane(), lane()]);
save();
process.stdout.write(`${Object.keys(next).length} of ${images.size} images are known\n`);
process.exitCode = faults ? 1 : 0;
