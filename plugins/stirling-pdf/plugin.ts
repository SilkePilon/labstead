import { app, type Draft, definePlugin, HostError, stat } from '@labstead/sdk';
import { type Any, pageAt } from '../_media/api.ts';

interface Status {
  status?: string;
  version?: string;
}

const gone = new Set(['refused', 'connect', 'timeout', 'service', 'answer']);
const closed = new Set(['denied', 'login', 'missing']);

async function readState(lab: Any): Promise<Draft<typeof app>> {
  const address = new URL(pageAt(lab, '/'));
  const port = address.port || (address.protocol === 'https:' ? '443' : '80');
  const base = {
    id: 'stirling-pdf',
    name: 'Stirling PDF',
    logo: 'stirling-pdf',
    link: address.href,
    addresses: [`${address.hostname}:${port}`],
    category: 'Files',
    about: 'Tools for PDF files',
  };
  try {
    const { status, version } = await lab.get<Status>('/api/v1/info/status');
    return { ...base, version, ...(status === 'UP' ? { state: 'running' } : { state: 'down', problem: status }) };
  } catch (error) {
    if (error instanceof HostError && gone.has(error.code)) return { ...base, state: 'down', problem: error.message };
    throw error;
  }
}

const readIfOpen = <T>(lab: Any, path: string) =>
  lab.get<T>(path).catch((error: unknown) => {
    if (error instanceof HostError && closed.has(error.code)) return undefined;
    throw error;
  });

async function collectUse(lab: Any): Promise<Draft<typeof stat>[]> {
  const [requests, week] = await Promise.all([
    readIfOpen<number>(lab, '/api/v1/info/requests'),
    readIfOpen<{ weeklyActiveUsers: number }>(lab, '/api/v1/info/wau'),
  ]);
  const own = { app: 'stirling-pdf', link: pageAt(lab, '/') };
  return [
    ...(typeof requests === 'number' && requests >= 0
      ? [{ ...own, id: 'actions', name: 'Since start', value: requests, unit: 'actions', order: 1 }]
      : []),
    ...(typeof week?.weeklyActiveUsers === 'number'
      ? [{ ...own, id: 'week', name: 'Active in 7 days', value: week.weeklyActiveUsers, unit: 'browsers', order: 2 }]
      : []),
  ];
}

export default definePlugin({
  id: 'stirling-pdf',
  name: 'Stirling PDF',
  what: 'State, version and use',
  about: 'Shows if Stirling PDF answers and how often it is used. Never shows documents.',
  group: 'Files',
  popular: 59,
  logo: 'stirling-pdf',
  provides: { app, stat },
  finds: {
    images: [
      'ghcr.io/stirling-tools/stirling-pdf',
      'stirlingtools/stirling-pdf',
      'frooodle/s-pdf',
      'docker.stirlingpdf.com/stirlingtools/stirling-pdf',
    ],
    charts: ['stirling-pdf', 'stirling-pdf-chart'],
    port: 8080,
    probe: { path: '/', contains: '<title>Stirling PDF' },
    unlock: [{ field: 'key', env: 'SECURITY_CUSTOMGLOBALAPIKEY' }],
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8080' },
      key: { type: 'secret', label: 'API key', optional: true },
    },
    headers: { 'X-API-KEY': '{key}' },
    guide: {
      get: 'Find API key',
      steps: [
        'Leave it empty when Stirling PDF has no login',
        'Otherwise open *Account*, then *API Keys*, and copy the key',
        'The use is only counted when *METRICS_ENABLED* is not off',
      ],
      access: 'Everything the account can do',
      wide: true,
      why: 'Stirling PDF has one key for each account',
      docs: 'https://docs.stirlingpdf.com/API',
    },
    test: async (lab) => {
      const { status, version } = await lab.get<Status>('/api/v1/info/status');
      if (!status || !version) throw new Error('There is no Stirling PDF at this address');
      return { version };
    },
  },
  collect: {
    state: { every: '1m', gives: ['app'], run: async (lab) => ({ app: await readState(lab) }) },
    use: { every: '10m', gives: ['stat'], run: async (lab) => ({ stat: await collectUse(lab) }) },
  },
});
