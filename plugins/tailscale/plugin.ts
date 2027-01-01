import { definePlugin, device, event, issue, machine, part, route } from '@labstead/sdk';
import type { Any } from '../_arr/api.ts';
import {
  allowRoutes,
  deviceOf,
  hasApproval,
  issuesOf,
  keepKey,
  readDevices,
  readEvents,
  readServices,
  removeDevice,
  setApproved,
  suffixOf,
} from './src/api.ts';
import { devicesOf, readLocal, readPaths, servedBy } from './src/local.ts';

const all = ['block', 'unblock', 'remove', 'extend', 'allowRoutes'];
let approval: boolean | undefined;

const change = async (lab: Any, work: Promise<unknown>) => {
  await work;
  lab.refresh('devices');
};
const hasKey = async (lab: Any) => (await lab.secretSize('key')) > 0;
const count = (list: unknown[]) => `${list.length} ${list.length === 1 ? 'device' : 'devices'}`;

export default definePlugin({
  id: 'tailscale',
  name: 'Tailscale',
  what: 'Devices of the private network',
  about:
    'Shows the devices of a Tailscale network with their state, and what is published with Serve and Funnel. Needs no key when Tailscale runs on a connected machine.',
  group: 'Network',
  popular: 77,
  logo: 'tailscale',
  provides: { device, route, issue, event },
  sees: [machine, part],
  rank: { device: 20 },
  reach: ['api.tailscale.com'],
  finds: { images: ['tailscale/tailscale', 'ghcr.io/tailscale/tailscale'] },
  connect: {
    via: 'none',
    fields: {
      key: {
        type: 'secret',
        label: 'Client secret or token',
        optional: true,
        what: 'Reads the Tailscale account. Without it, Tailscale on a connected machine is read',
      },
      place: {
        type: 'text',
        label: 'Container or machine',
        optional: true,
        what: 'Only without a key. Found automatically when left out',
      },
    },
    guide: {
      get: 'Create client secret',
      steps: [
        'Open *Trust credentials* and select *Credential*, then *OAuth*',
        'Under *Devices*, choose *Read* for *Core* and *Routes*',
        'Choose *Write* instead to approve and remove devices',
        'Select *Generate credential* and copy the client secret',
      ],
      access: 'The chosen parts of the network',
      why: 'A client secret does not expire. An access token ends after 90 days',
      open: { label: 'Open Tailscale', url: 'https://login.tailscale.com/admin/settings/trust-credentials' },
      docs: 'https://tailscale.com/docs/features/oauth-clients',
    },
    test: async (lab) => {
      if (!(await hasKey(lab))) {
        const { status } = await readLocal(lab);
        return {
          name: 'Tailscale',
          version: String(status.Version).split('-')[0],
          about: count(devicesOf({ status, serve: {} })),
          cannot: all,
          same: `local ${status.Self.ID} ${status.MagicDNSSuffix ?? ''}`,
        };
      }
      const devices = await readDevices(lab);
      const suffix = suffixOf(devices);
      return { name: 'Tailscale', about: count(devices), same: suffix ? `account ${suffix}` : undefined };
    },
  },
  collect: {
    devices: {
      every: '30s',
      gives: ['device', 'issue'],
      run: async (lab) => {
        if (!(await hasKey(lab))) return { device: devicesOf(await readLocal(lab)), issue: [] };
        approval ??= await hasApproval(lab);
        const devices = await readDevices(lab);
        return { device: devices.map((row) => deviceOf(row, approval === true)), issue: issuesOf(devices) };
      },
    },
    paths: {
      every: '1m',
      gives: ['device'],
      details: true,
      run: async (lab) => ({ device: (await hasKey(lab)) ? [] : ((await readPaths(lab)) as never) }),
    },
    published: {
      every: '5m',
      gives: ['route'],
      run: async (lab) => {
        if (!(await hasKey(lab))) return { route: servedBy(await readLocal(lab)) };
        return { route: await readServices(lab, suffixOf(await readDevices(lab))) };
      },
    },
    events: {
      every: '10m',
      gives: ['event'],
      run: async (lab) => ({ event: (await hasKey(lab)) ? await readEvents(lab) : [] }),
    },
  },
  actions: {
    block: {
      on: 'device',
      when: { state: ['online', 'offline'] },
      run: (lab, { item }) => change(lab, setApproved(lab, item.id, false)),
    },
    unblock: {
      on: 'device',
      when: { state: ['blocked'] },
      run: (lab, { item }) => change(lab, setApproved(lab, item.id, true)),
    },
    extend: { on: 'device', run: (lab, { item }) => change(lab, keepKey(lab, item.id)) },
    remove: { on: 'device', run: (lab, { item }) => change(lab, removeDevice(lab, item.id)) },
    allowRoutes: {
      name: 'Allow routes',
      icon: 'check',
      on: 'issue',
      permission: 'change',
      what: 'Lets other devices use the networks and the exit node that this device offers.',
      confirm: 'Allow all routes that this device offers?',
      busy: 'Applying…',
      done: 'Allowed',
      run: (lab, { item }) => change(lab, allowRoutes(lab, item.id.replace(/^routes:/, ''))),
    },
  },
});
