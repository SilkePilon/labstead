import { type Draft, definePlugin, flag, stat, todo } from '@labstead/sdk';
import { dateAhead, dueOnDay } from '../_daily/due.ts';
import { type Any, pageAt, type Row } from '../_media/api.ts';

const API = '/api/v1';
const PER_PAGE = 100;
const MOST_PAGES = 3;
const DAYS_BACK = 14;
const NET_WORTH = 'net-worth-in-';

interface Page {
  data: { id: string; attributes: Row }[];
  meta?: { pagination?: { total_pages?: number } };
}
interface Bill {
  id: string;
  name: string;
  date: string;
}

async function readUnpaid(lab: Any): Promise<Bill[]> {
  const bills: Page['data'] = [];
  let pages = 1;
  for (let page = 1; page <= Math.min(pages, MOST_PAGES); page++) {
    const query = { start: dateAhead(-DAYS_BACK), end: dateAhead(Number(lab.settings.days)), limit: PER_PAGE, page };
    const { data, meta } = await lab.get<Page>(`${API}/bills`, { query });
    bills.push(...data);
    pages = meta?.pagination?.total_pages ?? 1;
  }
  return bills
    .filter(({ attributes }) => attributes.active)
    .flatMap(({ id, attributes: { name, pay_dates: due = [], paid_dates: paid = [] } }) =>
      (due as string[]).slice(paid.length).map((date) => ({ id, name, date })),
    )
    .sort((a, b) => a.date.localeCompare(b.date));
}

const groupOf = (bills: Bill[], id: string, name: string, link: string): Draft<typeof todo>[] =>
  bills[0]
    ? [{ id, name, type: 'bill', count: bills.length, ...dueOnDay(bills[0].date), link, cannot: ['complete'] }]
    : [];

async function collectBills(lab: Any) {
  const unpaid = await readUnpaid(lab);
  const link = pageAt(lab, '/subscriptions');
  const counts: Draft<typeof stat>[] = [
    { id: 'bills', name: 'Bills to pay', value: unpaid.length, unit: 'bills', order: 1, link },
  ];
  if (lab.settings.names) {
    const todos = unpaid.map(
      ({ id, name, date }): Draft<typeof todo> => ({
        id: `${id}-${date.slice(0, 10)}`,
        name,
        type: 'bill',
        ...dueOnDay(date),
        link: pageAt(lab, `/subscriptions/show/${id}`),
        cannot: ['complete'],
      }),
    );
    return { stat: counts, todo: todos };
  }
  const today = dateAhead(0);
  return {
    stat: counts,
    todo: [
      ...groupOf(
        unpaid.filter(({ date }) => date < today),
        'late',
        'Overdue bills',
        link,
      ),
      ...groupOf(
        unpaid.filter(({ date }) => date >= today),
        'open',
        'Bills to pay',
        link,
      ),
    ],
  };
}

async function collectAmounts(lab: Any): Promise<Draft<typeof stat>[]> {
  if (!lab.settings.amounts) return [];
  const today = dateAhead(0);
  const summary = await lab.get<Record<string, Row>>(`${API}/summary/basic`, { query: { start: today, end: today } });
  return Object.entries(summary)
    .filter(([key]) => key.startsWith(NET_WORTH))
    .map(([key, { monetary_value: value, currency_code: unit }], index) => ({
      id: key,
      name: 'Net worth',
      value: Math.round(Number(value)),
      unit,
      order: 2 + index,
      link: pageAt(lab, '/accounts/asset'),
    }));
}

export default definePlugin({
  id: 'firefly',
  name: 'Firefly III',
  what: 'Bills that are due',
  about: 'Shows how many bills are due and overdue. Names of bills and amounts of money stay hidden until turned on.',
  group: 'Other',
  logo: 'firefly-iii',
  provides: { stat, todo },
  finds: {
    images: ['fireflyiii/core'],
    charts: ['firefly-iii', 'firefly'],
    port: 8080,
    probe: { path: '/manifest.webmanifest', contains: '"name": "Firefly III"' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8080' },
      token: { type: 'secret', label: 'Access token' },
    },
    headers: { Authorization: 'Bearer {token}', Accept: 'application/json' },
    guide: {
      get: 'Create access token',
      steps: [
        'Open *OAuth* in the menu of the account, in older versions under *Profile*',
        'Select *Create new token* under *Personal Access Tokens*',
        'Enter a name, select *Create* and copy the token',
      ],
      access: 'Everything of this account',
      wide: true,
      why: 'Firefly III has no tokens that only read',
      open: { label: 'Open tokens', path: '/profile/oauth' },
      docs: 'https://docs.firefly-iii.org/how-to/firefly-iii/features/api/',
    },
    test: async (lab) => {
      const { data } = await lab.get<{ data: Row }>(`${API}/about`);
      if (!data?.api_version) throw new Error('There is no Firefly III at this address');
      return { version: String(data.version).replace(/^v/, '') };
    },
  },
  settings: {
    days: {
      type: 'count',
      label: 'Days ahead',
      what: 'How early a bill is shown',
      unit: 'days',
      default: 7,
      min: 0,
      max: 60,
    },
    names: flag({
      label: 'Names of bills',
      what: 'Shows every bill with its name. When off, only the number',
      default: false,
    }),
    amounts: flag({
      label: 'Amounts of money',
      what: 'Shows the net worth and keeps its history',
      default: false,
    }),
  },
  collect: {
    bills: { every: '1h', gives: ['stat', 'todo'], run: collectBills },
    amounts: { every: '6h', gives: ['stat'], run: async (lab) => ({ stat: await collectAmounts(lab) }) },
  },
});
