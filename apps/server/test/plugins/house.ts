import { createService, type Service } from './service.ts';
import { openSite, removeSite, type Site } from './site.ts';

export const withHouse = (work: (given: { site: Site; service: Service }) => Promise<void>) => async () => {
  const [site, service] = await Promise.all([openSite(), createService()]);
  try {
    await site.call('connections.save', { plugin: 'house', fields: { address: service.address, key: 'right' } });
    await site.until(() => site.connection('house')?.state === 'connected' && site.ids('part').length > 0, 15_000);
    await work({ site, service });
  } finally {
    await site.stop();
    await service.close();
    removeSite(site);
  }
};
