import { type Draft, definePlugin, HostError, type Lab, vpn } from '@labstead/sdk';

type Any = Lab<any, any, any>;
interface Settings {
  type?: string;
  provider?: { name?: string; server_selection?: { countries?: string[] | null } };
}
interface Seen {
  ip: string;
  at: number;
}

const ID = 'vpn';
const SEEN = 'seen';
const COUNTRIES = 'countries';
const WAIT = 25;
const refused = new Set(['login', 'denied', 'missing', 'input']);

const optional = async <T>(lab: Any, path: string): Promise<T | undefined> => {
  const answer = await lab.get<T | string | null>(`/v1/${path}`).catch((error: unknown) => {
    if (error instanceof HostError && refused.has(error.code)) return undefined;
    throw error;
  });
  return answer && typeof answer === 'object' ? answer : undefined;
};
const readStatus = async (lab: Any) => {
  const answer = await lab.get<{ status?: string } | string | null>('/v1/vpn/status');
  if (!answer || typeof answer !== 'object' || !answer.status) throw new Error('There is no Gluetun at this address');
  return answer.status;
};
const readPlace = (lab: Any) =>
  optional<{ public_ip?: string; country?: string; city?: string; region?: string }>(lab, 'publicip/ip');
const readPort = async (lab: Any) => {
  const found =
    (await optional<{ port?: number; ports?: number[] | null }>(lab, 'portforward')) ??
    (await optional<{ port?: number }>(lab, 'openvpn/portforwarded'));
  return found?.port || (found as { ports?: number[] | null } | undefined)?.ports?.[0] || undefined;
};

const providers: Record<string, string> = {
  airvpn: 'AirVPN',
  cyberghost: 'CyberGhost',
  expressvpn: 'ExpressVPN',
  fastestvpn: 'FastestVPN',
  hidemyass: 'HideMyAss',
  ipvanish: 'IPVanish',
  ivpn: 'IVPN',
  nordvpn: 'NordVPN',
  'private internet access': 'Private Internet Access',
  privatevpn: 'PrivateVPN',
  protonvpn: 'Proton VPN',
  purevpn: 'PureVPN',
  slickvpn: 'SlickVPN',
  torguard: 'TorGuard',
  vpnsecure: 'VPNSecure.me',
  vyprvpn: 'VyprVPN',
};
const cap = (text: string) => text.replace(/(^|[\s-])\p{L}/gu, (letter) => letter.toUpperCase());
const providerOf = (name: string | undefined) => (name ? (providers[name.toLowerCase()] ?? cap(name)) : undefined);

async function countriesOf(lab: Any, settings: Settings | undefined): Promise<string[]> {
  const now = (settings?.provider?.server_selection?.countries ?? []).map(cap);
  const kept = (await lab.keep.get<string[]>(COUNTRIES)) ?? [];
  if (now.length && !now.every((country) => kept.includes(country))) {
    await lab.keep.set(COUNTRIES, now);
    return now;
  }
  return now.length ? kept : [];
}
async function sinceOf(lab: Any, ip: string): Promise<number> {
  const seen = await lab.keep.get<Seen>(SEEN);
  if (seen?.ip === ip) return seen.at;
  const at = Date.now();
  await lab.keep.set(SEEN, { ip, at });
  return at;
}

const stateOf = (status: string, ip: string | undefined, known: boolean): Draft<typeof vpn>['state'] => {
  if (status === 'stopped' || status === 'stopping') return 'stopped';
  if (status === 'crashed') return 'down';
  if (status !== 'running') return 'starting';
  if (ip) return 'running';
  return known ? 'down' : 'starting';
};

async function collect(lab: Any): Promise<Draft<typeof vpn>> {
  const [status, place, port, settings] = await Promise.all([
    readStatus(lab),
    readPlace(lab),
    readPort(lab),
    optional<Settings>(lab, 'vpn/settings'),
  ]);
  const ip = place?.public_ip || undefined;
  const known = (await lab.keep.get<Seen>(SEEN)) !== undefined;
  const state = place ? stateOf(status, ip, known) : stateOf(status, 'hidden', known);
  const countries = await countriesOf(lab, settings);
  return {
    id: ID,
    name: 'Gluetun',
    state,
    since: ip ? await sinceOf(lab, ip) : undefined,
    provider: providerOf(settings?.provider?.name),
    server: place?.city || place?.region || undefined,
    country: place?.country || undefined,
    publicIp: ip,
    port,
    killSwitch: true,
    servers: countries.length > 1 ? countries.map((country) => ({ id: country, name: country, country })) : undefined,
    problem:
      state === 'down' ? (status === 'crashed' ? 'The tunnel crashed' : 'No connection to the server') : undefined,
  };
}

