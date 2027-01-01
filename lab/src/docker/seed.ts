import { cp, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { labDir } from '../paths.ts';
import { docker, run } from '../shell.ts';
import { container, folders, inside, tryInside } from './host.ts';
import { mosquittoHash, qbittorrentHash, type Secrets } from './secrets.ts';

const source = join(labDir, 'docker');

export async function writeStacks(stacks: string[], secrets: Secrets): Promise<void> {
  for (const stack of stacks) {
    const target = join(folders.stacks, stack);
    await cp(join(source, 'stacks', stack), target, { recursive: true });
    const compose = await readFile(join(target, 'compose.yaml'), 'utf8');
    const used = Object.keys(secrets).filter((name) => compose.includes(`\${${name}}`));
    if (used.length > 0) {
      await writeFile(join(target, '.env'), used.map((name) => `${name}=${secrets[name]}\n`).join(''), { mode: 0o600 });
    }
  }
}

async function fillIn(folder: string, secrets: Secrets): Promise<void> {
  const values: Secrets = {
    ...secrets,
    QBITTORRENT_HASH: qbittorrentHash(secrets.QBITTORRENT_PASSWORD),
    MQTT_HASH: mosquittoHash(secrets.MQTT_PASSWORD),
  };
  for (const entry of await readdir(folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    const text = await readFile(path, 'utf8');
    const filled = text.replaceAll(/@([A-Z_]+)@/g, (found, name) => values[name] ?? found);
    if (filled !== text) await writeFile(path, filled);
  }
}

export async function seedAppData(secrets: Secrets): Promise<void> {
  const work = await mkdtemp(join(tmpdir(), 'labstead-lab-'));
  try {
    for (const app of await readdir(join(source, 'appdata'))) {
      if ((await tryInside(['test', '-e', `/opt/appdata/${app}`])).code === 0) continue;
      const folder = join(work, app);
      await cp(join(source, 'appdata', app), folder, { recursive: true });
      await fillIn(folder, secrets);
      await run('chmod', ['-R', 'a+rX', folder]);
      await docker(['cp', '-q', folder, `${container}:/opt/appdata/${app}`]);
    }
    await inside(['mkdir', '-p', '/opt/appdata/seerr', '/srv/media']);
    await inside([
      'chown',
      '-R',
      '1000:1000',
      '/opt/appdata/seerr',
      '/opt/appdata/sonarr',
      '/opt/appdata/radarr',
      '/opt/appdata/prowlarr',
      '/opt/appdata/qbittorrent',
      '/srv/media',
    ]);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
