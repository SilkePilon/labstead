import { definePlugin, HostError, machine, part, route, signIn } from '@labstead/sdk';
import { type Any, pageAt } from '../_media/api.ts';
import { METRICS, readInside } from './src/inside.ts';
import { countsOf } from './src/metrics.ts';
import { readRules } from './src/rules.ts';

const id = 'authelia';
const PORTAL = 'data-duoselfenrollment';
const WRONG = 'There is no Authelia at this address';
const gone = new Set(['refused', 'connect', 'timeout', 'service', 'answer', 'name', 'missing']);

async function readOutside(lab: Any): Promise<string | undefined> {
  const { hostname } = new URL(pageAt(lab, '/'));
  const name = hostname.includes(':') ? `[${hostname}]` : hostname;
  return lab.get<string>(`http://${name}:${METRICS}/metrics`, { timeout: '5s' }).catch((error: unknown) => {
    if (error instanceof HostError && gone.has(error.code)) return undefined;
    throw error;
  });
}

export default definePlugin({
  id,
  name: 'Authelia',
  what: 'Sign-ins, failures and protected addresses',
  about:
    'Shows how many people sign in, how many attempts fail, and which addresses need a password or two-step login.',
  group: 'Security',
  logo: id,
  popular: 38,
  provides: { signIn, route },
  sees: [part, machine],
  reach: [`{address}:${METRICS}`],
  finds: {
    images: ['ghcr.io/authelia/authelia', 'authelia/authelia'],
    charts: ['authelia'],
    port: 9091,
    probe: { path: '/', contains: PORTAL },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:9091' },
      place: { type: 'text', label: 'Container', optional: true, what: 'Found automatically when left out' },
    },
    guide: {
      get: 'About sign-ins',
      steps: [
        'For sign-ins, set *telemetry.metrics.enabled* to *true* in the configuration',
        'Restart Authelia',
        'For protected addresses, connect the Docker host or cluster that runs it',
      ],
      access: 'Read only',
      docs: 'https://www.authelia.com/configuration/telemetry/metrics/',
    },
    test: async (lab) => {
      const page = await lab.get<string>('/');
      if (!String(page).includes(PORTAL)) throw new Error(WRONG);
      return { version: (await readInside(lab))?.version };
    },
  },
  collect: {
    status: {
      every: '1m',
      gives: ['signIn'],
      run: async (lab) => {
        const { status } = await lab.get<{ status: string }>('/api/health');
        const metrics = (await readOutside(lab)) ?? (await readInside(lab))?.metrics ?? '';
        const base = { id, name: lab.connection.name, logo: id, link: pageAt(lab, '/') };
        return { signIn: { ...base, state: status === 'OK' ? 'running' : 'degraded', ...countsOf(metrics) } };
      },
    },
    rules: {
      every: '30m',
      gives: ['signIn', 'route'],
      details: true,
      run: async (lab) => {
        const inside = await readInside(lab);
        const rules = await readRules(lab, inside?.rules ?? '');
        const apps = [...rules.values()].filter((protection) => protection !== 'none').length;
        return {
          signIn: { id, version: inside?.version, apps: inside?.rules.trim() ? apps : undefined } as never,
          route: [...rules].map(([host, protection]) => ({ id: host, host, protection })) as never,
        };
      },
    },
  },
});