const setStatus = (lab: Any, status: 'running' | 'stopped') => lab.put('/v1/vpn/status', { status });
async function waitFor(lab: Any): Promise<void> {
  lab.step('Waiting for the tunnel');
  for (let second = 0; second < WAIT; second++) {
    const place = await readPlace(lab);
    if (!place) return;
    if (place.public_ip) {
      lab.note(`Connected through ${[place.city, place.country].filter(Boolean).join(', ') || place.public_ip}`);
      return;
    }
    await lab.sleep('1s');
  }
  lab.note('The tunnel is not up yet');
}
async function reconnect(lab: Any): Promise<void> {
  await setStatus(lab, 'stopped');
  await setStatus(lab, 'running');
  await waitFor(lab);
}
async function change(lab: Any, country: string | undefined): Promise<void> {
  const all = (await lab.keep.get<string[]>(COUNTRIES)) ?? [];
  const countries = country ? [country] : all;
  if (countries.length) await lab.put('/v1/vpn/settings', { provider: { server_selection: { countries } } });
  await reconnect(lab);
}

export default definePlugin({
  id: 'gluetun',
  name: 'Gluetun',
  what: 'VPN tunnel, country and forwarded port',
  about: 'Shows the tunnel with its country, public address and forwarded port, and changes the server.',
  group: 'Network',
  popular: 41,
  logo: 'gluetun',
  provides: { vpn },
  finds: {
    images: ['qmcgaw/gluetun', 'ghcr.io/qdm12/gluetun'],
    charts: ['gluetun'],
    port: 8000,
    probe: { path: '/v1/vpn/status', contains: '"status"' },
    unlock: [
      { field: 'key', env: 'HTTP_CONTROL_SERVER_AUTH_DEFAULT_ROLE', pattern: '"apikey"\\s*:\\s*"([^"]+)"' },
      { field: 'key', file: '/gluetun/auth/config.toml', pattern: '^\\s*apikey\\s*=\\s*"([^"]+)"' },
    ],
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8000' },
      key: { type: 'secret', label: 'API key', optional: true },
    },
    headers: { 'X-API-Key': '{key}' },
    guide: {
      get: 'Create API key',
      steps: [
        'Open port 8000 of the container inside the network',
        'Set *HTTP_CONTROL_SERVER_AUTH_DEFAULT_ROLE* with the text below and an own key',
        'Create the container again, then enter the same key here',
      ],
      commands: [{ label: 'Variable', text: '{"auth":"apikey","apikey":"CHANGE-THIS"}' }],
      access: 'State and settings of the tunnel',
      docs: 'https://github.com/qdm12/gluetun-wiki/blob/HEAD/setup/advanced/control-server.md',
    },
    test: async (lab) => {
      const status = await readStatus(lab).catch((error: unknown) => {
        if (error instanceof HostError && (error.code === 'missing' || error.code === 'input'))
          throw new Error('There is no Gluetun here, or its version is older than 3.39');
        throw error;
      });
      const found = await optional<{ version?: string }>(lab, 'version');
      const version = found?.version && found.version !== 'latest' ? found.version.replace(/^v/, '') : undefined;
      return { name: 'Gluetun', version, about: status === 'running' ? undefined : 'The tunnel is stopped' };
    },
  },
  collect: {
    tunnel: { every: '30s', gives: ['vpn'], run: async (lab) => ({ vpn: await collect(lab) }) },
  },
  actions: {
    change: {
      on: 'vpn',
      timeout: '2m',
      run: async (lab, { input }) => {
        await change(lab, input.server);
        lab.refresh();
      },
    },
    start: {
      on: 'vpn',
      when: { state: ['stopped', 'down'] },
      run: async (lab) => {
        await setStatus(lab, 'running');
        await waitFor(lab);
        lab.refresh();
      },
    },
    stop: {
      on: 'vpn',
      when: { state: ['running', 'starting', 'down'] },
      run: async (lab) => {
        await setStatus(lab, 'stopped');
        lab.refresh();
      },
    },
    restart: {
      on: 'vpn',
      timeout: '2m',
      run: async (lab) => {
        await reconnect(lab);
        lab.refresh();
      },
    },
  },
});
