import { adblock, definePlugin, device, HostError, issue, update } from '@labstead/sdk';
import { type Any, pageAt, type Row } from '../_arr/api.ts';
import { readDomain } from '../_dns/domain.ts';
import { topClients, topDomains, whyBlocked } from '../_dns/questions.ts';
import { pastOf, rising } from '../_dns/rising.ts';
import { type Api, SIZE } from './src/api.ts';
import { v5 } from './src/v5.ts';
import { openSession, v6 } from './src/v6.ts';

let found: Api | undefined;
async function apiOf(lab: Any): Promise<Api> {
  if (found) return found;
  const login = await lab.fetch('/api/info/login', { ok: [404] });
  if (login.ok && typeof (await login.json<Row>().catch(() => undefined))?.dns === 'boolean') return (found = v6);
  const { version } = await lab
    .get<Row>('/admin/api.php', { query: { version: '' }, ok: [404] })
    .catch(() => ({}) as Row);
  if (version) return (found = v5);
  throw new Error('There is no Pi-hole at this address. Leave out /admin at the end');
}

const setRule = async (lab: Any, side: 'allow' | 'deny', input: unknown) => {
  const { domain, below } = readDomain(input);
  await (await apiOf(lab)).rule(lab, side, domain, below);
};

export default definePlugin({
  id: 'pihole',
  name: 'Pi-hole',
  what: 'Ad blocking and DNS queries',
  about: 'Shows how many DNS queries are blocked and for which devices, pauses blocking and allows single domains.',
  group: 'Network',
  popular: 78,
  logo: 'pi-hole',
  provides: { adblock, device, issue, update },
  finds: {
    images: ['pihole/pihole', 'ghcr.io/pi-hole/pihole'],
    charts: ['pihole'],
    port: 80,
    ports: [80, 8080],
    names: ['pi.hole'],
    probe: { path: '/api/info/login', contains: '"https_port"' },
    unlock: [
      { field: 'password', env: 'FTLCONF_webserver_api_password' },
      { field: 'password', file: '/etc/pihole/setupVars.conf', pattern: '^WEBPASSWORD=(\\w+)$' },
    ],
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10' },
      password: {
        type: 'secret',
        label: 'App password',
        optional: true,
        what: 'The API token with version 5. Empty when Pi-hole has no password',
      },
    },
    guide: {
      get: 'Create app password',
      steps: [
        'Open *Settings*, then *Web interface / API*, and turn on *Expert*',
        'Select *Configure app password*',
        'Copy the password, then select *Enable new app password*',
      ],
      access: 'Everything except settings',
      why: 'Pi-hole has no key that can only read',
      wide: true,
      open: { label: 'Open settings', path: '/admin/settings/api' },
      docs: 'https://docs.pi-hole.net/api/auth/',
    },
    session: openSession,
    test: async (lab) => {
      const api = await apiOf(lab);
      const version = await api.version(lab);
      return { name: 'Pi-hole', version, cannot: api.cannot };
    },
  },
  collect: {
    status: {
      every: '30s',
      gives: ['adblock'],
      run: async (lab) => {
        const api = await apiOf(lab);
        const [status, buckets] = await Promise.all([api.status(lab), api.buckets(lab)]);
        return {
          adblock: {
            id: 'pihole',
            name: lab.connection.name,
            logo: 'pi-hole',
            link: pageAt(lab, '/admin/'),
            ...status,
            ...(await rising(lab, buckets)),
          },
        };
      },
    },
    devices: {
      every: '2m',
      gives: ['device'],
      run: async (lab) => ({ device: await (await apiOf(lab)).devices(lab) }),
    },
    problems: {
      every: '15m',
      gives: ['issue'],
      run: async (lab) => ({ issue: await (await apiOf(lab)).issues(lab) }),
    },
    updates: {
      every: '6h',
      gives: ['update'],
      run: async (lab) => {
        if ((await apiOf(lab)) !== v6) return { update: [] };
        const { version } = await lab.get<Row>('/api/info/version');
        const installed = version?.core?.local?.version;
        const available = version?.core?.remote?.version;
        const inContainer = Boolean(version?.docker?.local);
        if (inContainer || !installed || !available || installed === available) return { update: [] };
        return {
          update: {
            id: 'pihole',
            name: 'Pi-hole',
            state: 'scheduled',
            type: 'appliance',
            installed: String(installed).replace(/^v/, ''),
            available: String(available).replace(/^v/, ''),
            notesLink: `https://github.com/pi-hole/pi-hole/releases/tag/${available}`,
            cannot: ['updates'],
          },
        };
      },
    },
  },
  actions: {
    pause: {
      on: 'adblock',
      run: async (lab, { input }) => {
        await (await apiOf(lab)).block(lab, false, input.time);
        lab.refresh('status');
      },
    },
    resume: {
      on: 'adblock',
      run: async (lab) => {
        await (await apiOf(lab)).block(lab, true);
        lab.refresh('status');
      },
    },
    refresh: {
      on: 'adblock',
      timeout: '15m',
      run: async (lab) => {
        lab.step('Downloading block lists…');
        const answer = await lab.fetch('/api/action/gravity', { method: 'POST' });
        if (answer.status === 409) throw new Error('The block lists are being updated already');
        if (!answer.ok) throw new HostError(answer.status === 403 ? 'denied' : 'service');
        let count: string | undefined;
        for await (const line of answer.lines()) count = /Number of gravity domains: (\d+)/.exec(line)?.[1] ?? count;
        if (!count) throw new Error('Pi-hole did not finish the block lists');
        lab.refresh('status');
      },
    },
    allowDomain: { on: 'adblock', run: (lab, { input }) => setRule(lab, 'allow', input.domain) },
    blockDomain: { on: 'adblock', run: (lab, { input }) => setRule(lab, 'deny', input.domain) },
    resolve: {
      on: 'issue',
      run: async (lab, { item }) => {
        await lab.delete(`/api/info/messages/${encodeURIComponent(item.id)}`);
        lab.refresh('problems');
      },
    },
  },
  questions: {
    domains: topDomains(async (lab) => (await apiOf(lab)).domains(lab)),
    clients: topClients(async (lab) => (await apiOf(lab)).clients(lab)),
    why: whyBlocked(async (lab, domain) => (await apiOf(lab)).why(lab, domain)),
  },
  history: {
    on: ['adblock'],
    read: async (lab, { field, from }) => pastOf(await (await apiOf(lab)).buckets(lab, from), field, SIZE),
  },
});
