import { HostError } from '@labstead/sdk';
import type { Any } from '../_notify/message.ts';
import { type Alert, isFiring, type Open, openOf } from './alerts.ts';

const LONGEST = 365 * 24 * 60 * 60 * 1000;
const COMMENT = 'Muted in Labstead';

interface Silence {
  id: string;
  endsAt: string;
  comment: string;
  createdBy: string;
  status: { state: string };
}
export interface Manager {
  name: string;
  path: string;
  linkOf(alert: Alert): string | undefined;
}
export type OpenIssue = Omit<Open, 'until'> & { mutedUntil?: number };

const silencedBy = ({ status }: Alert) => (typeof status === 'object' ? (status.silencedBy ?? []) : []);
const silencesOf = (lab: Any, { path }: Manager) => lab.get<Silence[]>(`${path}/api/v2/silences`);

async function readAlerts(lab: Any, { name, path }: Manager): Promise<Alert[]> {
  const list = await lab.get<Alert[]>(`${path}/api/v2/alerts`, { query: { inhibited: false } });
  if (!Array.isArray(list)) throw new HostError('answer', `There is no ${name} at this address`);
  return list;
}

export async function openAlerts(lab: Any, manager: Manager): Promise<OpenIssue[]> {
  const now = Date.now();
  const alerts = (await readAlerts(lab, manager)).filter((alert) => isFiring(alert, now));
  const ends = alerts.some((alert) => silencedBy(alert).length > 0)
    ? new Map((await silencesOf(lab, manager)).map(({ id, endsAt }) => [id, Date.parse(endsAt)]))
    : new Map<string, number>();
  return alerts.flatMap((alert) => {
    const open = openOf(alert, now, manager.linkOf(alert));
    if (!open) return [];
    const { until: _, ...rest } = open;
    const until = Math.max(0, ...silencedBy(alert).map((id) => ends.get(id) ?? 0));
    return [{ ...rest, ...(until > now && { mutedUntil: until }) }];
  });
}

async function alertOf(lab: Any, manager: Manager, id: string): Promise<Alert> {
  const alert = (await readAlerts(lab, manager)).find(({ fingerprint }) => fingerprint === id);
  if (!alert) throw new Error('This alert is over');
  return alert;
}

export async function muteAlert(lab: Any, manager: Manager, id: string, time = LONGEST) {
  const { labels = {} } = await alertOf(lab, manager, id);
  const now = Date.now();
  await lab.post(`${manager.path}/api/v2/silences`, {
    matchers: Object.entries(labels).map(([name, value]) => ({ name, value, isRegex: false, isEqual: true })),
    startsAt: new Date(now).toISOString(),
    endsAt: new Date(now + Math.min(time, LONGEST)).toISOString(),
    createdBy: 'Labstead',
    comment: COMMENT,
  });
}

export async function unmuteAlert(lab: Any, manager: Manager, id: string) {
  const by = silencedBy(await alertOf(lab, manager, id));
  const own = (await silencesOf(lab, manager)).filter((one) => by.includes(one.id) && one.comment === COMMENT);
  if (own.length === 0) throw new Error(`This alert is muted by a silence that was made in ${manager.name}`);
  for (const silence of own) await lab.delete(`${manager.path}/api/v2/silence/${encodeURIComponent(silence.id)}`);
}
