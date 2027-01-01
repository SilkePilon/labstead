import type { Draft, issue, update } from '@labstead/sdk';
import { type Any, HOUR, many, pageAt, type Row } from '../_media/api.ts';

export interface Status {
  installed?: boolean;
  maintenance?: boolean;
  needsDbUpgrade?: boolean;
  versionstring?: string;
  productname?: string;
}
interface Check {
  name: string;
  severity: 'success' | 'info' | 'warning' | 'error';
}

const GB = 1e9;
const CRON = /\\CronInfo$/;
const SINCE = 'since';
const NAMED = 4;

export const readStatus = async (lab: Any): Promise<Status> => {
  const status = await lab.get<Status | string>('/status.php');
  if (!status || typeof status !== 'object' || status.installed === undefined)
    throw new Error('There is no Nextcloud at this address');
  return status;
};

export const readInfo = async (lab: Any, withApps = false): Promise<Row> => {
  const { ocs } = await lab.get<{ ocs: { data: Row } }>('/ocs/v2.php/apps/serverinfo/api/v1/info', {
    query: { format: 'json', skipApps: !withApps, skipUpdate: true },
    timeout: '20s',
  });
  return ocs.data;
};

export async function collectCounts(lab: Any) {
  const { nextcloud, activeUsers } = await readInfo(lab);
  const { storage, system } = nextcloud;
  const link = pageAt(lab, '/settings/admin/serverinfo');
  const free = Number(system.freespace);
  return [
    { id: 'active', name: 'Active today', value: activeUsers.last24hours, unit: 'users', order: 1, link },
    { id: 'files', name: 'Files', value: storage.num_files, unit: 'files', order: 2, link },
    ...(free > 0 ? [{ id: 'free', name: 'Free space', value: Math.round(free / GB), unit: 'GB', order: 3, link }] : []),
    { id: 'users', name: 'Users', value: storage.num_users, unit: 'users', order: 4, link },
  ];
}

export async function collectAppUpdates(lab: Any): Promise<Draft<typeof update>[]> {
  const { system } = (await readInfo(lab, true)).nextcloud;
  const waiting = Object.entries((system.apps?.app_updates ?? {}) as Record<string, string>);
  if (!waiting.length) return [];
  return [
    {
      id: 'apps',
      name: 'Nextcloud apps',
      logo: 'nextcloud',
      state: 'scheduled',
      type: 'packages',
      size: 'packages',
      installed: String(system.version),
      available: many(waiting.length, 'app'),
      source: 'Nextcloud app store',
      checkedAt: Date.now(),
      packages: waiting.map(([name, available]) => ({ name, available })),
      link: pageAt(lab, '/settings/apps/updates'),
    },
  ];
}

let checks: { at: number; found: [string, Check][] } | undefined;
async function readChecks(lab: Any) {
  if (checks && Date.now() - checks.at < HOUR) return checks.found;
  const groups = await lab.get<Record<string, Record<string, Check>>>('/settings/ajax/checksetup', { timeout: '30s' });
  const found = Object.values(groups)
    .flatMap((group) => Object.entries(group))
    .filter(([, { severity }]) => severity === 'warning' || severity === 'error');
  checks = { at: Date.now(), found };
  return found;
}

export async function collectIssues(lab: Any): Promise<Draft<typeof issue>[]> {
  const { maintenance, needsDbUpgrade } = await readStatus(lab);
  const open: Omit<Draft<typeof issue>, 'since'>[] = [];
  if (maintenance)
    open.push({
      id: 'maintenance',
      name: 'Nextcloud is in maintenance mode',
      level: 'look',
      why: 'Nobody can sign in',
      link: pageAt(lab, '/'),
    });
  if (needsDbUpgrade)
    open.push({
      id: 'upgrade',
      name: 'Nextcloud has to finish an update',
      level: 'bad',
      why: 'The database is still of the old version',
      link: pageAt(lab, '/'),
    });
  if (lab.config.user && !maintenance && !needsDbUpgrade) {
    const found = await readChecks(lab);
    const isLate = found.some(([id]) => CRON.test(id));
    const others = found.filter(([id]) => !CRON.test(id)).map(([, { name }]) => name);
    if (isLate)
      open.push({
        id: 'background',
        name: 'Background jobs of Nextcloud do not run',
        level: 'look',
        why: 'The last run is more than an hour ago',
        link: pageAt(lab, '/settings/admin'),
      });
    if (others.length)
      open.push({
        id: 'setup',
        name: `Nextcloud has ${many(others.length, 'warning')}`,
        level: 'look',
        why: others.slice(0, NAMED).join(', ') + (others.length > NAMED ? `, ${others.length - NAMED} more` : ''),
        link: pageAt(lab, '/settings/admin/overview'),
      });
  }
  const before = (await lab.keep.get<Record<string, number>>(SINCE)) ?? {};
  const since = Object.fromEntries(open.map(({ id }) => [id, before[id] ?? Date.now()]));
  if (Object.keys(since).join() !== Object.keys(before).join()) await lab.keep.set(SINCE, since);
  return open.map((one) => ({ ...one, since: since[one.id]! }));
}
