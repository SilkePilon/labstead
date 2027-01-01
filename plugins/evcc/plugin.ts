import { definePlugin, powerMeter, stat } from '@labstead/sdk';
import { chargePoint } from './src/kind.ts';
import { readSite, setMode, siteItems } from './src/site.ts';

const pageOf = (address: string) => {
  const place = address.trim().replace(/\/+$/, '');
  return `${/^https?:\/\//i.test(place) ? '' : 'http://'}${place}/`;
};

export default definePlugin({
  id: 'evcc',
  name: 'evcc',
  what: 'Car charging, solar power and battery',
  about: 'Shows charging points with the car at them, solar power and the home battery, and sets how fast cars charge.',
  group: 'Home',
  popular: 42,
  logo: 'evcc',
  provides: { chargePoint, powerMeter, stat },
  finds: { images: ['evcc/evcc'], charts: ['evcc'], port: 7070, probe: { path: '/', contains: '<title>evcc</title>' } },
  connect: {
    fields: { address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:7070' } },
    test: async (lab) => {
      const { version, title } = await readSite(lab);
      if (!version) throw new Error('There is no evcc at this address');
      return { name: title || 'evcc', version };
    },
  },
  collect: {
    site: { every: '15s', run: async (lab) => siteItems(await readSite(lab), pageOf(lab.config.address)) },
  },
  actions: {
    setMode: { on: 'chargePoint', run: (lab, { item, input }) => setMode(lab, item.id, input.mode) },
  },
  widgets: [
    {
      id: 'charging',
      what: 'Cars at the charging points with their battery',
      title: 'Car charging',
      reads: 'chargePoint.charge',
      shows: ['list'],
      size: 'medium',
    },
    {
      id: 'power',
      what: 'Power of a charging point, with the past day',
      title: 'Charging',
      reads: 'chargePoint.power',
      shows: ['number', 'line'],
      sort: 'highest',
      size: 'small',
    },
  ],
});
