import {
  address,
  type Draft,
  definePlugin,
  HostError,
  type LabOf,
  reachOf,
  route,
  secret,
  text,
  tunnel,
} from '@labstead/sdk';

const fields = {
  address: address({ optional: false, label: 'Address of the API', example: 'https://api.pangolin.example.com' }),
  org: text({ optional: false, label: 'Organization ID', example: 'home' }),
  key: secret({ optional: false, label: 'API key' }),
};
type PangolinLab = LabOf<typeof fields, Record<never, never>>;
interface Target {
  ip: string;
  port: number;
  method?: string | null;
  enabled?: boolean;
  healthStatus?: string | null;
  siteOnline?: boolean | null;
}
interface Resource {
  resourceId: number;
  name: string;
  fullDomain: string | null;
  ssl?: boolean;
  sso?: number | boolean | null;
  whitelist?: number | boolean | null;
  passwordId?: number | null;
  pincodeId?: number | null;
  headerAuthId?: number | null;
  proxyPort?: number | null;
  enabled: boolean;
  targets?: Target[];
}
interface Site {
  siteId: number;
  name: string;
  type?: string;
  online?: boolean | null;
  newtVersion?: string | null;
  resourceCount?: number;
  status?: string | null;
}
interface Page<T> {
  data: ({ pagination?: { total?: number } } & Record<string, T[]>) | null;
}

const PAGE = 100;
const MOST_PAGES = 20;
const WRONG = 'There is no integration API of Pangolin at this address';

async function readAll<T>(lab: PangolinLab, name: 'resources' | 'sites'): Promise<T[]> {
  const all: T[] = [];
  for (let page = 1; page <= MOST_PAGES; page++) {
    const { data } = await lab.get<Page<T>>(`/v1/org/${encodeURIComponent(lab.config.org)}/${name}`, {
      query: { pageSize: PAGE, page },
    });
    const list = data?.[name];
    if (!Array.isArray(list)) throw new Error(WRONG);
    all.push(...list);
    if (list.length < PAGE || all.length >= (data?.pagination?.total ?? 0)) break;
  }
  return all;
}

const isSick = ({ healthStatus, siteOnline }: Target) => healthStatus === 'unhealthy' || siteOnline === false;
function stateOf({ enabled, targets = [] }: Resource): Draft<typeof route>['state'] {
  if (!enabled) return 'stopped';
  const open = targets.filter((target) => target.enabled !== false);
  return open.some((target) => !isSick(target)) ? 'running' : 'down';
}
function protectionOf({ sso, whitelist, passwordId, pincodeId, headerAuthId }: Resource) {
  if (sso || whitelist) return 'single' as const;
  return passwordId || pincodeId || headerAuthId ? ('password' as const) : ('none' as const);
}
const targetOf = ({ targets = [] }: Resource) => {
  const first = targets.find(({ enabled }) => enabled !== false) ?? targets[0];
  return first && `${first.method ? `${first.method}://` : ''}${first.ip}:${first.port}`;
};

function routeOf(resource: Resource, place: string): Draft<typeof route> {
  const { resourceId, name, fullDomain, proxyPort, ssl, enabled } = resource;
  const host = fullDomain ?? `${place}:${proxyPort}`;
  const shared = {
    id: String(resourceId),
    host,
    target: targetOf(resource),
    state: stateOf(resource),
    reach: reachOf({ host }),
    cannot: [enabled ? 'turnOn' : 'turnOff'],
  };
  if (!fullDomain) return { ...shared, name };
  return {
    ...shared,
    name: fullDomain,
    link: fullDomain.includes('*') ? undefined : `${ssl ? 'https' : 'http'}://${fullDomain}`,
    encrypted: Boolean(ssl),
    protection: protectionOf(resource),
  };
}

