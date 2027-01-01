import { address, count, HostError, HttpError, type LabOf, secret, text } from '@labstead/sdk';

export const fields = {
  address: address({ optional: false, label: 'Address', example: 'https://192.0.2.1' }),
  key: secret({ optional: true, label: 'API key', what: 'Only consoles and servers with UniFi OS have keys' }),
  user: text({ optional: true, label: 'User name', what: 'A local account, for UniFi Network without UniFi OS' }),
  password: secret({ optional: true, label: 'Password' }),
  site: text({ optional: true, label: 'Site', example: 'Default', what: 'The default one when left out' }),
};
export const settings = {
  days: count({
    default: 7,
    min: 0,
    max: 365,
    label: 'Days to show offline devices',
    what: 'Blocked devices are always shown',
  }),
};
export type UnifiLab = LabOf<typeof fields, typeof settings>;
export type Row = Record<string, any>;
interface Site {
  name: string;
  desc?: string;
  role?: string;
}

const CONSOLE = '/proxy/network';
const reasons: Record<string, string> = {
  'api.err.NoPermission': 'This account may only look',
  'api.err.InvalidTargetPort': 'This port does not give power',
  'api.err.UnknownStation': 'This device is not connected',
  'api.err.UnknownDevice': 'UniFi no longer knows this device',
  'api.err.DeviceNotConnected': 'This device is not connected',
  'api.err.SpeedTestNotSupported': 'This gateway cannot test its speed',
};
const reasonOf = (error: unknown) => {
  if (!(error instanceof HttpError)) return undefined;
  return /"(api\.err\.\w+)"/.exec(error.text)?.[1];
};

const usesKey = (lab: UnifiLab) => !lab.config.user;
let hasConsole: boolean | undefined;
async function baseOf(lab: UnifiLab): Promise<string> {
  if (usesKey(lab)) return CONSOLE;
  if (hasConsole === undefined) {
    const page = await lab.fetch('/', { redirect: 'manual' });
    hasConsole = page.status === 200 && !/<base\s+href=["']\/manage\//i.test(await page.text());
  }
  return hasConsole ? CONSOLE : '';
}

export async function openSession(lab: UnifiLab): Promise<{ headers: Record<string, string>; ttl?: string }> {
  if (usesKey(lab)) return { headers: {} };
  const path = (await baseOf(lab)) ? '/api/auth/login' : '/api/login';
  const answer = await lab.fetch(path, {
    method: 'POST',
    json: { username: lab.config.user, password: lab.secret('password') },
  });
  if (answer.status === 429) throw new HostError('limit', 'UniFi allows no more logins for a few minutes');
  if (answer.status === 499)
    throw new HostError('login', 'This account has two-factor login. Use a local account without it');
  if ([400, 401, 403].includes(answer.status)) throw new HostError('login');
  if (!answer.ok) throw new HostError('service', `UniFi answers ${answer.status} to the login`);
  const token = answer.headers['x-csrf-token'];
  return { headers: token ? { 'X-CSRF-Token': token } : {}, ttl: '1h' };
}

async function ask(lab: UnifiLab, path: string, body?: Row): Promise<Row[]> {
  const place = `${await baseOf(lab)}/api/${path}`;
  const answer = await (body ? lab.post<Row>(place, body) : lab.get<Row>(place)).catch((error: unknown) => {
    const reason = reasonOf(error);
    if (reason === 'api.err.NoPermission') throw new HostError('denied', reasons[reason]);
    throw reason && reasons[reason] ? new Error(reasons[reason]) : error;
  });
  if (!Array.isArray(answer?.data)) throw new Error('There is no UniFi Network at this address');
  return answer.data;
}

let chosen: Site | undefined;
export async function siteOf(lab: UnifiLab): Promise<Site> {
  if (chosen) return chosen;
  const sites = (await ask(lab, 'self/sites')) as Site[];
  const wanted = lab.config.site?.trim().toLowerCase();
  const found = wanted
    ? sites.find(({ name, desc }) => [name, desc].some((text) => text?.toLowerCase() === wanted))
    : (sites.find(({ name }) => name === 'default') ?? sites[0]);
  if (!found) throw new Error(wanted ? `There is no site called ${lab.config.site}` : 'This account sees no site');
  return (chosen = found);
}
export async function read(lab: UnifiLab, path: string): Promise<Row[]> {
  return ask(lab, `s/${encodeURIComponent((await siteOf(lab)).name)}/${path}`);
}
export async function command(lab: UnifiLab, manager: string, body: Row): Promise<void> {
  await ask(lab, `s/${encodeURIComponent((await siteOf(lab)).name)}/cmd/${manager}`, body);
}

const OFFICIAL = `${CONSOLE}/integration/v1`;
const PAGE = 200;
async function findOfficial(lab: UnifiLab, path: string, isWanted: (row: Row) => boolean): Promise<Row | undefined> {
  for (let offset = 0; ; offset += PAGE) {
    const { data, totalCount } = await lab.get<{ data: Row[]; totalCount: number }>(`${OFFICIAL}${path}`, {
      query: { offset, limit: PAGE },
    });
    const found = data.find(isWanted);
    if (found || offset + PAGE >= totalCount) return found;
  }
}
export async function officialAction(lab: UnifiLab, mac: string, action: string, port?: number): Promise<boolean> {
  if (!usesKey(lab)) return false;
  const { name } = await siteOf(lab);
  const site = await findOfficial(lab, '/sites', ({ internalReference }) => internalReference === name);
  const device =
    site && (await findOfficial(lab, `/sites/${site.id}/devices`, (row) => row.macAddress?.toLowerCase() === mac));
  if (!device) return false;
  const place = port === undefined ? '' : `/interfaces/ports/${port}`;
  await lab.post(`${OFFICIAL}/sites/${site.id}/devices/${device.id}${place}/actions`, { action });
  return true;
}

export async function test(lab: UnifiLab) {
  const { role } = await siteOf(lab);
  const [system] = await read(lab, 'stat/sysinfo');
  return {
    name: 'UniFi Network',
    version: system?.version as string | undefined,
    same: system?.anonymous_controller_id as string | undefined,
    cannot: role === 'admin' ? [] : ['reboot', 'cyclePort', 'block', 'unblock', 'reconnect', 'test', 'updates'],
  };
}
