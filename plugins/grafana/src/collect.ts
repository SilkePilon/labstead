import { type check, type Draft, HttpError, type stat } from '@labstead/sdk';
import { type Any, pageAt } from '../../_media/api.ts';
import type { dashboard } from './dashboard.ts';

interface Source {
  uid: string;
  name: string;
  type: string;
}
interface Found {
  uid: string;
  title: string;
  url: string;
  tags?: string[];
  isStarred?: boolean;
  folderTitle?: string;
}
type Check = Draft<typeof check>;

const MOST_SOURCES = 40;
const AT_ONCE = 4;
const PAGE = 5000;
const MOST_DASHBOARDS = 500;
const LONGEST = 160;
const unreachable = /(connection refused|unreachable|no such host|no route to host|timeout|deadline exceeded)/i;

export function reasonOf(message: string | undefined): string {
  const text = message?.replace(/\s+/g, ' ').trim();
  if (!text) return 'Grafana reports an error';
  return unreachable.test(text) ? 'Grafana cannot reach it' : text.slice(0, LONGEST);
}

async function healthOf(lab: Any, { uid }: Source): Promise<Pick<Check, 'state' | 'up' | 'problem'> | undefined> {
  try {
    await lab.get(`/api/datasources/uid/${encodeURIComponent(uid)}/health`, { timeout: '15s' });
    return { state: 'running', up: 100 };
  } catch (error) {
    if (!(error instanceof HttpError) || error.status !== 400) return undefined;
    let answer: { status?: string; message?: string };
    try {
      answer = JSON.parse(error.text) as typeof answer;
    } catch {
      return undefined;
    }
    return answer.status === 'ERROR' ? { state: 'down', up: 0, problem: reasonOf(answer.message) } : undefined;
  }
}

export async function collectSources(lab: Any): Promise<{ check: Check[]; stat: Draft<typeof stat>[] }> {
  const sources = (await lab.get<Source[]>('/api/datasources')).slice(0, MOST_SOURCES);
  const checks: Check[] = [];
  for (let start = 0; start < sources.length; start += AT_ONCE) {
    const group = sources.slice(start, start + AT_ONCE);
    const healths = await Promise.all(group.map((source) => healthOf(lab, source)));
    for (const [index, { uid, name }] of group.entries()) {
      const health = healths[index];
      if (!health) continue;
      checks.push({
        id: uid,
        name: `${name} in Grafana`,
        type: 'other',
        app: 'grafana',
        link: pageAt(lab, `/connections/datasources/edit/${encodeURIComponent(uid)}`),
        checkedAt: Date.now(),
        ...health,
      });
    }
  }
  const failing = checks.filter(({ state }) => state === 'down').length;
  const link = pageAt(lab, '/connections/datasources');
  return {
    check: checks,
    stat: [
      { id: 'sources', name: 'Data sources', value: sources.length, unit: 'sources', order: 2, app: 'grafana', link },
      { id: 'failing', name: 'Failing data sources', value: failing, unit: 'sources', order: 3, app: 'grafana', link },
    ],
  };
}

export async function collectDashboards(
  lab: Any,
): Promise<{ dashboard: Draft<typeof dashboard>[]; stat: Draft<typeof stat> }> {
  const found = await lab.get<Found[]>('/api/search', { query: { type: 'dash-db', limit: PAGE } });
  const shown = found
    .toSorted((a, b) => Number(b.isStarred ?? false) - Number(a.isStarred ?? false))
    .slice(0, MOST_DASHBOARDS);
  return {
    dashboard: shown.map(({ uid, title, tags, isStarred = false, folderTitle }) => ({
      id: uid,
      name: title,
      app: 'grafana',
      link: pageAt(lab, `/d/${encodeURIComponent(uid)}`),
      starred: isStarred,
      folder: folderTitle || undefined,
      tags: tags?.length ? tags : undefined,
      cannot: [isStarred ? 'star' : 'unstar'],
    })),
    stat: {
      id: 'dashboards',
      name: 'Dashboards',
      value: found.length,
      unit: 'dashboards',
      order: 1,
      app: 'grafana',
      link: pageAt(lab, '/dashboards'),
    },
  };
}
