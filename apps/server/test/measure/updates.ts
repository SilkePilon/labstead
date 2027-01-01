import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Past, UpdateStep, Waiting } from '@labstead/protocol';
import { parts } from '../../src/parts.ts';
import { createPlugins } from '../../src/plugins/index.ts';
import type { Updates } from '../../src/updates/index.ts';
import { createUpdates } from '../../src/updates/index.ts';
import { startTest } from '../kit/server.ts';

const env = { ...process.env, DOCKER_HOST: undefined };
const docker = (args: string[], input?: string) =>
  execFileSync('docker', args, {
    encoding: 'utf8',
    input,
    env: env as NodeJS.ProcessEnv,
    stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    maxBuffer: 1e9,
  }).trim();
const quietly = (args: string[]) => {
  try {
    return docker(args);
  } catch {
    return '';
  }
};
const engine = 'labstead-updates-docker';
const registry = 'labstead-updates-registry';
const base = 'public.ecr.aws/docker/library';
const begin = performance.now();
const say = (text: string) => console.log(`${((performance.now() - begin) / 1000).toFixed(1).padStart(6)} s  ${text}`);
const until = async <T>(
  what: string,
  read: () => T | undefined | false | Promise<T | undefined | false>,
  seconds = 60,
): Promise<T> => {
  const end = Date.now() + seconds * 1000;
  for (;;) {
    const found = await Promise.resolve()
      .then(read)
      .catch(() => undefined);
    if (found) return found;
    if (Date.now() > end) throw new Error(`Waited ${seconds} s for: ${what}`);
    await new Promise((done) => setTimeout(done, 200));
  }
};
const keep = process.env.KEEP === '1';
const shelf = mkdtempSync(join(tmpdir(), 'labstead-updates-'));
const plugins = resolve(import.meta.dirname, '../../../../plugins');
cpSync(join(plugins, 'docker'), join(shelf, 'docker'), { recursive: true });
symlinkSync(join(plugins, 'node_modules'), join(shelf, 'node_modules'));
const clean = () => {
  quietly(['rm', '-f', '-v', engine, registry]);
  for (const line of quietly([
    'images',
    '--format',
    '{{.Repository}}:{{.Tag}}',
    '--filter',
    'label=labstead.updates',
  ]).split('\n'))
    if (line) quietly(['rmi', line]);
};

