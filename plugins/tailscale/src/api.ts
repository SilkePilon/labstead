import { type Draft, type device, type event, HostError, type issue, type route } from '@labstead/sdk';
import type { Any, Row } from '../../_arr/api.ts';
import { deviceType, filled, futureOf, momentOf, splitRoutes, systemName, waitingRoutes } from '../../_mesh/device.ts';

const API = 'https://api.tailscale.com/api/v2';
const ADMIN = 'https://login.tailscale.com/admin';
const EARLY = 5 * 60_000;
const DAY = 86_400_000;
const MOST_SERVICES = 20;

type Login = { header: string; until: number };
let login: Login | undefined;
async function openLogin(lab: Any): Promise<Login> {
  if (login && login.until > Date.now()) return login;
  const form = { client_id: 'labstead', client_secret: lab.secret('key'), grant_type: 'client_credentials' };
  const answer = await lab.fetch(`${API}/oauth/token`, { method: 'POST', form });
  if (answer.ok) {
    const { access_token: token, expires_in: seconds = 3600 } = await answer.json<Row>();
    login = { header: `Bearer ${token}`, until: Date.now() + Number(seconds) * 1000 - EARLY };
  } else if (answer.status >= 500 || answer.status === 429) {
    throw new HostError(answer.status === 429 ? 'limit' : 'service');
  } else login = { header: `Bearer ${lab.secret('key')}`, until: Number.POSITIVE_INFINITY };
  return login;
}
const send = async (lab: Any, method: string, path: string, options: Row = {}): Promise<Row> => {
  const { header } = await openLogin(lab);
  const all = { ...options, headers: { Authorization: header } };
  const run = () =>
    method === 'GET' ? lab.get<Row>(`${API}${path}`, all) : lab.post<Row>(`${API}${path}`, options.json, all);
  return (method === 'DELETE' ? lab.delete<Row>(`${API}${path}`, all) : run()).catch((error: unknown) => {
    if (error instanceof HostError && error.code === 'login') login = undefined;
    throw error;
  });
};
const unlessDenied = async <T>(work: Promise<T>, other: T): Promise<T> =>
  work.catch((error: unknown) => {
    if (error instanceof HostError && (error.code === 'denied' || error.code === 'missing')) return other;
    throw error;
  });

export async function readDevices(lab: Any): Promise<Row[]> {
  const { devices } = await send(lab, 'GET', '/tailnet/-/devices', { query: { fields: 'all' } });
  return devices ?? [];
}
export const suffixOf = (devices: Row[]) => {
  const own = devices.find(({ isExternal, name }) => !isExternal && String(name).includes('.'));
  return own && String(own.name).slice(String(own.name).indexOf('.') + 1);
};
const nameOf = ({ name, hostname, nodeId }: Row) => String(name || hostname || nodeId).split('.')[0]!;
const pageOf = ({ addresses }: Row) =>
  addresses?.[0] ? `${ADMIN}/machines/${encodeURIComponent(addresses[0])}` : undefined;

export const hasApproval = (lab: Any): Promise<boolean> =>
  unlessDenied(
    send(lab, 'GET', '/tailnet/-/settings').then(({ devicesApprovalOn }) => devicesApprovalOn === true),
    false,
  );

