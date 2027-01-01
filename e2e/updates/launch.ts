import { join, resolve } from 'node:path';
import { readConfig } from '../../apps/server/src/config.ts';
import { modules, parts } from '../../apps/server/src/parts.ts';
import { createPlugins } from '../../apps/server/src/plugins/index.ts';
import { start } from '../../apps/server/src/start.ts';
import { createUpdates } from '../../apps/server/src/updates/index.ts';
import { buildAll } from '../../packages/kit/src/build/all.ts';

const open = new Set((process.env.UPDATES_HOSTS ?? '').split(',').filter(Boolean));
const guarded: typeof fetch = (input, init) => {
  const { host } = new URL(input instanceof Request ? input.url : String(input));
  return open.has(host)
    ? fetch(input, init)
    : Promise.resolve(new Response('{"errors":[{"code":"DENIED"}]}', { status: host.includes('docker') ? 403 : 404 }));
};
const others = modules.filter((make) => !String(make).includes('createUpdates'));
if (others.length !== modules.length - 1) throw new Error('The updates part was not found in the list of parts');

const config = readConfig(process.env);
const shelf = join(config.data, 'shelf');
const built = await buildAll(resolve(import.meta.dirname, '../../plugins'), shelf, {
  from: 'labstead',
  only: process.env.UPDATES_PLUGINS!.split(','),
});
for (const { error } of built) if (error) throw error;
const own = process.env.UPDATES_REGISTRY;
const running = await start(
  config,
  { ...parts, plugins: (core) => createPlugins(core, { folder: shelf, live: false }) },
  [
    ...others,
    (core) =>
      createUpdates(core, {
        fetch: guarded,
        every: 1000,
        lookEvery: 1000,
        verifyFor: Number(process.env.UPDATES_VERIFY ?? 12_000),
        pace: (host) => (host === own ? { every: 20, burst: 100, daily: 1e6 } : { every: 1000, burst: 5, daily: 200 }),
      }),
  ],
);
process.once('SIGTERM', () => void running.stop().then(() => process.exit(0)));