function tunnelsOf(sites: Site[], resources: Resource[]): Draft<typeof tunnel>[] {
  const seen = new Map<number, boolean>();
  for (const { targets = [] } of resources)
    for (const { siteId, siteOnline } of targets as (Target & { siteId: number })[])
      if (typeof siteOnline === 'boolean') seen.set(siteId, siteOnline);
  return sites
    .filter(({ status }) => status !== 'pending')
    .map(({ siteId, name, type, online, newtVersion, resourceCount }) => {
      const isOnline = online ?? seen.get(siteId) ?? (type === 'local' ? true : undefined);
      return {
        id: String(siteId),
        name,
        state: isOnline === undefined ? 'stopped' : isOnline ? 'running' : 'down',
        connections: isOnline ? 1 : 0,
        hosts: resourceCount,
        version: newtVersion ?? undefined,
        problem: isOnline === false ? 'No connection to Pangolin' : undefined,
      };
    });
}

async function collect(lab: PangolinLab) {
  const [resources, sites] = await Promise.all([readAll<Resource>(lab, 'resources'), readAll<Site>(lab, 'sites')]);
  const place = new URL(lab.config.address).hostname;
  return {
    route: resources.filter((one) => one.fullDomain || one.proxyPort).map((one) => routeOf(one, place)),
    tunnel: tunnelsOf(sites, resources),
  };
}

async function mayChange(lab: PangolinLab, resource: Resource | undefined): Promise<boolean> {
  if (!resource) return true;
  const { status } = await lab.fetch(`/v1/resource/${resource.resourceId}`, { method: 'POST', json: {} });
  return status !== 403;
}
async function turn(lab: PangolinLab, { id }: { id: string }, enabled: boolean): Promise<void> {
  await lab.post(`/v1/resource/${encodeURIComponent(id)}`, { enabled });
  lab.refresh('addresses');
}

export default definePlugin({
  id: 'pangolin',
  name: 'Pangolin',
  what: 'Public addresses and the tunnels behind them',
  about: 'Shows which address leads to which app, how it is protected, and if the tunnels to the home are up.',
  group: 'Network',
  popular: 30,
  logo: 'pangolin',
  provides: { route, tunnel },
  rank: { route: 10 },
  finds: {
    images: ['fosrl/pangolin'],
    charts: ['pangolin'],
    port: 3003,
    probe: { path: '/v1/org/home/sites', status: [401], contains: 'API key required' },
  },
  connect: {
    fields,
    headers: { Authorization: 'Bearer {key}' },
    guide: {
      get: 'Create API key',
      steps: [
        'Set *enable_integration_api* to *true* under *flags* in config.yml',
        'Open *API Keys* of the organization and select *Generate API Key*',
        'Allow *List Resources* and *List Sites*, and save the permissions',
        'Allow *Update Resource* too, to turn addresses on and off here',
      ],
      access: 'Only what is allowed for the key',
      docs: 'https://docs.pangolin.net/manage/integration-api',
    },
    test: async (lab) => {
      const [resources] = await Promise.all([readAll<Resource>(lab, 'resources'), readAll<Site>(lab, 'sites')]).catch(
        (error: unknown) => {
          if (!(error instanceof HostError)) throw error;
          if (error.code === 'missing') throw new Error(WRONG);
          if (error.code === 'denied')
            throw new HostError('denied', 'The key needs List Resources and List Sites, in this organization');
          throw error;
        },
      );
      const { length } = resources;
      return {
        name: 'Pangolin',
        about: `${length} ${length === 1 ? 'address' : 'addresses'}`,
        cannot: (await mayChange(lab, resources[0])) ? [] : ['turnOn', 'turnOff'],
      };
    },
  },
  collect: { addresses: { every: '1m', gives: ['route', 'tunnel'], run: collect } },
  actions: {
    turnOn: {
      name: 'Turn on',
      icon: 'power',
      on: 'route',
      permission: 'change',
      what: 'Makes the address work again.',
      busy: 'Turning on…',
      done: 'Turned on',
      run: (lab, { item }) => turn(lab, item, true),
    },
    turnOff: {
      name: 'Turn off',
      icon: 'power',
      on: 'route',
      permission: 'change',
      what: 'The address stops working until it is turned on.',
      confirm: 'Turn off {name}?',
      busy: 'Turning off…',
      done: 'Turned off',
      run: (lab, { item }) => turn(lab, item, false),
    },
  },
});
