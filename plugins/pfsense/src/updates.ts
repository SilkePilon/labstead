import type { Draft, update } from '@labstead/sdk';
import { pageAt } from '../../_arr/api.ts';
import { rowsOf, type SenseLab } from './api.ts';

export async function collectUpdates(lab: SenseLab): Promise<{ update: Draft<typeof update>[] }> {
  const packages = (await rowsOf(lab, 'system/packages')).filter(({ update_available: isOld }) => isOld);
  return {
    update: packages.map((one) => ({
      id: `package/${one.name}`,
      name: one.shortname || one.name,
      state: 'scheduled',
      type: 'packages',
      installed: one.installed_version,
      available: one.latest_version,
      machines: ['firewall'],
      link: pageAt(lab, '/pkg_mgr_installed.php'),
      cannot: ['updates'],
    })),
  };
}
