import type { Any } from '../../_media/api.ts';
import { HOUR } from '../../_media/api.ts';
import { type Attempt, countAttempts, pastTotals } from '../../_signin/tally.ts';
import { admin, readAll } from './api.ts';

const MOST_PAGES = 10;
const types = { signIns: 'LOGIN', failures: 'LOGIN_ERROR' } as const;

interface Event {
  id?: string;
  time: number;
  type: string;
  userId?: string;
  clientId?: string;
  ipAddress?: string;
  details?: { username?: string };
}

export const isSaving = async (lab: Any) => {
  const { eventsEnabled } = await lab.get<{ eventsEnabled: boolean }>(admin(lab, '/events/config'));
  return eventsEnabled;
};

const attemptOf = ({ id, time, type, userId, clientId, ipAddress, details }: Event): Attempt => ({
  id: id ?? `${time} ${userId} ${clientId}`,
  at: time,
  ok: type === types.signIns,
  user: details?.username,
  address: ipAddress,
  app: clientId,
});

const readEvents = (lab: Any, type: string[], since?: number) =>
  readAll<Event>(lab, '/events', { type, ...(since ? { dateFrom: since } : {}) }, MOST_PAGES);

export const readTotals = (lab: Any) =>
  countAttempts(
    lab,
    async (since) => (await readEvents(lab, Object.values(types), since)).map(attemptOf),
    (found) => ({
      signIns: found.filter(({ ok }) => ok).length,
      failures: found.filter(({ ok }) => !ok).length,
    }),
  );

export async function readPast(lab: Any, field: string): Promise<[number, number][]> {
  const type = types[field as keyof typeof types];
  if (!type) return [];
  const hours = new Map<number, number>();
  for (const { time } of await readEvents(lab, [type])) {
    const start = Math.floor(time / HOUR) * HOUR;
    hours.set(start, (hours.get(start) ?? 0) + 1);
  }
  return pastTotals(lab, field, [...hours], HOUR);
}
