import { type Draft, HostError, type Item, type update } from '@labstead/sdk';
import type { Row } from '../../_arr/api.ts';
import { pageAt } from '../../_arr/api.ts';
import { bytesOf, read, readIfAllowed, type SenseLab } from './api.ts';
import { forgetIdentity } from './system.ts';

type Update = Draft<typeof update>;
const DAY = 86_400_000;
const release = (version: unknown) => String(version ?? '').replace(/_\d+$/, '');

export function updatesOf(status: Row, link: string): Update[] {
  if (status.status !== 'update' && status.status !== 'upgrade') return [];
  const isMajor = status.status === 'upgrade';
  const installed = String(status.product?.product_version ?? '');
  const packages = (Object.values(status.all_packages ?? {}) as Row[]).filter(
    ({ reason, old, new: next }) => reason !== 'obsolete' && old !== next,
  );
  const own = packages.find(({ name }) => /^opnsense(-business|-devel)?$/.test(name));
  const available = String((isMajor ? status.upgrade_major_version : own?.new) ?? '');
  const isRelease = Boolean(available) && release(available) !== release(installed);
  const needsReboot = String(isMajor ? status.upgrade_needs_reboot : status.needs_reboot) === '1';
  return [
    {
      id: isMajor ? 'upgrade' : 'update',
      name: 'OPNsense',
      state: 'ready',
      type: isMajor || isRelease ? 'appliance' : 'packages',
      installed,
      available: available || installed,
      size: isMajor ? 'major' : isRelease ? 'minor' : 'packages',
      machines: ['firewall'],
      needs: needsReboot ? ['reboot', 'outage'] : [],
      download: bytesOf(status.download_size),
      packages: isMajor
        ? undefined
        : packages.map(({ name, old, new: next }) => ({
            name: String(name),
            installed: /^\d/.test(String(old)) ? String(old) : undefined,
            available: String(next),
          })),
      undo: false,
      link,
    },
  ];
}

export async function collectUpdates(lab: SenseLab): Promise<{ update: Update[] }> {
  let status = await readIfAllowed(lab, 'core/firmware/status');
  if (!status) return { update: [] };
  const checked = Date.parse(String(status.last_check ?? ''));
  const before = (await lab.keep.get<number>('checked')) ?? 0;
  if (!(checked > Date.now() - DAY) && before < Date.now() - DAY) {
    await lab.keep.set('checked', Date.now());
    status = await lab.post<Row>('/api/core/firmware/status', {}, { timeout: '110s' });
  }
  return { update: updatesOf(status, pageAt(lab, '/ui/core/firmware#updates')) };
}

const TRIES = 360;
async function waitForReturn(lab: SenseLab): Promise<void> {
  lab.step('Rebooting…');
  let wasAway = false;
  for (let tries = 0; tries < TRIES; tries++) {
    const isHere = await read(lab, 'core/firmware/running').then(
      () => true,
      () => false,
    );
    if (isHere && wasAway) return;
    wasAway ||= !isHere;
    await lab.sleep('5s');
  }
  throw new HostError('timeout', 'The firewall did not come back');
}

export async function install(lab: SenseLab, item: Item): Promise<void> {
  lab.step('Installing…');
  const how = item.id === 'upgrade' ? 'upgrade' : 'update';
  const { status } = await lab.post<Row>(`/api/core/firmware/${how}`, {});
  if (status !== 'ok') throw new Error('OPNsense did not start the update');
  let shown = 0;
  for (let tries = 0; tries < TRIES; tries++) {
    const now = await read(lab, 'core/firmware/upgradestatus').catch(() => undefined);
    const lines = String(now?.log ?? '').split('\n');
    const fresh = lines.slice(shown, now?.status === 'running' ? -1 : undefined).filter((line) => line.trim());
    if (fresh.length) lab.print(fresh.join('\n'));
    shown = Math.max(shown, lines.length - 1);
    if (now?.status === 'done') break;
    if (now?.status === 'reboot') {
      await waitForReturn(lab);
      break;
    }
    await lab.sleep('5s');
  }
  await lab.keep.delete('checked');
  forgetIdentity();
  lab.refresh();
}
