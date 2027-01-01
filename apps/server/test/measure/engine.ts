import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { BlockList } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBuilder } from '@labstead/kit/build';
import { createItems } from '../../src/items/index.ts';
import { createPlugins } from '../../src/plugins/index.ts';
import { createTasks } from '../../src/tasks/index.ts';
import { fakeCore } from '../fake-core.ts';
import { createService } from '../plugins/service.ts';

const MB = 2 ** 20;
const CONNECTIONS = Number(process.argv[2] ?? 30);
const SECONDS = Number(process.argv[3] ?? 20);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const rss = () => Number(/VmRSS:\s+(\d+)/.exec(readFileSync('/proc/self/status', 'utf8'))![1]) / 1024;

const data = mkdtempSync(join(tmpdir(), 'labstead-measure-'));
const shelf = join(data, 'built');
const built = join(data, 'built.json');
const here = import.meta.dirname;
if (process.env.BUILT === undefined) {
  const { spawnSync } = await import('node:child_process');
  const source = join(data, 'house');
  await cp(join(here, '../plugins/shelf/house'), source, { recursive: true });
  const padding = Array.from(
    { length: 900 },
    (_, index) => `export const row${index} = { id: ${index}, text: 'line ${index} of a table' };`,
  );
  await writeFile(join(source, 'table.ts'), padding.join('\n'));
  const text = await readFile(join(source, 'plugin.ts'), 'utf8');
  await writeFile(
    join(source, 'plugin.ts'),
    `import * as table from './table.ts';\nexport const rows = table;\n${text}`.replace(
      "about: 'Talks",
      "about: `${Object.keys(table).length}` + 'Talks",
    ),
  );
  const builder = createBuilder();
  const { files: _files, ...bundle } = await builder.build(source);
  await builder.close();
  await writeFile(built, JSON.stringify(bundle));
  const child = spawnSync(
    process.execPath,
    [...process.execArgv, '--expose-gc', import.meta.filename, `${CONNECTIONS}`, `${SECONDS}`],
    {
      env: { ...process.env, BUILT: built },
      stdio: 'inherit',
    },
  );
  rmSync(data, { recursive: true, force: true });
  process.exit(child.status ?? 1);
}

const bundle = JSON.parse(readFileSync(process.env.BUILT, 'utf8'));
await mkdir(shelf, { recursive: true });
for (const id of Array.from({ length: CONNECTIONS }, (_, index) => `house-${index}`))
  await writeFile(
    join(shelf, `${id}.json`),
    JSON.stringify({
      ...bundle,
      hash: id,
      code: `${bundle.code}\n//${id}`,
      manifest: { ...bundle.manifest, id },
      plugin: { ...bundle.plugin, id },
    }),
  );
const service = await createService();
service.house.key = null;
service.house.hosts = Array.from({ length: 2 }, (_, index) => ({
  id: `h${index}`,
  name: `host-${index}`,
  state: 'online',
  type: 'physical',
  cpu: 10,
  memoryUsed: 1e9,
  memorySize: 8e9,
}));
service.house.apps = Array.from({ length: 10 }, (_, index) => ({
  id: `app-${index}`,
  name: `App ${index}`,
  state: 'running',
  cpu: 0.1,
  memory: 1e8 + index,
  machines: [`h${index % 2}`],
}));
service.house.parts = Array.from({ length: 20 }, (_, index) => ({
  id: `part-${index}`,
  name: `part-${index}`,
  type: 'container',
  state: 'running',
  app: `app-${index % 10}`,
  machine: `h${index % 2}`,
}));

const core = fakeCore(join(data, 'site.db'));
Object.assign(core, {
  config: { data, url: null, demo: false, offline: false, proxies: new BlockList() },
  audit: { add() {}, read: () => [] },
});
const viewers = Number(process.env.VIEWERS ?? 1);
Object.assign(core.live, { page() {}, put() {}, size: () => viewers });
globalThis.gc?.();
const atStart = rss();
core.items = createItems(core);
const plugins = createPlugins(core, { folder: shelf, live: false });
core.plugins = plugins;
core.tasks = createTasks(core);
await plugins.module.start?.(core);
globalThis.gc?.();
const idle = rss();
const began = performance.now();
for (let index = 0; index < CONNECTIONS; index++)
  await plugins.connect({ plugin: `house-${index}`, fields: { address: service.address, key: 'right' }, from: 'user' });
while (
  !plugins.connections().every(({ state }) => state === 'connected') ||
  core.items.all('part').length < CONNECTIONS * 20
)
  await wait(20);
const connected = performance.now() - began;
globalThis.gc?.();
const use = async (seconds: number) => {
  const from = service.asked.length;
  const before = process.cpuUsage();
  await wait(seconds * 1000);
  const { user, system } = process.cpuUsage(before);
  return { percent: +((user + system) / 10_000 / seconds).toFixed(2), requests: service.asked.length - from };
};
const watched = await use(SECONDS);
const memory = rss();
const usage = process.memoryUsage();
console.log({
  connections: CONNECTIONS,
  items: core.items.kinds().reduce((sum, { id }) => sum + core.items.all(id).length, 0),
  connectMs: Math.round(connected),
  rssMb: {
    atStart: Math.round(atStart),
    engineIdle: Math.round(idle),
    connected: Math.round(memory),
    ours: Math.round(memory - atStart),
  },
  heapMb: Math.round(usage.heapUsed / MB),
  externalMb: Math.round((usage.external + usage.arrayBuffers) / MB),
  heapTotalMb: Math.round(usage.heapTotal / MB),
  boxesMb: +(plugins.states().reduce((sum, state) => sum + state.memory, 0) / MB).toFixed(1),
  cpu: watched,
});
await plugins.module.stop?.(core);
await service.close();
rmSync(data, { recursive: true, force: true });
process.exit(0);