export function deviceOf(row: Row, approval: boolean): Draft<typeof device> {
  const name = nameOf(row);
  const expires = row.keyExpiryDisabled ? undefined : futureOf(momentOf(row.expires));
  const tags = (row.tags ?? []) as string[];
  const online = row.connectedToControl === true;
  const system = [systemName(row.distro?.name ? cap(row.distro.name) : row.os), row.distro?.version];
  return {
    id: String(row.nodeId),
    name,
    link: pageOf(row),
    state: row.authorized === false ? 'blocked' : online ? 'online' : 'offline',
    type: deviceType(name, row.os),
    network: 'private',
    owner: tags.length ? undefined : row.user || undefined,
    os: system.filter(Boolean).join(' ') || undefined,
    version: row.clientVersion ? String(row.clientVersion).replace(/^v/, '').split('-')[0] : undefined,
    lastSeenAt: online ? Date.now() : momentOf(row.lastSeen),
    addedAt: momentOf(row.created),
    expiresAt: expires,
    ...splitRoutes(row.enabledRoutes),
    tags: filled(tags.map((tag) => tag.replace(/^tag:/, ''))),
    hostnames: [...new Set([String(row.hostname || name), String(row.name || name)])],
    ips: filled(row.addresses as string[]),
    cannot: row.isExternal
      ? ['block', 'unblock', 'extend', 'remove']
      : [...(expires ? [] : ['extend']), ...(approval ? [] : ['block'])],
  };
}
const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export const issuesOf = (devices: Row[]): Draft<typeof issue>[] =>
  devices.flatMap((row) => {
    if (row.isExternal) return [];
    const own = { id: String(row.nodeId), name: nameOf(row), link: pageOf(row) };
    return waitingRoutes(own, row.advertisedRoutes, row.enabledRoutes);
  });

export async function readServices(lab: Any, suffix: string | undefined): Promise<Draft<typeof route>[]> {
  const found = await unlessDenied(send(lab, 'GET', '/tailnet/-/services'), {} as Row);
  const services = ((found.vipServices ?? found.services ?? []) as Row[]).slice(0, MOST_SERVICES);
  return Promise.all(
    services.map(async (one) => {
      const path = `/tailnet/-/services/${encodeURIComponent(one.name)}/devices`;
      const answer = await unlessDenied(send(lab, 'GET', path), {} as Row);
      const hosts = (answer.hosts ?? answer.devices ?? []) as Row[];
      const plain = String(one.name).replace(/^svc:/, '');
      const ports = ((one.ports ?? []) as string[]).map((port) => port.replace(/^tcp:/, ''));
      const host = suffix ? `${plain}.${suffix}` : plain;
      const web = ports.includes('443') ? `https://${host}` : ports.includes('80') ? `http://${host}` : undefined;
      return {
        id: String(one.id ?? one.name),
        name: one.displayName || plain,
        host,
        link: web,
        state: hosts.some(({ approvalLevel }) => String(approvalLevel).startsWith('approved')) ? 'running' : 'down',
        reach: 'private',
        encrypted: true,
      } satisfies Draft<typeof route>;
    }),
  );
}

const done: Record<string, string> = { CREATE: 'added', DELETE: 'removed', APPROVE: 'approved', EXPIRED: 'signed out' };
export async function readEvents(lab: Any): Promise<Draft<typeof event>[]> {
  const now = Date.now();
  const query = { start: new Date(now - DAY).toISOString(), end: new Date(now).toISOString() };
  const { logs } = await unlessDenied(send(lab, 'GET', '/tailnet/-/logging/configuration', { query }), {
    logs: [],
  } as Row);
  return ((logs ?? []) as Row[]).flatMap((entry) => {
    const { target = {}, action, eventTime, eventGroupID: group, error } = entry;
    const word = target.type === 'NODE' && !target.property && !error ? done[action] : undefined;
    const at = momentOf(eventTime);
    if (!word || !at) return [];
    return [
      {
        id: `${group}:${target.id}`,
        name: `${String(target.name).split('.')[0]} was ${word}`,
        at,
        type: 'other' as const,
      },
    ];
  });
}

const at = (id: string, path = '') => `/device/${encodeURIComponent(id)}${path}`;
export const setApproved = (lab: Any, id: string, authorized: boolean) =>
  send(lab, 'POST', at(id, '/authorized'), { json: { authorized } });
export const keepKey = (lab: Any, id: string) =>
  send(lab, 'POST', at(id, '/key'), { json: { keyExpiryDisabled: true } });
export const removeDevice = (lab: Any, id: string) => send(lab, 'DELETE', at(id));
export async function allowRoutes(lab: Any, id: string) {
  const { advertisedRoutes = [], enabledRoutes = [] } = await send(lab, 'GET', at(id, '/routes'));
  const routes = [...new Set([...(enabledRoutes ?? []), ...(advertisedRoutes ?? [])])];
  await send(lab, 'POST', at(id, '/routes'), { json: { routes } });
}
