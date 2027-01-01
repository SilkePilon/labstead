import { execFileSync } from 'node:child_process';
import type { Tracked, Waiting } from '@labstead/protocol';
import { PASSWORD, Stream, Visitor } from '../kit/server.ts';

const out = process.argv[2];
if (!out) throw new Error('Give the folder of a build: node scripts/build.ts --no-types --out <folder>');
const engine = 'labstead-updates-docker';
const registry = 'labstead-updates-registry';
const docker = (args: string[], input?: string) =>
  execFileSync('docker', args, {
    encoding: 'utf8',
    input,
    stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
  }).trim();
const inside = (...args: string[]) => docker(['exec', engine, 'docker', ...args]);
const addressOf = (name: string) =>
  docker(['inspect', '-f', '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}', name]);
const begin = performance.now();
const say = (text: string) => console.log(`${((performance.now() - begin) / 1000).toFixed(1).padStart(6)} s  ${text}`);
const until = async <T>(what: string, read: () => Promise<T | undefined | false>, seconds = 60): Promise<T> => {
  const end = Date.now() + seconds * 1000;
  let last: unknown;
  for (;;) {
    const found = await read().catch((fault) => void (last = fault));
    if (found) return found;
    if (Date.now() > end) throw new Error(`Waited ${seconds} s for: ${what}. ${last}`);
    await new Promise((done) => setTimeout(done, 300));
  }
};

const push = docker(['port', registry, '5000/tcp']).split('\n')[0]!;
const pull = `${addressOf(registry)}:5000`;
for (const version of ['0.1.0', '0.1.1']) {
  const image = `${push}/home/labstead:${version}`;
  docker(
    ['build', '-q', '--provenance=false', '-t', image, '-f', '-', out],
    `FROM labstead:dev\nLABEL labstead.updates=1 org.opencontainers.image.version=${version}\nCOPY . /app/\n`,
  );
  docker(['push', '-q', image]);
}
say('two versions of the site are in the registry');
const folder = '/opt/stacks/labstead';
docker(
  ['exec', '-i', engine, 'sh', '-c', `rm -rf ${folder}; mkdir -p ${folder} && cat > ${folder}/compose.yaml`],
  `services:\n  labstead:\n    image: ${pull}/home/labstead:0.1.0\n    container_name: labstead\n    restart: unless-stopped\n    ports: ["7456:7456"]\n    environment:\n      LABSTEAD_LOG: info\n    volumes:\n      - ./data:/data\n      - /var/run/docker.sock:/var/run/docker.sock\n`,
);
inside('compose', '-f', `${folder}/compose.yaml`, 'up', '-d', '--pull', 'always', '--quiet-pull');
try {
  const host = addressOf(engine);
  const owner = new Visitor(`http://${host}:7456`, { host: `${host}:7456` });
  await until('the site', async () => (await owner.fetch('/health')).ok);
  say('the site runs inside Docker');
  const { ticket } = await owner.call('login.claim', { name: 'Alex', timeZone: 'Europe/Amsterdam', language: 'nl' });
  await owner.call('login.password', { ticket, password: PASSWORD });
  await owner
    .call('connections.save', { plugin: 'docker', fields: {} })
    .catch((fault) => say(`connection: ${fault.message}`));
  await until('the site in its own list', async () =>
    ((await owner.call('updates.tracked', {})) as Tracked[]).some(({ id }) => id === 'labstead'),
  );
  await owner.call('updates.check', { id: 'labstead' });
  const read = async () => {
    const stream = await Stream.open(owner, ['waiting']);
    const { set } = (await stream.until(({ topic }) => topic === 'waiting')) as { set: Waiting[] };
    stream.stop();
    return set.find(({ tracked }) => tracked === 'labstead');
  };
  const offer = await until('the update', read);
  say(
    `${offer.target.kind} ${offer.id}: ${offer.installed} to ${offer.available} ${offer.state} "${offer.verdict}" ${offer.checks.map(({ name, value, note }) => `${name}=${value} ${note ?? ''}`).join(', ')}`,
  );
  await owner.call('updates.install', { ids: ['labstead'], when: 'now' });
  const begun = performance.now();
  let away = 0;
  await until(
    'the new version',
    async () => {
      const ok = await owner.fetch('/health', { signal: AbortSignal.timeout(1000) }).then(
        ({ ok }) => ok,
        () => false,
      );
      if (!ok) away ||= performance.now();
      return ok && inside('inspect', '-f', '{{.Config.Image}}', 'labstead').endsWith(':0.1.1');
    },
    90,
  );
  say(
    `0.1.1 answers ${((performance.now() - begun) / 1000).toFixed(1)} s after the click, ${away ? ((performance.now() - away) / 1000).toFixed(1) : 0} s away`,
  );
  const after = await until('the verification', async () => {
    const now = await read();
    return now?.steps.some(({ id, state }) => id === 'verify' && state === 'busy') && now;
  });
  say(`${after.state}: ${after.steps.map(({ name, state }) => `${name} ${state}`).join(', ')}`);
  console.log(docker(['exec', engine, 'grep', 'image:', `${folder}/compose.yaml`]));
} catch (fault) {
  console.log(inside('ps', '-a', '--format', '{{.Names}} {{.Image}} {{.Status}}'));
  console.log(docker(['exec', engine, 'sh', '-c', 'docker logs --tail 40 labstead 2>&1']));
  throw fault;
} finally {
  inside('compose', '-f', `${folder}/compose.yaml`, 'down');
  docker(['exec', engine, 'rm', '-rf', folder]);
}
