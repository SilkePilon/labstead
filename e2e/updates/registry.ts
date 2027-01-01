import { mkdirSync } from 'node:fs';
import { connect, createServer, type Socket } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { attempt, inMock, MOCK, onMock, readLab, run } from './lab.ts';

const PORT = 25_005;
export const REGISTRY = `127.0.0.1:${PORT}`;
const SPACE = `${REGISTRY}/labstead-updates`;
const NAME = 'labstead-updates-registry';
const IMAGE = 'public.ecr.aws/docker/library/registry:3.1.5';
const BASE = 'public.ecr.aws/docker/library/alpine:3.25';
export const mockAddress = (): string => readLab().docker!.address;

const folder = join(homedir(), '.cache/labstead/updates/registry');
export const CERTIFICATE = join(folder, 'registry.crt');
const KEY = join(folder, 'registry.key');
const TRUST = `/etc/docker/certs.d/${REGISTRY}`;

const makeCertificate = async () => {
  mkdirSync(folder, { recursive: true });
  await run('openssl', [
    ...['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '30'],
    ...['-subj', '/CN=labstead test registry', '-addext', `subjectAltName=IP:127.0.0.1,IP:${mockAddress()}`],
    ...['-keyout', KEY, '-out', CERTIFICATE],
  ]);
  await run('docker', ['exec', MOCK, 'mkdir', '-p', TRUST]);
  await run('docker', ['cp', '-q', CERTIFICATE, `${MOCK}:${TRUST}/ca.crt`]);
};

const relay = async () => {
  const open = new Set<Socket>();
  const server = createServer((near) => {
    const far = connect({ host: mockAddress(), port: PORT });
    for (const [one, other] of [
      [near, far],
      [far, near],
    ] as const) {
      open.add(one);
      one.pipe(other);
      one.on('error', () => other.destroy());
      one.on('close', () => {
        open.delete(one);
        other.destroy();
      });
    }
  });
  await new Promise<void>((done, fail) => server.once('error', fail).listen(PORT, '127.0.0.1', done));
  return () => {
    for (const socket of open) socket.destroy();
    return new Promise<void>((done) => server.close(() => done()));
  };
};

export const startRegistry = async () => {
  if (!(await attempt('docker', ['image', 'inspect', '-f', '{{.Id}}', IMAGE])))
    await run('docker', ['pull', '-q', IMAGE]);
  await attempt('docker', ['rm', '-f', '-v', NAME]);
  await makeCertificate();
  await run('docker', [
    ...['create', '--name', NAME, '--network', `container:${MOCK}`, '--memory', '128m'],
    ...['-e', `REGISTRY_HTTP_ADDR=0.0.0.0:${PORT}`, '-e', 'REGISTRY_HTTP_DEBUG_ADDR=127.0.0.1:25006'],
    ...['-e', 'REGISTRY_HTTP_TLS_CERTIFICATE=/registry.crt', '-e', 'REGISTRY_HTTP_TLS_KEY=/registry.key'],
    ...['-e', 'OTEL_TRACES_EXPORTER=none', '-e', 'REGISTRY_LOG_LEVEL=warn', IMAGE],
  ]);
  await run('docker', ['cp', '-q', CERTIFICATE, `${NAME}:/registry.crt`]);
  await run('docker', ['cp', '-q', KEY, `${NAME}:/registry.key`]);
  await run('docker', ['start', NAME]);
  const close = await relay();
  const late = Date.now() + 20_000;
  while (!(await attempt('curl', ['-sf', '--cacert', CERTIFICATE, `https://${REGISTRY}/v2/`]))) {
    if (Date.now() > late) throw new Error('The test registry does not answer');
    await new Promise((done) => setTimeout(done, 100));
  }
  return async () => {
    await close();
    await attempt('docker', ['rm', '-f', '-v', NAME]);
    const made = await attempt('docker', ['images', '-q', '--filter', 'label=labstead.updates.e2e']);
    if (made) await attempt('docker', ['rmi', '-f', ...new Set(made.split('\n'))]);
    const pulled = await attempt('docker', [
      'exec',
      MOCK,
      'docker',
      'images',
      '-q',
      '--filter',
      'label=labstead.updates.e2e',
    ]);
    await inMock(`rm -rf ${TRUST}`);
    if (pulled) await onMock('rmi', '-f', ...new Set(pulled.split('\n'))).catch(() => undefined);
  };
};

const page = (version: string) =>
  `trap 'exit 0' TERM; mkdir -p /www; echo ${version} > /www/index.html; while :; do { printf 'HTTP/1.0 200 OK\\r\\n\\r\\n'; cat /www/index.html; } | nc -l -p 8080 >/dev/null; done & wait`;
const broken = 'echo ERROR cannot read the configuration; exit 1';

export const imageOf = (name: string, tag: string) => `${SPACE}/${name}:${tag}`;
export const publish = async (
  name: string,
  tag: string,
  { version = tag, fails = false }: { version?: string; fails?: boolean } = {},
) => {
  const image = imageOf(name, tag);
  const command = JSON.stringify(['sh', '-c', fails ? broken : page(version)]);
  const file = `FROM ${BASE}\nLABEL labstead.updates.e2e=1 org.opencontainers.image.version=${version}\nENV RELEASE=${version}\nHEALTHCHECK --interval=1s --timeout=2s --retries=5 CMD wget -q -O /dev/null http://127.0.0.1:8080/\nCMD ${command}\n`;
  await run('docker', ['build', '-q', '--pull=false', '--provenance=false', '-t', image, '-'], file);
  await run('docker', ['push', '-q', image]);
  return image;
};

export const copyImage = async (from: string, name: string, tag: string) => {
  if (!(await attempt('docker', ['image', 'inspect', '-f', '{{.Id}}', from])))
    await run('docker', ['pull', '-q', from]);
  const image = imageOf(name, tag);
  await run('docker', ['tag', from, image]);
  await run('docker', ['push', '-q', image]);
  await run('docker', ['rmi', image]);
  return image;
};
