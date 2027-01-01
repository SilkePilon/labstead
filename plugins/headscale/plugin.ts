import { type Draft, definePlugin, device, HostError, issue } from '@labstead/sdk';
import type { Any, Row } from '../_arr/api.ts';
import { deviceType, filled, futureOf, momentOf, splitRoutes, waitingRoutes } from '../_mesh/device.ts';

const API = '/api/v1';
const KEEPS_KEYS = [0, 29];

const versionOf = async (lab: Any): Promise<string | undefined> => {
  const answer = await lab.get<Row>('/version').catch((error: unknown) => {
    if (error instanceof HostError && error.code === 'missing') return undefined;
    throw error;
  });
  return answer?.version ? String(answer.version).replace(/^v/, '') : undefined;
};
const isNewEnough = (version: string | undefined) => {
  const [major = 0, minor = 0] = (version ?? '').split('.').map(Number);
  return major > KEEPS_KEYS[0]! || (major === KEEPS_KEYS[0] && minor >= KEEPS_KEYS[1]!);
};

async function nodesOf(lab: Any): Promise<Row[]> {
  const answer = await lab.get<Row>(`${API}/node`);
  if (!Array.isArray(answer?.nodes)) throw new Error('There is no Headscale at this address');
  return answer.nodes;
}
const nameOf = ({ givenName, name, id }: Row) => String(givenName || name || id);

function deviceOf(node: Row): Draft<typeof device> {
  const name = nameOf(node);
  const expires = momentOf(node.expiry);
  const isExpired = expires !== undefined && expires <= Date.now();
  const tags = (node.tags ?? node.forcedTags ?? []) as string[];
  return {
    id: String(node.id),
    name,
    state: isExpired ? 'blocked' : node.online ? 'online' : 'offline',
    type: deviceType(name),
    network: 'private',
    owner: tags.length ? undefined : node.user?.displayName || node.user?.name || undefined,
    lastSeenAt: node.online ? Date.now() : momentOf(node.lastSeen),
    addedAt: momentOf(node.createdAt),
    expiresAt: futureOf(expires),
    ...splitRoutes(node.approvedRoutes),
    tags: filled(tags.map((tag) => tag.replace(/^tag:/, ''))),
    hostnames: [...new Set([name, String(node.name || name)])],
    ips: filled(node.ipAddresses as string[]),
    cannot: futureOf(expires) ? [] : ['extend'],
  };
}

const change = async (lab: Any, run: () => Promise<unknown>) => {
  await run();
  lab.refresh('devices');
};
const at = (id: string, path = '') => `${API}/node/${encodeURIComponent(id)}${path}`;
const keepKey = (lab: Any, id: string) =>
  change(lab, async () => {
    if (!isNewEnough(await versionOf(lab))) throw new Error('This needs Headscale 0.29 or newer');
    await lab.post(at(id, '/expire'), undefined, { query: { disableExpiry: true } });
  });

export default definePlugin({
  id: 'headscale',
  name: 'Headscale',
  what: 'Devices of the private network',
  about:
    'Shows the devices of a private network that Headscale runs, blocks and removes them, and allows their routes.',
  group: 'Network',
  popular: 43,
  logo: 'headscale',
  provides: { device, issue },
  rank: { device: 20 },
  finds: {
    images: ['headscale/headscale', 'ghcr.io/juanfont/headscale'],
    charts: ['headscale'],
    port: 8080,
    probe: { path: '/key?v=130', contains: '"publicKey"' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'https://headscale.example.com' },
      key: { type: 'secret', label: 'API key' },
    },
    headers: { Authorization: 'Bearer {key}' },
    guide: {
      get: 'Create API key',
      steps: ['Run the command below on the server', 'Copy the key. It is only shown once'],
      commands: [
        { label: 'In a container', text: 'docker exec headscale headscale apikeys create --expiration 365d' },
        { label: 'Without a container', text: 'headscale apikeys create --expiration 365d' },
      ],
      access: 'Everything in Headscale',
      why: 'Headscale has no keys with fewer rights. This one ends after a year',
      wide: true,
      docs: 'https://headscale.net/stable/ref/api/',
    },
    test: async (lab) => {
      const [version, nodes] = await Promise.all([versionOf(lab), nodesOf(lab)]);
      return {
        name: 'Headscale',
        version,
        about: `${nodes.length} ${nodes.length === 1 ? 'device' : 'devices'}`,
        cannot: isNewEnough(version) ? [] : ['extend', 'unblock'],
      };
    },
  },
  collect: {
    devices: {
      every: '30s',
      gives: ['device', 'issue'],
      run: async (lab) => {
        const nodes = await nodesOf(lab);
        return {
          device: nodes.map(deviceOf),
          issue: nodes.flatMap((node) =>
            waitingRoutes({ id: String(node.id), name: nameOf(node) }, node.availableRoutes, node.approvedRoutes),
          ),
        };
      },
    },
  },
  actions: {
    block: {
      on: 'device',
      when: { state: ['online', 'offline'] },
      confirm: 'Sign {name} out of the private network?',
      run: (lab, { item }) => change(lab, () => lab.post(at(item.id, '/expire'))),
    },
    unblock: { on: 'device', when: { state: ['blocked'] }, run: (lab, { item }) => keepKey(lab, item.id) },
    extend: { on: 'device', run: (lab, { item }) => keepKey(lab, item.id) },
    remove: { on: 'device', run: (lab, { item }) => change(lab, () => lab.delete(at(item.id))) },
    allowRoutes: {
      name: 'Allow routes',
      icon: 'check',
      on: 'issue',
      permission: 'change',
      what: 'Lets other devices use the networks and the exit node that this device offers.',
      confirm: 'Allow all routes that this device offers?',
      busy: 'Applying…',
      done: 'Allowed',
      run: async (lab, { item }) => {
        const id = item.id.replace(/^routes:/, '');
        const node = (await nodesOf(lab)).find((one) => String(one.id) === id);
        if (!node) throw new Error('This device is gone');
        const routes = [...new Set([...(node.approvedRoutes ?? []), ...(node.availableRoutes ?? [])])];
        await change(lab, () => lab.post(at(id, '/approve_routes'), { routes }));
      },
    },
  },
});
