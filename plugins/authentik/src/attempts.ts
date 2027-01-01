import type { Any, Row } from '../../_media/api.ts';
import { type Attempt, countAttempts, pastTotals } from '../../_signin/tally.ts';
import { api, countOf } from './api.ts';

const PAGE = 100;
const MOST_PAGES = 10;
const BUCKET = 6 * 3_600_000;
const PAST_DAYS = 60;
const actions = { signIns: 'login', failures: 'login_failed' } as const;

interface Event extends Row {
  pk: string;
  action: string;
  created: string;
  client_ip: string | null;
  user?: { username?: string };
  context?: { username?: string; authorized_application?: { name?: string } };
}

const attemptOf = ({ pk, action, created, client_ip, user, context }: Event): Attempt => {
  const ok = action === actions.signIns;
  const named = ok ? user?.username : (context?.username ?? user?.username);
  return { id: pk, at: Date.parse(created), ok, user: named || undefined, address: client_ip ?? undefined };
};

async function readAttempts(lab: Any, since: number | undefined): Promise<Attempt[]> {
  const all: Attempt[] = [];
  for (let page = 1; page > 0 && page <= (since === undefined ? 1 : MOST_PAGES); ) {
    const answer = await lab.get(api('events/events/'), {
      query: { actions: Object.values(actions), ordering: '-created', page, page_size: PAGE },
    });
    const found = (answer.results as Event[]).map(attemptOf);
    all.push(...found);
    if (since !== undefined && found.some(({ at }) => at < since)) break;
    page = answer.pagination.next;
  }
  return all;
}

export const readTotals = (lab: Any) =>
  countAttempts(
    lab,
    (since) => readAttempts(lab, since),
    async () => {
      const [signIns, failures] = await Promise.all(
        Object.values(actions).map((action) => countOf(lab, 'events/events/', { actions: action })),
      );
      return { signIns: signIns!, failures: failures! };
    },
  );

export async function readPast(lab: Any, field: string): Promise<[number, number][]> {
  const action = actions[field as keyof typeof actions];
  if (!action) return [];
  const rows = await lab.get<{ time: string; count: number }[]>(api('events/events/volume/'), {
    query: { actions: action, history_days: PAST_DAYS },
  });
  return pastTotals(
    lab,
    field,
    rows.map(({ time, count }) => [Date.parse(time), count]),
    BUCKET,
  );
}
