import {
  address,
  type Draft,
  defineKind,
  definePlugin,
  HttpError,
  type LabOf,
  state,
  text,
  texts,
  time,
} from '@labstead/sdk';
import { problemOf } from '../_checks/values.ts';

const dnsRecord = defineKind({
  id: 'dnsRecord',
  name: 'DNS record',
  plural: 'DNS records',
  what: 'A host name that follows the changing address of the home',
  icon: 'globe',
  group: 'Network',
  state: 'state',
  facts: ['address', 'changedAt'],
  fields: {
    state: state({
      synced: ['Synced', 'ok'],
      syncing: ['Syncing', 'busy'],
      unknown: ['Unknown', 'off'],
      failed: ['Failed', 'bad'],
    }),
    address: address({ optional: true, label: 'Current address' }),
    provider: text({ optional: true }),
    version: text({ optional: true, label: 'Type', example: 'IPv4' }),
    changedAt: time({ optional: true, label: 'Last change' }),
    checkedAt: time({ optional: true }),
    before: texts({ optional: true, label: 'Older addresses' }),
    problem: text({ optional: true }),
  },
  watch: {
    failed: {
      field: 'state',
      is: ['failed'],
      for: '10m',
      title: '{name} is not updated',
      why: '{problem}',
      tone: 'look',
      fix: 'update',
    },
  },
  actions: {
    update: { name: 'Update now', icon: 'sync', permission: 'jobs', busy: 'Updating…', done: 'Updated' },
  },
});

const fields = { address: address({ optional: false, label: 'Address', example: 'http://192.0.2.10:8000' }) };
type DdnsLab = LabOf<typeof fields, Record<never, never>>;
type DnsRecord = Draft<typeof dnsRecord>;

const TITLE = '<title>DDNS Updater</title>';
const NONE = 'N/A';
const states: Record<string, DnsRecord['state']> = {
  Success: 'synced',
  'Up to date': 'synced',
  Updating: 'syncing',
  Unset: 'unknown',
  Failure: 'failed',
  'Public IP unknown': 'failed',
};
const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#34': '"', '#39': "'" };
const units: Record<string, number> = { d: 86_400_000, h: 3_600_000, m: 60_000, s: 1000, ms: 1 };

const plain = (html: string) =>
  html
    .replace(/<[^>]*>/g, '')
    .replace(/&(#?\w+);/g, (whole, name: string) => entities[name] ?? whole)
    .trim();
const lengthOf = (spoken: string) =>
  [...spoken.matchAll(/([\d.]+)(ms|[dhms])/g)].reduce((sum, [, value, unit]) => sum + Number(value) * units[unit!]!, 0);
const changes = new Map<string, number>();
function steady(id: string, at: number, length: number): number {
  const before = changes.get(id);
  if (before !== undefined && Math.abs(before - at) <= Math.max(units.m!, length / 2)) return before;
  changes.set(id, at);
  return at;
}
const withoutSecrets = (message: string) =>
  message
    .replace(/\b\w+ "?https?:\/\/([^/"?\s]+)[^"\s]*"?:?/g, '$1:')
    .replace(/\b(token|key|password|secret|auth\w*)\b\s*[=:]\s*\S+/gi, '$1 hidden')
    .slice(0, 160);

async function readPage(lab: DdnsLab): Promise<string> {
  const page = await lab.get<unknown>('/');
  if (typeof page !== 'string' || !page.includes(TITLE)) throw new Error('There is no DDNS Updater at this address');
  return page;
}

function readRecords(page: string, now: number, link: string): DnsRecord[] {
  return [...page.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].flatMap(([, row]) => {
    const cells = new Map(
      [...row!.matchAll(/<td data-label="([^"]+)">([\s\S]*?)<\/td>/g)].map(([, label, html]) => [label!, html!]),
    );
    const cell = (label: string) => {
      const value = plain(cells.get(label) ?? '');
      return value && value !== NONE ? value : undefined;
    };
    const name = cell('Domain');
    if (!name) return [];
    const status = cells.get('Update Status') ?? '';
    const word = plain(status.match(/<span[^>]*>(.*?)<\/span>/)?.[1] ?? '');
    const [, message = '', ago = ''] = plain(status).match(/^[^(]*?(?:\(([\s\S]*)\))?\s*,\s*([\dhms.µ]+) ago$/) ?? [];
    const current = states[word] ?? 'unknown';
    const checkedAt = ago ? now - lengthOf(ago) : undefined;
    const still = message.match(/^no IP change for (.+)$/)?.[1];
    const version = cell('IP Version');
    const id = `${name} ${version ?? ''}`.trim();
    const older =
      cell('Previous IPs')
        ?.split(', ')
        .filter((one) => !one.startsWith('and ')) ?? [];
    return [
      {
        id,
        name,
        link,
        state: current,
        address: cell('Current IP'),
        provider: cell('Provider')?.replace(/^custom: /, ''),
        version: version?.replace(/ipv/gi, 'IPv').replace(' or ', ' and '),
        changedAt: still
          ? steady(id, now - lengthOf(still), lengthOf(still))
          : word === 'Success'
            ? checkedAt
            : undefined,
        checkedAt,
        before: older.length ? older : undefined,
        problem:
          current === 'failed'
            ? (problemOf(withoutSecrets(message)) ?? 'The public address of the home is not known')
            : undefined,
      },
    ];
  });
}

async function update(lab: DdnsLab): Promise<void> {
  try {
    await lab.get('/update', { timeout: '90s' });
  } catch (error) {
    if (!(error instanceof HttpError) || error.status !== 500) throw error;
    const { errors = [] } = JSON.parse(error.text) as { errors?: string[] };
    throw new Error(problemOf(withoutSecrets(errors[0] ?? '')) ?? 'A record was not updated');
  } finally {
    lab.refresh('records');
  }
}

export default definePlugin({
  id: 'ddns-updater',
  name: 'DDNS Updater',
  what: 'Host names that follow the home address',
  about: 'Shows if the DNS records of the home have the current address, and updates them.',
  group: 'Network',
  popular: 55,
  logo: 'ddns-updater',
  provides: { dnsRecord },
  finds: {
    images: ['qdm12/ddns-updater', 'qmcgaw/ddns-updater'],
    charts: ['ddns-updater'],
    port: 8000,
    probe: { path: '/', contains: TITLE },
  },
  connect: {
    fields,
    test: async (lab) => {
      const { length } = readRecords(await readPage(lab), Date.now(), '');
      return { name: 'DDNS Updater', about: `${length} ${length === 1 ? 'record' : 'records'}` };
    },
  },
  widgets: [
    {
      id: 'records',
      what: 'DNS records and their current address',
      title: 'DNS records',
      reads: 'dnsRecord.address',
      shows: ['list'],
      size: 'medium',
    },
  ],
  collect: {
    records: {
      every: '2m',
      gives: ['dnsRecord'],
      run: async (lab) => ({ dnsRecord: readRecords(await readPage(lab), Date.now(), lab.config.address) }),
    },
  },
  actions: { update: { on: 'dnsRecord', timeout: '2m', run: update } },
});
