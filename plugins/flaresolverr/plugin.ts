import { app, type Draft, definePlugin, HostError, type Lab } from '@labstead/sdk';

interface Status {
  msg?: string;
  version?: string;
}

const gone = new Set(['refused', 'connect', 'timeout', 'service', 'answer']);

async function readState(lab: Lab): Promise<Draft<typeof app>> {
  const address = new URL(lab.config.address!);
  const port = address.port || (address.protocol === 'https:' ? '443' : '80');
  const base = {
    id: 'flaresolverr',
    name: 'FlareSolverr',
    link: address.href,
    addresses: [`${address.hostname}:${port}`],
    category: 'Media',
  };
  try {
    const { msg = '', version } = (await lab.get<Status | null>('/')) ?? {};
    const ready = /ready/i.test(msg);
    return { ...base, state: ready ? 'running' : 'down', version, problem: ready ? undefined : msg || 'No answer' };
  } catch (error) {
    if (error instanceof HostError && gone.has(error.code)) return { ...base, state: 'down', problem: error.message };
    throw error;
  }
}

export default definePlugin({
  id: 'flaresolverr',
  name: 'FlareSolverr',
  what: 'State of the helper for indexers',
  about: 'Shows if FlareSolverr answers. Indexers that need it fail without it.',
  group: 'Media',
  popular: 64,
  logo: 'flaresolverr',
  provides: { app },
  finds: {
    images: ['ghcr.io/flaresolverr/flaresolverr', 'flaresolverr/flaresolverr'],
    charts: ['flaresolverr'],
    port: 8191,
    probe: { path: '/', contains: 'FlareSolverr is ready' },
  },
  connect: {
    fields: { address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8191' } },
    test: async (lab) => {
      const { msg, version } = (await lab.get<Status | null>('/')) ?? {};
      if (!msg?.startsWith('FlareSolverr')) throw new Error('There is no FlareSolverr at this address');
      return { name: 'FlareSolverr', version };
    },
  },
  collect: { state: { every: '1m', gives: ['app'], run: async (lab) => ({ app: await readState(lab) }) } },
});
