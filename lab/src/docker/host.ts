import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { hubHosts, mirrorUrl, startMirror } from '../mirror.ts';
import { addresses, ensureNetwork, networkName } from '../network.ts';
import { cacheDir, named } from '../paths.ts';
import { attempt, docker, type RunOptions } from '../shell.ts';
import { waitFor } from '../wait.ts';

export const hostName = 'mini';
export const container = named('docker');
export const volumes = {
  engine: named('docker-engine'),
  appdata: named('docker-appdata'),
  media: named('docker-media'),
};
export const folders = {
  socket: join(cacheDir, 'docker', 'run'),
  stacks: join(cacheDir, 'docker', 'stacks'),
};

const tcpPorts = [
  53, 80, 81, 443, 1883, 2019, 2375, 3000, 3001, 3002, 3010, 5001, 5055, 5230, 7878, 8010, 8080, 8081, 8082, 8083, 8084,
  8085, 8086, 8087, 8088, 8089, 8090, 8096, 8123, 8180, 8222, 8989, 9000, 9090, 9091, 9100, 9696,
];

export const localPort = (port: number) => 20000 + port;
export const localUrl = (port: number) => `http://127.0.0.1:${localPort(port)}`;
export const networkUrl = (port: number) => `http://${addresses.docker}:${port}`;

export const inside = (args: string[], options?: RunOptions) => docker(['exec', '-i', container, ...args], options);
export const tryInside = (args: string[], options?: RunOptions) =>
  attempt('docker', ['exec', '-i', container, ...args], options);
export const engine = (args: string[], options?: RunOptions) => inside(['docker', ...args], options);
export const tryEngine = (args: string[], options?: RunOptions) => tryInside(['docker', ...args], options);

export async function hostRuns(): Promise<boolean> {
  const found = await attempt('docker', ['inspect', '-f', '{{.State.Running}}', container]);
  return found.stdout.trim() === 'true';
}

function hostArguments(): string[] {
  const user = process.getuid!();
  return [
    '--name',
    container,
    '--hostname',
    hostName,
    '--privileged',
    '--network',
    networkName,
    '--ip',
    addresses.docker,
    '--dns',
    '1.1.1.1',
    '--dns',
    '9.9.9.9',
    '--memory',
    '6g',
    '--cpus',
    '10',
    '--stop-timeout',
    '90',
    '-e',
    'DOCKER_TLS_CERTDIR=',
    '-v',
    `${volumes.engine}:/var/lib/docker`,
    '-v',
    `${volumes.appdata}:/opt/appdata`,
    '-v',
    `${volumes.media}:/srv/media`,
    '-v',
    `${folders.stacks}:/opt/stacks`,
    '-v',
    `${folders.socket}:/run/lab`,
    ...tcpPorts.flatMap((port) => ['-p', `127.0.0.1:${localPort(port)}:${port}`]),
    '-p',
    `127.0.0.1:${localPort(53)}:53/udp`,
    ...hubHosts.flatMap((host) => ['--add-host', `${host}:127.0.0.1`]),
    'public.ecr.aws/docker/library/docker:29.10.2-dind',
    '--host',
    'unix:///run/lab/docker.sock',
    '--host',
    'tcp://0.0.0.0:2375',
    '--tls=false',
    '--group',
    String(user),
    '--registry-mirror',
    mirrorUrl,
    '--insecure-registry',
    `${addresses.mirror}:5000`,
    '--dns',
    '1.1.1.1',
    '--dns',
    '9.9.9.9',
    '--max-concurrent-downloads',
    '6',
  ];
}

async function createHost(): Promise<void> {
  const args = hostArguments();
  const made = createHash('sha256').update(args.join(' ')).digest('hex');
  const existing = await attempt('docker', ['inspect', '-f', '{{index .Config.Labels "made"}}', container]);
  if (existing.stdout.trim() === made) {
    await docker(['start', container]);
    return;
  }
  if (existing.code === 0) {
    await attempt('docker', ['stop', container], { seconds: 150 });
    await docker(['rm', container]);
  }
  await docker(['run', '-d', '--label', `made=${made}`, ...args]);
}

export async function startHost(): Promise<void> {
  await ensureNetwork();
  await startMirror();
  await mkdir(folders.socket, { recursive: true });
  await mkdir(folders.stacks, { recursive: true });
  await createHost();
  await waitFor('Docker host', 120, async () => (await tryEngine(['version'])).code === 0);
}
