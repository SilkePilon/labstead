import type { Received, Reply } from '@labstead/sdk';
import { type Alert, idOf, isFiring, type Open, openOf } from '../../_alerts/alerts.ts';
import type { Any } from '../../_notify/message.ts';

const KEY = 'open';
const MOST = 500;
const FORGET = 7 * 24 * 60 * 60 * 1000;
type Kept = Record<string, Open & { seen: number }>;

export async function openReceived(lab: Any, now: number): Promise<Open[]> {
  const kept = (await lab.keep.get<Kept>(KEY)) ?? {};
  return Object.values(kept)
    .filter(({ until, seen }) => (until === undefined || until > now) && now - seen < FORGET)
    .map(({ seen: _, ...open }) => open);
}

const read = (text: string): { alerts: Alert[]; expires: boolean } | undefined => {
  try {
    const body = JSON.parse(text) as Alert[] | { alerts?: Alert[] };
    if (Array.isArray(body)) return { alerts: body, expires: true };
    return Array.isArray(body?.alerts) ? { alerts: body.alerts, expires: false } : undefined;
  } catch {
    return undefined;
  }
};

export async function receive(lab: Any, { method, path, text }: Received): Promise<Reply> {
  if (method === 'GET' && /\/api\/v2\/status$/.test(path))
    return { json: { cluster: { status: 'disabled', peers: [] } } };
  if (method !== 'POST' && method !== 'PUT') return { status: 405 };
  const body = read(text);
  if (!body) return { status: 400, text: 'There are no alerts in this request' };
  const now = Date.now();
  const kept: Kept = { ...(await lab.keep.get<Kept>(KEY)) };
  for (const alert of body.alerts) {
    const id = idOf(alert);
    if (!isFiring(alert, now)) {
      delete kept[id];
      continue;
    }
    const open = openOf(alert, now, alert.panelURL ?? alert.dashboardURL ?? alert.generatorURL);
    if (!open) continue;
    const { until, ...rest } = open;
    kept[id] = { ...rest, seen: now, ...(body.expires && until && { until }) };
  }
  const newest = Object.entries(kept)
    .filter(([, { until, seen }]) => (until === undefined || until > now) && now - seen < FORGET)
    .sort(([, a], [, b]) => b.seen - a.seen)
    .slice(0, MOST);
  await lab.keep.set(KEY, Object.fromEntries(newest));
  lab.refresh('alerts');
  return { json: { status: 'success' } };
}