let server: Awaited<ReturnType<typeof startTest>> | undefined;
try {
  const there = keep && quietly(['inspect', '-f', '{{.State.Running}}', engine]) === 'true';
  if (!there) {
    clean();
    docker([
      'run',
      '-d',
      '--name',
      registry,
      '--memory',
      '96m',
      '-p',
      '127.0.0.1::5000',
      '-e',
      'OTEL_TRACES_EXPORTER=none',
      'registry:3.1.5',
    ]);
    docker([
      'run',
      '-d',
      '--privileged',
      '--name',
      engine,
      '--memory',
      '700m',
      '-p',
      '127.0.0.1::2375',
      '-e',
      'DOCKER_TLS_CERTDIR=',
      'docker:29.10.2-dind',
      'dockerd',
      '--host=tcp://0.0.0.0:2375',
      '--host=unix:///var/run/docker.sock',
      '--insecure-registry=172.16.0.0/12',
      '--tls=false',
    ]);
  }
  const push = docker(['port', registry, '5000/tcp']).split('\n')[0]!;
  const pull = `${docker(['inspect', '-f', '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}', registry])}:5000`;
  const port = docker(['port', engine, '2375/tcp']).split('\n')[0]!;
  await until('the registry', async () => (await fetch(`http://${push}/v2/`)).ok);
  const publish = (name: string, tag: string, version: string, command: string) => {
    const image = `${push}/home/${name}:${tag}`;
    const file = `FROM alpine:3.25\nLABEL labstead.updates=1 org.opencontainers.image.version=${version}\nENV APP_VERSION=${version}\nHEALTHCHECK --interval=1s --timeout=2s --retries=2 CMD test -f /tmp/ok\nCMD ["sh","-c","${command}"]\n`;
    if (tag !== 'latest' && quietly(['image', 'inspect', '-f', '{{.Id}}', image])) return;
    docker(['build', '-q', '--provenance=false', '-t', image, '-'], file);
    docker(['push', '-q', image]);
  };
  const good = "trap 'exit 0' TERM; touch /tmp/ok; while :; do sleep 1; done";
  publish('web', '1.0.0', '1.0.0', good);
  publish('web', '1.0.1', '1.0.1', good);
  publish('api', '2.0.0', '2.0.0', good);
  publish('api', '2.1.0', '2.1.0', 'echo ERROR cannot read config; exit 1');
  publish('site', 'latest', '5.0.0', good);
  say('images are in the registry');
  await until('Docker', () => quietly(['exec', engine, 'docker', 'info', '-f', '{{.ServerVersion}}']));
  for (const [from, to] of [
    ['docker:29.10.2-dind', `${base}/docker:29-cli`],
    ['alpine:3.25', `${base}/busybox:1.38`],
  ] as const) {
    if (quietly(['exec', engine, 'docker', 'image', 'inspect', '-f', '{{.Id}}', to])) continue;
    execFileSync('sh', ['-c', `docker save ${from} | docker exec -i ${engine} docker load -q`], { stdio: 'pipe' });
    docker(['exec', engine, 'docker', 'tag', from, to]);
  }
  const compose = (name: string, tag: string) =>
    `# the stack of ${name}\nservices:\n  ${name}:\n    image: ${pull}/home/${name}:${tag} # keep this comment\n    container_name: ${name}\n    restart: unless-stopped\n    environment:\n      APP_VERSION: own\n`;
  for (const [name, tag] of [
    ['web', '1.0.0'],
    ['api', '2.0.0'],
    ['site', 'latest'],
  ] as const) {
    docker(
      ['exec', '-i', engine, 'sh', '-c', `mkdir -p /opt/stacks/${name} && cat > /opt/stacks/${name}/compose.yaml`],
      compose(name, tag),
    );
    docker(['exec', engine, 'docker', 'compose', '-f', `/opt/stacks/${name}/compose.yaml`, 'up', '-d', '--quiet-pull']);
  }
  say('three stacks run');
  publish('site', 'latest', '5.1.0', good);

  let updates: Updates | undefined;
  process.env.DOCKER_HOST = `tcp://${port}`;
  const onlyRegistry: typeof fetch = (url, init) => {
    const { host } = new URL(String(url));
    if (host !== pull) throw new Error(`The test asked ${host}`);
    return fetch(url, init);
  };
  server = await startTest(
    { LABSTEAD_LOG: process.env.LABSTEAD_LOG ?? 'warn', LABSTEAD_OFFLINE: 'off' },
    {
      parts: { ...parts, plugins: (core) => createPlugins(core, { folder: shelf, live: true }) },
      modules: [
        (core) =>
          (updates = createUpdates(core, { verifyFor: 20_000, lookEvery: 1000, every: 1000, fetch: onlyRegistry })),
      ],
    },
  );
  const owner = await server.owner();
  await owner.call('connections.save', { plugin: 'docker', fields: { address: `tcp://${port}` } });
  await owner.call('updates.rules', { failure: 'undo' });
  const waiting = async () => {
    const response = await owner.fetch('/api/live?topics=waiting');
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let text = '';
    for (;;) {
      const { value } = await reader.read();
      text += decoder.decode(value);
      const line = /^data: (\{.*"topic":"waiting".*\})$/m.exec(text)?.[1];
      if (line) {
        await reader.cancel();
        return (JSON.parse(line) as { set: Waiting[] }).set;
      }
    }
  };
  await until('the apps of Docker', () => server!.core.items.all('app').length >= 3, 90);
  const seen = server.core.items.all('app').map(({ id }) => id);
  if (seen.length !== 3) throw new Error(`The test sees more than its own apps: ${seen.length}`);
  say(
    `apps: ${server.core.items
      .all('app')
      .map(({ id }) => id)
      .join(', ')}`,
  );
  const list = await until('three updates', async () => {
    const found = await waiting();
    return found.length >= 3 && found;
  }).catch(async (fault) => {
    console.log(
      JSON.stringify(await owner.call('updates.tracked', {}), null, 1),
      JSON.stringify(await waiting(), null, 1),
    );
    throw fault;
  });
  for (const one of list)
    say(
      `${one.id}: ${one.installed} to ${one.available} ${one.size} ${one.state} "${one.verdict}" ${one.files.map(({ path }) => path).join()} ${one.checks.map(({ name, value }) => `${name}=${value}`).join(', ')}`,
    );
  const steps = (list: UpdateStep[]) => list.map(({ name, state }) => `${name} ${state}`).join(', ');
  const ids = list.map(({ id }) => id);
  await owner.call('updates.install', { ids, when: 'now', anyway: true });
  say('install all three');
  const past = await until(
    'three results',
    async () => {
      const found = (await owner.call('updates.past', { limit: 20 })) as Past[];
      return found.length >= 3 && found;
    },
    240,
  );
  for (const one of past)
    say(
      `${one.target.name}: ${one.installed} to ${one.available} ${one.state}, down ${one.downtime} ms, ${one.problem ?? 'no problem'} | ${steps(one.steps)}`,
    );
  const running = docker(['exec', engine, 'docker', 'ps', '--format', '{{.Names}} {{.Image}} {{.Status}}']);
  console.log(running);
  console.log(docker(['exec', engine, 'cat', '/opt/stacks/web/compose.yaml']));
  const web = past.find(({ target }) => target.id === 'web')!;
  await owner.call('updates.undo', { id: web.id });
  await until(
    'the rollback by hand',
    async () =>
      ((await owner.call('updates.past', { limit: 20 })) as Past[]).find(
        ({ id, state }) => id === web.id && state === 'rolledBack',
      ),
    120,
  );
  say(`rolled back by hand: ${docker(['exec', engine, 'docker', 'inspect', '-f', '{{.Config.Image}}', 'web'])}`);
  console.log(updates!.requests(), `rss ${(process.memoryUsage().rss / 1e6).toFixed(0)} MB`);
} finally {
  await server?.stop();
  rmSync(shelf, { recursive: true });
  if (!keep) clean();
}
process.exit(0);
