import { definePlugin, guard, HostError, HttpError, machine, part, threat } from '@labstead/sdk';
import { readActive } from './src/api.ts';
import { countAttacks, readPast } from './src/attacks.ts';
import { block, unblock } from './src/block.ts';
import { problemOf, readInside } from './src/inside.ts';
import { threatsOf } from './src/threats.ts';

const id = 'crowdsec';
const USER = 'labstead';
const AGENT = `${USER}/1.0`;
const makeKey = `key=$(head -c 32 /dev/urandom | sha256sum | cut -c1-48) && cscli machines add ${USER} --password "$key" --force -f /dev/null >/dev/null 2>&1 && echo "key: $key"`;

export default definePlugin({
  id,
  name: 'CrowdSec',
  what: 'Blocked addresses and attacks',
  about: 'Shows which addresses are blocked, where they are from and why, and if the blocks are applied.',
  group: 'Security',
  logo: id,
  popular: 34,
  provides: { guard, threat },
  sees: [part, machine],
  finds: {
    images: ['crowdsecurity/crowdsec', 'ghcr.io/crowdsecurity/crowdsec'],
    charts: ['crowdsec'],
    port: 8080,
    probe: { path: '/v1/decisions', status: [403], contains: 'access forbidden' },
    unlock: [
      {
        field: 'password',
        run: makeKey,
        makes: `Creates the machine ${USER} in CrowdSec, which can read alerts and change blocks`,
        pattern: '^key: (\\S+)$',
      },
    ],
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8080' },
      user: { type: 'text', label: 'Machine name', default: USER },
      password: { type: 'secret', label: 'Password' },
      place: { type: 'text', label: 'Container', optional: true, what: 'Found automatically when left out' },
    },
    headers: { 'User-Agent': AGENT },
    session: async (lab) => {
      const body = { machine_id: lab.config.user, password: lab.secret('password'), scenarios: [] };
      const headers = { 'User-Agent': AGENT };
      const login = lab.post<{ token: string }>('/v1/watchers/login', body, { headers });
      const { token } = await login.catch((error: unknown) => {
        if (error instanceof HttpError && (error.status === 401 || error.status === 403))
          throw new HostError('login', 'The machine name or password is wrong');
        throw error;
      });
      return { headers: { Authorization: `Bearer ${token}` }, ttl: '50m' };
    },
    guide: {
      get: 'Create password',
      steps: [
        'Run the command below next to CrowdSec',
        'Copy the text after *password*',
        'Outside a container, let *listen_uri* in the configuration use the network',
      ],
      commands: [
        {
          label: 'Create machine',
          text: `docker exec crowdsec cscli machines add ${USER} --auto --force -f -`,
        },
      ],
      access: 'Alerts and blocks',
      wide: true,
      why: 'A key for a bouncer can only read, but it does not see alerts, countries or reasons',
      docs: 'https://docs.crowdsec.net/docs/local_api/authentication/',
    },
    test: async (lab) => {
      await lab.get('/v1/alerts', { query: { limit: 1, include_capi: false } });
      return { version: (await readInside(lab))?.version };
    },
  },
  collect: {
    threats: {
      every: '1m',
      gives: ['guard', 'threat'],
      run: async (lab) => {
        const threats = threatsOf(await readActive(lab));
        const alerts = await countAttacks(lab);
        const base = { id, name: lab.connection.name, logo: id };
        return { guard: { ...base, state: 'running', blocked: threats.length, alerts }, threat: threats };
      },
    },
    parts: {
      every: '5m',
      gives: ['guard'],
      details: true,
      run: async (lab) => {
        const inside = await readInside(lab);
        if (!inside) return;
        const problem = problemOf(inside.parts);
        return { guard: { id, ...inside, problem, ...(problem ? { state: 'degraded' } : {}) } as never };
      },
    },
  },
  history: { on: ['guard'], read: async (lab, { field }) => (field === 'alerts' ? readPast(lab) : []) },
  actions: {
    block: { on: 'guard', run: (lab, { input }) => block(lab, input) },
    unblock: { on: 'threat', run: (lab, { item }) => unblock(lab, item.id) },
  },
});
