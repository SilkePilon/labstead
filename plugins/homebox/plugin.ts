import { type Draft, definePlugin, stat, todo } from '@labstead/sdk';
import { readCsv } from '../_daily/csv.ts';
import { dateAhead, dueOnDay } from '../_daily/due.ts';
import { type Any, pageAt, type Row } from '../_media/api.ts';

const API = '/api/v1';
const isDate = (text: unknown) => /^(?!0001)\d{4}-\d\d-\d\d/.test(String(text ?? ''));

const readStatistics = (lab: Any) => lab.get<Row>(`${API}/groups/statistics`);
const readMaintenance = (lab: Any) => lab.get<Row[] | null>(`${API}/maintenance`, { query: { status: 'scheduled' } });

async function collectCounts(lab: Any): Promise<Draft<typeof stat>[]> {
  const { totalItems, totalLocations } = await readStatistics(lab);
  return [
    { id: 'items', name: 'Items', value: totalItems, unit: 'items', order: 1, link: pageAt(lab, '/items') },
    {
      id: 'locations',
      name: 'Locations',
      value: totalLocations,
      unit: 'locations',
      order: 2,
      link: pageAt(lab, '/locations'),
    },
  ];
}

async function collectMaintenance(lab: Any): Promise<Draft<typeof todo>[]> {
  const last = dateAhead(Number(lab.settings.maintenance));
  const open = (await readMaintenance(lab)) ?? [];
  return open
    .filter(({ scheduledDate: date }) => isDate(date) && date <= last)
    .map(({ id, name, itemName, itemID, scheduledDate }) => ({
      id,
      name,
      type: 'maintenance',
      place: itemName || undefined,
      ...dueOnDay(scheduledDate),
      link: pageAt(lab, `/item/${itemID}/maintenance`),
    }));
}

async function collectWarranties(lab: Any): Promise<Draft<typeof todo>[]> {
  const days = Number(lab.settings.warranty);
  const { totalWithWarranty: count } = await readStatistics(lab);
  if (!days || !count) return [];
  const [today, last] = [dateAhead(0), dateAhead(days)];
  const file = await lab.get<string>(`${API}/entities/export`, { timeout: '60s' });
  return readCsv(String(file)).flatMap((row) => {
    const date = row['HB.warranty_expires'] ?? '';
    const path = /\/(item\/[^/?#]+)/.exec(row['HB.url'] ?? '')?.[1];
    if (!path || !isDate(date) || date < today || date > last) return [];
    if (row['HB.archived'] === 'true' || row['HB.lifetime_warranty'] === 'true' || isDate(row['HB.sold_date']))
      return [];
    return {
      id: `warranty-${path.slice('item/'.length)}`,
      name: row['HB.name'] || 'Item',
      type: 'warranty' as const,
      place: row['HB.location'] || undefined,
      ...dueOnDay(date),
      link: pageAt(lab, `/${path}`),
      cannot: ['complete'],
    };
  });
}

export default definePlugin({
  id: 'homebox',
  name: 'Homebox',
  what: 'Maintenance that is due and warranties that end',
  about: 'Shows maintenance that is due, warranties that end soon and the number of items. Marks maintenance as done.',
  group: 'Home',
  popular: 55,
  logo: 'homebox',
  provides: { stat, todo },
  finds: {
    images: ['ghcr.io/sysadminsmedia/homebox', 'sysadminsmedia/homebox', 'ghcr.io/hay-kot/homebox'],
    charts: ['homebox'],
    port: 7745,
    probe: { path: '/api/v1/status', contains: '"title":"Homebox"' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:3100' },
      key: { type: 'secret', label: 'API key' },
    },
    headers: { Authorization: 'Bearer {key}' },
    guide: {
      get: 'Create API key',
      steps: [
        'Open *Profile* and select *Create API Key* under *API Keys*',
        'Enter a name and choose *Set a custom expiration date*',
        'Choose a date far away, because without one the key ends after 30 days',
        'Create the key and copy it. Homebox shows it once',
      ],
      access: 'Everything of this account',
      wide: true,
      why: 'Homebox has no keys that only read',
      open: { label: 'Open profile', path: '/profile' },
      docs: 'https://homebox.software/en/api/',
    },
    test: async (lab) => {
      const [{ build }, { totalItems }] = await Promise.all([lab.get<Row>(`${API}/status`), readStatistics(lab)]);
      if (totalItems === undefined) throw new Error('There is no Homebox at this address');
      return { version: String(build?.version ?? '').replace(/^v/, '') || undefined };
    },
  },
  settings: {
    maintenance: {
      type: 'count',
      label: 'Maintenance ahead',
      what: 'How early maintenance is shown',
      unit: 'days',
      default: 14,
      min: 0,
      max: 365,
    },
    warranty: {
      type: 'count',
      label: 'Warranties ahead',
      what: 'How early a warranty that ends is shown. 0 turns it off',
      unit: 'days',
      default: 30,
      min: 0,
      max: 365,
    },
  },
  collect: {
    maintenance: { every: '10m', gives: ['todo'], run: async (lab) => ({ todo: await collectMaintenance(lab) }) },
    warranties: { every: '1d', gives: ['todo'], run: async (lab) => ({ todo: await collectWarranties(lab) }) },
    counts: { every: '1h', gives: ['stat'], run: async (lab) => ({ stat: await collectCounts(lab) }) },
  },
  actions: {
    complete: {
      on: 'todo',
      run: async (lab, { item }) => {
        const entry = ((await readMaintenance(lab)) ?? []).find(({ id }) => id === item.id);
        if (!entry) throw new Error('This maintenance is completed already');
        const { name, description, cost, scheduledDate } = entry;
        await lab.put(`${API}/maintenance/${encodeURIComponent(item.id)}`, {
          name,
          description,
          cost,
          scheduledDate,
          completedDate: dateAhead(0),
        });
        lab.refresh('maintenance');
      },
    },
  },
});
