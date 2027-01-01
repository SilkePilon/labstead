import { addresses, ensureNetwork, networkName } from './network.ts';
import { named } from './paths.ts';
import { attempt, docker } from './shell.ts';

const name = named('mirror');
const upstream = process.env.LAB_DOCKER_HUB === 'on';
const mode = upstream ? 'docker-hub' : 'cache-only';
export const mirrorUrl = `http://${addresses.mirror}:5000`;
export const hubHint = 'If it is only on Docker Hub and not in the cache yet, run once with LAB_DOCKER_HUB=on';

export const hubHosts = [
  'docker.io',
  'registry-1.docker.io',
  'auth.docker.io',
  'index.docker.io',
  'hub.docker.com',
  'registry.hub.docker.com',
];

export async function startMirror(): Promise<void> {
  await ensureNetwork();
  const existing = await attempt('docker', ['inspect', '-f', '{{index .Config.Labels "mode"}}', name]);
  if (existing.stdout.trim() === mode && (await attempt('docker', ['start', name])).code === 0) return;
  await attempt('docker', ['rm', '-f', name]);
  await docker([
    'run',
    '-d',
    '--name',
    name,
    '--label',
    `mode=${mode}`,
    '--network',
    networkName,
    '--ip',
    addresses.mirror,
    '--memory',
    '256m',
    '-e',
    'REGISTRY_LOG_LEVEL=warn',
    '-e',
    'OTEL_TRACES_EXPORTER=none',
    '-e',
    upstream
      ? 'REGISTRY_PROXY_REMOTEURL=https://registry-1.docker.io'
      : 'REGISTRY_STORAGE_MAINTENANCE_READONLY={"enabled":true}',
    '-v',
    `${named('mirror-data')}:/var/lib/registry`,
    'public.ecr.aws/docker/library/registry:3.1.5',
  ]);
}

export async function stopMirrorWhenUnused(): Promise<void> {
  const running = await docker(['ps', '--filter', `network=${networkName}`, '--format', '{{.Names}}']);
  if (running === name) await docker(['stop', '-t', '5', name]);
}

export async function removeMirror(): Promise<void> {
  await attempt('docker', ['rm', '-f', name]);
  await attempt('docker', ['volume', 'rm', '-f', named('mirror-data')]);
}
