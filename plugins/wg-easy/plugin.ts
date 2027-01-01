import { type Draft, definePlugin, device, HostError, HttpError } from '@labstead/sdk';
import { type Any, pageAt, type Row } from '../_arr/api.ts';
import { deviceType, filled, futureOf, momentOf } from '../_mesh/device.ts';
import { isAlive, ratesOf } from '../_mesh/traffic.ts';

interface Api {
  clients: string;
  options: (lab: Any) => { headers: Record<string, string> };
}
const originOf = (lab: Any) => new URL(pageAt(lab, '/')).origin;
const current: Api = { clients: '/api/client', options: (lab) => ({ headers: { Origin: originOf(lab) } }) };
const old: Api = {
  clients: '/api/wireguard/client',
  options: (lab) => ({ headers: { Authorization: lab.secret('password') } }),
};

let found: Api | undefined;
async function apiOf(lab: Any): Promise<Api> {
  if (found) return found;
  const answer = await lab.fetch('/api/session', { headers: { Authorization: 'none' } });
  const session = await answer.json<Row>().catch(() => undefined);
  if (answer.ok && typeof session?.requiresPassword === 'boolean') return (found = old);
  if (answer.status === 401 && session?.statusCode === 401) return (found = current);
  throw new Error('There is no wg-easy at this address');
}

async function clientsOf(lab: Any): Promise<Row[]> {
  const api = await apiOf(lab);
  const clients = await lab.get<Row[]>(api.clients, api.options(lab));
  if (!Array.isArray(clients)) throw new Error('wg-easy gives no list of clients');
  return clients;
}

async function versionOf(lab: Any): Promise<string | undefined> {
  const isOld = (await apiOf(lab)) === old;
  const answer = await lab.fetch(isOld ? '/api/release' : '/api/information');
  if (!answer.ok) return isOld ? '14' : undefined;
  const text = await answer.text();
  return isOld ? text.replace(/"/g, '').trim() : /"currentRelease":"v?([^"]+)"/.exec(text)?.[1];
}

function deviceOf(client: Row): Draft<typeof device> {
  const id = String(client.id);
  const name = String(client.name);
  const handshake = momentOf(client.latestHandshakeAt);
  const expires = futureOf(momentOf(client.expiresAt));
  const isUp = isAlive(handshake);
  return {
    id,
    name,
    state: !client.enabled ? 'blocked' : isUp ? 'online' : 'offline',
    type: deviceType(name),
    network: 'private',
    connection: isUp ? 'direct' : undefined,
    ...ratesOf(id, Number(client.transferRx ?? 0), Number(client.transferTx ?? 0)),
    lastSeenAt: handshake,
    addedAt: momentOf(client.createdAt),
    expiresAt: expires,
    routes: filled(client.serverAllowedIps as string[] | undefined),
    hostnames: [name],
    ips: filled([client.ipv4Address ?? client.address, client.ipv6Address].filter(Boolean) as string[]),
    cannot: expires ? [] : ['extend'],
  };
}

async function change(lab: Any, method: 'POST' | 'DELETE', path: string) {
  const api = await apiOf(lab);
  const place = `${api.clients}/${path}`;
  await (method === 'DELETE' ? lab.delete(place, api.options(lab)) : lab.post(place, undefined, api.options(lab)));
  lab.refresh('devices');
}

export default definePlugin({
  id: 'wg-easy',
  name: 'wg-easy',
  what: 'Devices of the private network',
  about: 'Shows the clients of a WireGuard server with wg-easy, their last connection and traffic, and blocks them.',
  group: 'Network',
  popular: 62,
  logo: 'wireguard',
  provides: { device },
  finds: {
    images: ['ghcr.io/wg-easy/wg-easy', 'weejewel/wg-easy'],
    charts: ['wg-easy'],
    port: 51_821,
    probe: { path: '/', contains: '<title>WireGuard</title>' },
    unlock: [
      { field: 'user', env: 'INIT_USERNAME' },
      { field: 'password', env: 'INIT_PASSWORD' },
      { field: 'password', env: 'PASSWORD' },
    ],
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:51821' },
      user: {
        type: 'text',
        label: 'User name',
        optional: true,
        what: 'Left out with version 14, which only has a password',
      },
      password: { type: 'secret', label: 'Password' },
    },
    basic: { user: '{user}', password: '{password}' },
    guide: {
      get: 'About the password',
      steps: [
        'Use the name and password of the wg-easy login page',
        'The account may not have two-factor login, its API refuses that',
      ],
      access: 'Everything the account may do',
      why: 'There are no keys, only accounts',
      wide: true,
      docs: 'https://wg-easy.github.io/wg-easy/latest/advanced/api/',
    },
    test: async (lab) => {
      const isOld = (await apiOf(lab)) === old;
      const clients = await clientsOf(lab).catch((error: unknown) => {
        throw isOld && error instanceof HttpError && error.status === 500 ? new HostError('login') : error;
      });
      return {
        name: 'wg-easy',
        version: await versionOf(lab),
        about: `${clients.length} ${clients.length === 1 ? 'device' : 'devices'}`,
        cannot: isOld ? ['extend'] : [],
      };
    },
  },
  collect: {
    devices: { every: '30s', run: async (lab) => ({ device: (await clientsOf(lab)).map(deviceOf) }) },
  },
  actions: {
    block: {
      on: 'device',
      when: { state: ['online', 'offline'] },
      run: (lab, { item }) => change(lab, 'POST', `${encodeURIComponent(item.id)}/disable`),
    },
    unblock: {
      on: 'device',
      when: { state: ['blocked'] },
      run: (lab, { item }) => change(lab, 'POST', `${encodeURIComponent(item.id)}/enable`),
    },
    remove: { on: 'device', run: (lab, { item }) => change(lab, 'DELETE', encodeURIComponent(item.id)) },
    extend: {
      on: 'device',
      name: 'Remove end date',
      confirm: 'Let {name} connect without an end date?',
      done: 'Removed',
      run: async (lab, { item }) => {
        const path = `/api/client/${encodeURIComponent(item.id)}`;
        const client = await lab.get<Row>(path);
        await lab.post(path, { ...client, expiresAt: null }, current.options(lab));
        lab.refresh('devices');
      },
    },
  },
});
